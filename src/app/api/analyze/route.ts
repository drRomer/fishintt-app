import tls from "node:tls";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getDomainAgeDays, detectarLookalike, dominioResuelve } from "@/lib/server/dominio";
import { headSeguro, lookupPublico } from "@/lib/server/red-segura";
import { excedeLimite } from "@/lib/server/limite";
import {
  buildAnatomy,
  buildSignature,
  scoreUrl,
  aplicarComunidad,
  comunidadDesdeFilas,
  normalizeUrl,
  type AnalysisResult,
  type CommunityHit,
  type FuentesConsultadas,
  type UrlAnatomy,
} from "@/lib/analysis";

export const runtime = "nodejs";

const MAX_LARGO_URL = 2048;

// -----------------------------------------------------------------------------
// Cliente Supabase server-side (anon key, solo lectura pública + RPC)
// -----------------------------------------------------------------------------
function serverSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

// -----------------------------------------------------------------------------
// Expandir enlace acortado siguiendo la redirección (best-effort, con límites)
// -----------------------------------------------------------------------------
async function expandUrl(start: string): Promise<string | null> {
  let current = start;
  try {
    for (let hop = 0; hop < 5; hop++) {
      // headSeguro rechaza direcciones privadas en cada salto.
      const res = await headSeguro(current, 4000);
      const loc = res.location;
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).toString();
        continue;
      }
      break;
    }
  } catch {
    return current !== start ? current : null;
  }
  return current !== start ? current : null;
}

// -----------------------------------------------------------------------------
// Consulta a la base de datos comunitaria
// -----------------------------------------------------------------------------
async function matchCommunity(a: UrlAnatomy, f: FuentesConsultadas): Promise<CommunityHit | null> {
  const supabase = serverSupabase();
  if (!supabase) {
    f.comunidad = "no-configurada";
    return null;
  }
  try {
    const { data, error } = await supabase.rpc("match_threats", {
      p_normalized: a.normalizedUrl,
      p_signature: buildSignature(a),
      p_host: a.host,
    });
    if (error) return null;
    f.comunidad = "respondio";
    // Votos vigentes, uno por buzón. La regla que decide qué hacer con ellos
    // está en aplicarComunidad() y se aplica al final del pipeline.
    return comunidadDesdeFilas(data);
  } catch {
    return null;
  }
}

// -----------------------------------------------------------------------------
// Enriquecimiento opcional con IA (Google Gemini, tier gratuito)
// -----------------------------------------------------------------------------
async function enrichWithAI(a: UrlAnatomy): Promise<Partial<UrlAnatomy> | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  try {
    // MINIMIZACIÓN DE DATOS (§5.1, Ley 19.628): antes se enviaba la URL completa,
    // que puede llevar tokens de sesión, identificadores o datos personales en la
    // ruta y los parámetros. Para redactar la explicación basta la anatomía, que
    // es justamente lo que el prompt pide analizar. Se manda el dominio y las
    // señales detectadas; nunca la ruta ni la query.
    const prompt = `Eres un analista de ciberseguridad chileno. Analiza la ANATOMÍA de este enlace y responde SOLO con JSON válido.
Host: ${a.host} | TLD: ${a.tld} | Acortador: ${a.isShortener ? a.shortenerService : "no"} | Marca imitada: ${a.brandImpersonated || "ninguna"} | Señales: ${a.redFlags.join("; ") || "ninguna"}
Devuelve: {"scamCategory": "<categoría breve de estafa o 'ninguna'>", "brandImpersonated": "<marca o null>", "summary": "<1 frase en español explicando el riesgo>"}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
        }),
        signal: controller.signal,
      }
    ).finally(() => clearTimeout(timer));

    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    const parsed = JSON.parse(text);
    return {
      scamCategory: parsed.scamCategory && parsed.scamCategory !== "ninguna" ? parsed.scamCategory : null,
      aiSummary: parsed.summary || null,
    };
  } catch {
    return null;
  }
}

// Reclasifica un puntaje 0..100 al veredicto cualitativo.
function clasificar(raw: number): Pick<AnalysisResult, "riskLevel" | "recommendation" | "score"> {
  const score = Math.round((raw / 100) * 6) + 1;
  if (raw >= 67) {
    return {
      riskLevel: "safe",
      score,
      // Esta rama solo se alcanza tras aplicar una penalización, así que nunca
      // corresponde el mensaje de "sitio oficial verificado".
      recommendation:
        "No encontramos señales de fraude, pero eso no garantiza que el sitio sea legítimo. Si te llegó sin que lo pidieras, verifica por un canal oficial antes de ingresar datos.",
    };
  }
  if (raw >= 34) {
    return {
      riskLevel: "suspicious",
      score,
      recommendation:
        "Este enlace presenta señales sospechosas. Verifica con la institución por un canal oficial antes de continuar.",
    };
  }
  return {
    riskLevel: "dangerous",
    score,
    recommendation:
      "ALTO RIESGO. No ingreses datos en este sitio. Reporta y elimina el mensaje que lo contiene.",
  };
}

// La antigüedad es una señal CORROBORANTE, no acusatoria por sí sola.
//
// Antes se penalizaba igual con o sin otras señales, y eso producía un falso
// positivo sistemático: un dominio legítimo limpio parte en 80, de modo que
// incluso la penalización más suave (-15) lo dejaba en 65, bajo el umbral de 67.
// Resultado: TODA PyME chilena con menos de 6 meses salía "sospechosa", y las
// microempresas son parte del público objetivo del producto (§2.2.2).
//
// Ahora: si el motor ya encontró otras señales, la edad las amplifica con fuerza.
// Si el enlace está limpio y lo único llamativo es la edad, solo un dominio
// realmente fresco (≤30 días) justifica una advertencia, y con otro lenguaje.
function applyDomainAge(result: AnalysisResult, ageDays: number | null): AnalysisResult {
  if (ageDays === null || ageDays > 180) return result; // sin dato o dominio establecido

  // rawScore ≥ 80 significa que no se aplicó ninguna otra penalización.
  const soloEdad = result.rawScore >= 80;
  const dias = `${ageDays} ${ageDays === 1 ? "día" : "días"}`;

  let penalizacion: number;
  let motivo: string;

  if (soloEdad) {
    if (ageDays > 90) return result; // nuevo pero sin nada más: no se marca
    penalizacion = ageDays <= 30 ? 25 : 12;
    motivo = `El dominio se creó hace ${dias}. Por sí solo no indica fraude (los sitios legítimos también empiezan nuevos), pero si el enlace te llegó sin que lo pidieras, verifícalo antes de entregar datos`;
  } else if (ageDays <= 30) {
    penalizacion = 45;
    motivo = `Dominio registrado hace ${dias}: las campañas de phishing usan dominios recién creados`;
  } else if (ageDays <= 90) {
    penalizacion = 30;
    motivo = `Dominio muy reciente (${dias}), mientras que los sitios de instituciones reales tienen años`;
  } else {
    penalizacion = 15;
    motivo = `Dominio registrado hace menos de 6 meses (${dias})`;
  }
  const raw = Math.max(0, Math.min(100, result.rawScore - penalizacion));
  // Si el motor local no había encontrado nada, esa frase ya no es cierta:
  // la antigüedad ES una señal. Se quita para no mostrar razones contradictorias.
  const previas = result.reasons.filter((r) => !r.startsWith("Sin señales de riesgo"));
  return { ...result, rawScore: raw, ...clasificar(raw), reasons: [motivo, ...previas] };
}

// -----------------------------------------------------------------------------
// Validación de la cadena de confianza TLS (§4.2.3 a)
// -----------------------------------------------------------------------------
// Verificar que el sitio "use HTTPS" NO es lo mismo que validar su certificado:
// cualquiera obtiene un certificado gratis, pero uno vencido, autofirmado o
// emitido para otro dominio sí es una señal fuerte.
//
// Se abre un handshake TLS con rejectUnauthorized: true y se mira únicamente si
// la cadena valida. No se envía ningún dato ni se ejecuta nada del sitio, y no
// agrega exposición: expandUrl ya hace un HEAD contra ese mismo host. Conforme a
// §4.2.3, la consulta sale del servidor y no del dispositivo del usuario.
//
// Deliberadamente NO se usa la antigüedad del certificado como señal: Let's
// Encrypt renueva cada 90 días, así que los sitios legítimos tienen certificados
// recién emitidos todo el tiempo. Sería ruido, no evidencia.
// -----------------------------------------------------------------------------

interface CadenaTls {
  valido: boolean;
  motivo: string;
}

// Solo estos errores indican un problema de CONFIANZA. Que un host no resuelva o
// rechace la conexión no dice nada sobre su legitimidad.
const ERRORES_CADENA: Record<string, string> = {
  CERT_HAS_EXPIRED: "el certificado está vencido",
  CERT_NOT_YET_VALID: "el certificado aún no es válido",
  DEPTH_ZERO_SELF_SIGNED_CERT: "el certificado es autofirmado",
  SELF_SIGNED_CERT_IN_CHAIN: "la cadena incluye un certificado autofirmado",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "no se pudo verificar quién emitió el certificado",
  ERR_TLS_CERT_ALTNAME_INVALID: "el certificado fue emitido para otro dominio",
};

// OJO: normalizeUrl() quita el "www.", pero muchos dominios resuelven SOLO con
// www (bancoestado.cl por sí solo da ENOTFOUND). Para el handshake hay que usar
// el host tal como venía, y si el DNS falla se reintenta con "www." delante.
function hostParaTls(inputUrl: string, respaldo: string): string {
  try {
    const u = inputUrl.match(/^https?:\/\//i) ? inputUrl : "https://" + inputUrl;
    return new URL(u).hostname.toLowerCase() || respaldo;
  } catch {
    return respaldo;
  }
}

async function validarCadenaTlsConReintento(
  inputUrl: string,
  hostNormalizado: string
): Promise<CadenaTls | null> {
  const host = hostParaTls(inputUrl, hostNormalizado);
  const primero = await conectarTls(host);
  if (primero !== null) return primero;
  // Falló por DNS u otra causa no relacionada con la cadena: probar con www.
  if (!host.startsWith("www.")) return conectarTls("www." + host);
  return null;
}

function conectarTls(host: string): Promise<CadenaTls | null> {
  return new Promise((resolve) => {
    let listo = false;
    const terminar = (v: CadenaTls | null) => {
      if (listo) return;
      listo = true;
      try {
        socket.destroy();
      } catch {
        /* ya cerrado */
      }
      resolve(v);
    };
    const socket = tls.connect({
      host,
      port: 443,
      servername: host,
      rejectUnauthorized: true,
      lookup: lookupPublico,
    });
    socket.setTimeout(5000);
    socket.on("secureConnect", () => terminar({ valido: true, motivo: "" }));
    socket.on("timeout", () => terminar(null));
    socket.on("error", (err: NodeJS.ErrnoException) => {
      const motivo = ERRORES_CADENA[String(err.code ?? "")];
      terminar(motivo ? { valido: false, motivo } : null);
    });
  });
}

// El certificado es una señal CORROBORANTE, igual que la antigüedad del dominio.
//
// En la evaluación prospectiva del 17-dic-2026 (benchmark/prospectiva/) esta
// señal causó 10 de los 12 falsos positivos del motor propio y no aportó ninguna
// de las 194 detecciones. Revisados a mano: en 6 el certificado fallaba solo en
// el dominio sin «www.» (prochile.cl), en 1 faltaba un certificado intermedio que
// el navegador completa solo, y los otros 3 eran sitios descuidados, no estafas.
// Las estafas casi siempre traen un certificado válido: Let's Encrypt es gratis.
//
// Ahora: si el motor ya encontró otras señales, resta 40 como antes. Si es lo
// único, queda como aviso y el color no cambia. Resta 10 (80 → 70, sigue sobre
// el umbral de 67) solo para que otra señal débil posterior —un único motor de
// VirusTotal— sepa que ya no está sola. Mismo criterio que applyDomainAge:
// rawScore ≥ 80 significa que no se aplicó ninguna otra penalización.
function applyCertChain(result: AnalysisResult, cadena: CadenaTls | null): AnalysisResult {
  if (!cadena || cadena.valido) return result;
  const previas = result.reasons.filter((r) => !r.startsWith("Sin señales de riesgo"));
  if (result.rawScore >= 80) {
    const raw = result.rawScore - 10;
    return {
      ...result,
      rawScore: raw,
      ...clasificar(raw),
      reasons: [
        `Aviso: el certificado de seguridad tiene un problema (${cadena.motivo}). Es frecuente en sitios descuidados, así que por sí solo no indica fraude; si tu navegador muestra una advertencia, no ingreses datos`,
        ...previas,
      ],
    };
  }
  const raw = Math.max(0, Math.min(100, result.rawScore - 40));
  return {
    ...result,
    rawScore: raw,
    ...clasificar(raw),
    reasons: [`Problema con el certificado de seguridad: ${cadena.motivo}`, ...previas],
  };
}

// -----------------------------------------------------------------------------
// Inteligencia de amenazas externa (Google Safe Browsing y VirusTotal)
// Best-effort, detrás de sus API keys. Si una URL aparece marcada por estos
// servicios, es señal autoritativa: el resultado se fuerza a "peligroso".
// -----------------------------------------------------------------------------
interface ThreatIntelHit {
  flagged: boolean;
  label?: string;
  /** VirusTotal: motores que lo declaran malicioso. */
  malicious?: number;
  /** VirusTotal: motores que lo declaran solo sospechoso (señal más débil). */
  suspicious?: number;
  /** VirusTotal: total de motores que respondieron, para dar proporción. */
  total?: number;
}

// Los servicios externos hacen su propia canonicalización y necesitan la URL tal
// como llegó. normalizeUrl() le quita la barra final, y eso ROMPE la coincidencia
// exacta de Safe Browsing: comprobado, la URL de prueba de Google da MATCH con
// barra y "sin coincidencia" sin ella. Por eso a estos servicios se les manda el
// enlace original (solo se le agrega el esquema si falta).
function urlParaServicioExterno(inputUrl: string, respaldo: string): string {
  const t = inputUrl.trim();
  if (!t) return respaldo;
  return /^https?:\/\//i.test(t) ? t : "https://" + t;
}

async function checkSafeBrowsing(url: string, f: FuentesConsultadas): Promise<ThreatIntelHit | null> {
  const key = process.env.GOOGLE_SAFE_BROWSING_KEY;
  if (!key) {
    f.safeBrowsing = "no-configurada";
    return null;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client: { clientId: "fishintt", clientVersion: "1.0" },
          threatInfo: {
            threatTypes: [
              "MALWARE",
              "SOCIAL_ENGINEERING",
              "UNWANTED_SOFTWARE",
              "POTENTIALLY_HARMFUL_APPLICATION",
            ],
            platformTypes: ["ANY_PLATFORM"],
            threatEntryTypes: ["URL"],
            threatEntries: [{ url }],
          },
        }),
        signal: controller.signal,
      }
    ).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const json = await res.json();
    f.safeBrowsing = "respondio";
    const match = json?.matches?.[0];
    if (!match) return { flagged: false };
    const t = String(match.threatType || "").toLowerCase();
    const label = t.includes("social")
      ? "phishing / ingeniería social"
      : t.includes("malware")
      ? "distribución de malware"
      : "amenaza";
    return { flagged: true, label };
  } catch {
    return null;
  }
}

async function checkVirusTotal(url: string, f: FuentesConsultadas): Promise<ThreatIntelHit | null> {
  const key = process.env.VIRUSTOTAL_API_KEY;
  if (!key) {
    f.virusTotal = "no-configurada";
    return null;
  }
  try {
    // Identificador VT v3 = base64url del enlace, sin relleno "=".
    const id = Buffer.from(url).toString("base64url").replace(/=+$/, "");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`https://www.virustotal.com/api/v3/urls/${id}`, {
      headers: { "x-apikey": key },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    // 404 = VirusTotal respondió que no conoce el enlace: es una respuesta, no
    // una falla. 429 (cuota agotada) y el resto sí son fallas y deben verse.
    if (res.status === 404) {
      f.virusTotal = "respondio";
      return null;
    }
    if (!res.ok) return null;
    const json = await res.json();
    f.virusTotal = "respondio";
    const stats = json?.data?.attributes?.last_analysis_stats ?? {};
    const malicious = stats.malicious || 0;
    const suspicious = stats.suspicious || 0;
    const total =
      malicious + suspicious + (stats.harmless || 0) + (stats.undetected || 0);
    // Aquí NO se decide nada: el umbral vive en applyThreatIntel, que es donde
    // se consolidan todas las fuentes.
    return { flagged: malicious + suspicious > 0, malicious, suspicious, total };
  } catch {
    return null;
  }
}

// Consolidación de la inteligencia externa sobre el resultado heurístico.
//
// UMBRAL DE VIRUSTOTAL. Antes bastaba UN motor de más de setenta para forzar
// "peligroso", y eso infla los falsos positivos: entre tantos motores siempre
// hay alguno heurístico que marca de más, y un único voto discrepante no es
// consenso. Con el criterio de ≤10 % de falsos positivos de §3.2.4 esa regla no
// se sostiene. Ahora se consolida así:
//
//   - 2 o más motores "malicious"  -> autoritativo, se fuerza "peligroso".
//   - exactamente 1 "malicious", o 2+ "suspicious" -> señal corroborante:
//     resta 30 solo si el analizador ya encontró otra señal. Si el enlace venía
//     limpio, queda como aviso y el color no cambia (resta 10: 80 → 70).
//   - 1 solo "suspicious" -> se ignora: es ruido.
//
// Hasta el 17-dic-2026 esa señal restaba 30 siempre, y 80 − 30 = 50 dejaba en
// amarillo cualquier sitio limpio con un único motor discrepante: en la
// evaluación prospectiva fueron 6 falsos positivos (thenorthface.cl, merrell.cl…)
// y ninguna de las 194 estafas dependía de ella.
//
// Safe Browsing SÍ se mantiene autoritativo con una sola coincidencia, y la
// diferencia es deliberada: no es una votación entre motores heterogéneos, sino
// una lista curada por un único proveedor que responde por ella.
function applyThreatIntel(
  result: AnalysisResult,
  sb: ThreatIntelHit | null,
  vt: ThreatIntelHit | null
): AnalysisResult {
  const reasons = [...result.reasons];
  let raw = result.rawScore;
  let autoritativo = false;
  let corrobora = false;

  if (sb?.flagged) {
    autoritativo = true;
    raw = Math.min(raw, 8);
    reasons.unshift(`⚠ Google Safe Browsing lo clasifica como ${sb.label}`);
  }

  const mal = vt?.malicious ?? 0;
  const sos = vt?.suspicious ?? 0;
  const deCuantos = vt?.total ? ` de ${vt.total}` : "";
  if (mal >= 2) {
    autoritativo = true;
    raw = Math.min(raw, 10);
    reasons.unshift(
      `⚠ VirusTotal: ${mal} motores${deCuantos} lo detectan como malicioso`
    );
  } else if (mal === 1 || sos >= 2) {
    corrobora = true;
    // ¿Es lo único? (Si Safe Browsing ya lo condenó, da igual: va a peligroso.)
    const sola = !autoritativo && result.rawScore >= 80;
    if (sola) {
      raw = Math.max(0, raw - 10);
      reasons.unshift(
        mal === 1
          ? `Aviso: 1 motor de VirusTotal${deCuantos} lo marca como malicioso. Una sola alerta entre muchas suele ser un error y el analizador no encontró otras señales, así que no cambia el resultado`
          : `Aviso: ${sos} motores de VirusTotal${deCuantos} lo marcan como sospechoso (ninguno como malicioso). Sin otras señales, no cambia el resultado`
      );
    } else {
      raw = Math.max(0, raw - 30);
      reasons.unshift(
        mal === 1
          ? `VirusTotal: 1 motor${deCuantos} lo marca como malicioso. Es una sola alerta entre muchas, así que por sí sola no confirma el fraude`
          : `VirusTotal: ${sos} motores${deCuantos} lo marcan como sospechoso`
      );
    }
  }

  if (!autoritativo && !corrobora) return result;

  if (autoritativo) {
    return {
      ...result,
      rawScore: raw,
      score: Math.round((raw / 100) * 6) + 1,
      riskLevel: "dangerous",
      recommendation:
        "ALTO RIESGO. No ingreses datos en este sitio. Reporta y elimina el mensaje que lo contiene.",
      reasons,
    };
  }

  // Corroborante: se recalcula el veredicto en vez de imponerlo.
  return {
    ...result,
    rawScore: raw,
    ...clasificar(raw),
    reasons: reasons.filter((r) => !r.startsWith("Sin señales de riesgo")),
  };
}

// -----------------------------------------------------------------------------
// POST /api/analyze
// -----------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  const origen = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const espera = excedeLimite(origen);
  if (espera) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes. Espera un momento." },
      { status: 429, headers: { "Retry-After": String(espera) } }
    );
  }
  try {
    const cuerpo = await req.json().catch(() => null);
    const url = cuerpo?.url;
    if (!url || typeof url !== "string" || !url.trim()) {
      return NextResponse.json({ error: "URL requerida" }, { status: 400 });
    }
    if (url.length > MAX_LARGO_URL) {
      return NextResponse.json({ error: "El enlace es demasiado largo" }, { status: 400 });
    }

    const anatomy = buildAnatomy(url);

    const urlExterna = urlParaServicioExterno(anatomy.inputUrl, anatomy.normalizedUrl);

    // Cada consulta anota aquí si alcanzó a responder. Parte en "no-respondio"
    // y solo una respuesta real lo cambia: un error o un tiempo agotado se ven.
    const fuentes: FuentesConsultadas = {
      safeBrowsing: "no-respondio",
      virusTotal: "no-respondio",
      comunidad: "no-respondio",
      antiguedad: "sin-dato",
    };
    const analizadoEn = new Date().toISOString();

    // En paralelo: expansión, comunidad, IA, inteligencia externa y antigüedad.
    const [expanded, community, ai, safeBrowsing, virusTotal, domainAgeDays, cadenaTls, resuelveDns] =
      await Promise.all([
        anatomy.host ? expandUrl(anatomy.normalizedUrl) : Promise.resolve(null),
        matchCommunity(anatomy, fuentes),
        enrichWithAI(anatomy),
        anatomy.host ? checkSafeBrowsing(urlExterna, fuentes) : Promise.resolve(null),
        anatomy.host ? checkVirusTotal(urlExterna, fuentes) : Promise.resolve(null),
        anatomy.host ? getDomainAgeDays(anatomy.host) : Promise.resolve(null),
        anatomy.host && anatomy.hasHttps && !anatomy.isIpLiteral
          ? validarCadenaTlsConReintento(anatomy.inputUrl, anatomy.host)
          : Promise.resolve(null),
        anatomy.host
          ? dominioResuelve(hostParaTls(anatomy.inputUrl, anatomy.host))
          : Promise.resolve(null),
      ]);

    anatomy.domainAgeDays = domainAgeDays;
    if (domainAgeDays !== null) fuentes.antiguedad = "respondio";
    anatomy.certChainValid = cadenaTls ? cadenaTls.valido : null;
    anatomy.domainResolves = resuelveDns;

    // Imitación tipográfica sin lista de referencia. Necesita la edad del
    // dominio, por eso va después del bloque paralelo y no dentro de él.
    const lookalike =
      anatomy.host && !anatomy.isOfficialDomain && !anatomy.isIpLiteral && !anatomy.typosquatOf
        ? await detectarLookalike(anatomy.host, domainAgeDays)
        : null;
    anatomy.lookalikeOf = lookalike ? lookalike.dominio : null;

    // Combinar enriquecimiento de IA en la anatomía. Solo texto explicativo:
    // la IA NO toca brandImpersonated, porque esa señal resta 45 puntos y la
    // clasificación debe ser determinista (Gemini explica, no clasifica). Antes
    // la marca que «veía» Gemini sobrescribía la del motor antes del puntaje.
    if (ai) {
      anatomy.scamCategory = ai.scamCategory ?? anatomy.scamCategory;
      anatomy.aiSummary = ai.aiSummary ?? anatomy.aiSummary;
    }

    // La comunidad NO entra aquí: se aplica al final, sobre el veredicto ya
    // calculado con todas las señales técnicas (aplicarComunidad).
    let result: AnalysisResult = scoreUrl(anatomy, null);

    // Si se pudo expandir, analizar también el destino real y tomar lo peor.
    if (expanded && normalizeUrl(expanded) !== anatomy.normalizedUrl) {
      const destAnatomy = buildAnatomy(expanded);
      const destResult = scoreUrl(destAnatomy, null);
      if (destResult.rawScore < result.rawScore) {
        const merged = mergeWorst(result, destResult, expanded);
        result = merged;
      }
      result.expandedUrl = expanded;
    } else {
      result.expandedUrl = null;
    }

    // Imitación de un dominio consolidado: señal fuerte y explicable.
    if (lookalike) {
      const raw = Math.max(0, Math.min(100, result.rawScore - 50));
      const anios = Math.floor(lookalike.edadDias / 365);
      result = {
        ...result,
        rawScore: raw,
        ...clasificar(raw),
        reasons: [
          `Se parece al dominio ${lookalike.dominio}, que existe hace ${anios} ${anios === 1 ? "año" : "años"}: este cambia una letra para imitarlo`,
          ...result.reasons.filter((r) => !r.startsWith("Sin señales de riesgo")),
        ],
      };
    }

    // Un dominio que no apunta a ningún servidor NO es un sitio seguro: no es un
    // sitio. Nunca puede quedar como "sin señales de riesgo". No se le sube el
    // riesgo si ya venía peor por otras razones.
    if (resuelveDns === false) {
      const raw = Math.min(result.rawScore, 55);
      result = {
        ...result,
        rawScore: raw,
        ...clasificar(raw),
        reasons: [
          "Este sitio no existe: el dominio no apunta a ningún servidor. Puede ser una campaña ya dada de baja, un dominio sin uso o un error de tipeo",
          ...result.reasons.filter((r) => !r.startsWith("Sin señales de riesgo")),
        ],
      };
    }

    // Antigüedad del dominio (no penaliza si no se pudo averiguar).
    result = applyDomainAge(result, domainAgeDays);

    // Cadena de confianza del certificado (solo penaliza si falló la validación).
    result = applyCertChain(result, cadenaTls);

    // Veredicto autoritativo de Safe Browsing / VirusTotal (si hay API keys).
    result = applyThreatIntel(result, safeBrowsing, virusTotal);

    // Votos de la comunidad: solo agravan lo que el analizador ya marcó.
    result = aplicarComunidad(result, community);

    if (anatomy.aiSummary) {
      result.reasons.push(`IA: ${anatomy.aiSummary}`);
    }

    return NextResponse.json({ ...result, fuentes, analizadoEn }, { status: 200 });
  } catch (e) {
    console.error("analyze error", e);
    return NextResponse.json({ error: "Error al analizar el enlace" }, { status: 500 });
  }
}

// Combina el resultado base con el del destino expandido, tomando el peor puntaje.
function mergeWorst(base: AnalysisResult, dest: AnalysisResult, expanded: string): AnalysisResult {
  const raw = Math.min(base.rawScore, dest.rawScore);
  const reasons = [...base.reasons];
  for (const r of dest.reasons) {
    if (!reasons.includes(r)) reasons.push(`Destino real: ${r}`);
  }
  let riskLevel: AnalysisResult["riskLevel"];
  let recommendation: string;
  if (raw >= 67) {
    riskLevel = "safe";
    recommendation = base.recommendation;
  } else if (raw >= 34) {
    riskLevel = "suspicious";
    recommendation =
      "Este enlace presenta señales sospechosas. Verifica con la institución por un canal oficial antes de continuar.";
  } else {
    riskLevel = "dangerous";
    recommendation =
      "ALTO RIESGO. No ingreses datos en este sitio. Reporta y elimina el mensaje que lo contiene.";
  }
  return {
    ...base,
    riskLevel,
    rawScore: raw,
    score: Math.round((raw / 100) * 6) + 1,
    reasons,
    recommendation,
    expandedUrl: expanded,
  };
}
