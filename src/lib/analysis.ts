// =============================================================================
// Fishin't — Motor de análisis de enlaces (núcleo compartido cliente/servidor)
// =============================================================================
// Filosofía: un enlace desconocido NO se asume seguro. Se parte de un puntaje
// neutral y se premia solo a los dominios oficiales verificados. Los acortadores
// y patrones de estafa restan fuerte. La base de datos comunitaria (reportes de
// usuarios) puede empujar un enlace a "sospechoso" o "peligroso".
// =============================================================================

export type RiskLevel = "safe" | "suspicious" | "dangerous";

export interface UrlAnatomy {
  inputUrl: string;
  normalizedUrl: string;
  host: string;
  tld: string;
  isShortener: boolean;
  shortenerService: string | null;
  hasHttps: boolean;
  subdomainCount: number;
  pathPattern: "vacío" | "normal" | "aleatorio";
  hasRandomQuery: boolean;
  brandImpersonated: string | null;
  /** El host es una IP literal (ej. http://45.33.32.156/...). */
  isIpLiteral: boolean;
  /** Dominio internacionalizado (xn--): vector de homóglifos. */
  isPunycode: boolean;
  /** Dominio oficial que este enlace imita por tipografía (santandor ≈ santander). */
  typosquatOf: string | null;
  /** La terminación del dominio está entre las más abusadas en phishing. */
  hasDangerousTld: boolean;
  /** El dominio está en la whitelist oficial: aquí SÍ sabemos que es legítimo. */
  isOfficialDomain: boolean;
  /**
   * Alojado en una plataforma gratuita (subdominio de terceros) Y eso cuenta
   * como señal: siempre en plataformas para desarrolladores, y en constructores
   * de sitios solo si hay otra señal (ver CONSTRUCTORES_SITIOS).
   */
  freeHostingService: string | null;
  /** Constructor de sitios (Wix, Blogspot…) sin otra señal: solo se advierte. */
  sitioEnConstructor?: string | null;
  /** Marca suplantada que aparece en la RUTA, no en el dominio. */
  brandInPath: string | null;
  redFlags: string[];
  // Campos que el servidor enriquece (no disponibles en el análisis local):
  /** Días desde el registro del dominio (RDAP/WHOIS). null = no se pudo saber. */
  domainAgeDays?: number | null;
  /** ¿Valida la cadena de confianza TLS? null = no se pudo comprobar. */
  certChainValid?: boolean | null;
  /** Dominio consolidado que este imita tipográficamente, hallado sin lista. */
  lookalikeOf?: string | null;
  /** ¿El dominio apunta a algún servidor? false = no existe. null = no se supo. */
  domainResolves?: boolean | null;
  // Campos que la IA (Gemini) puede enriquecer:
  scamCategory?: string | null;
  aiSummary?: string | null;
}

export interface AnalysisResult {
  url: string;
  riskLevel: RiskLevel;
  score: number; // escala 1..7 (1 = peligro, 7 = seguro) para la UI
  rawScore: number; // escala interna 0..100
  reasons: string[];
  recommendation: string;
  anatomy: UrlAnatomy;
  expandedUrl?: string | null;
  community?: {
    /** Hay algo de la comunidad que mostrar (ver `efecto`). */
    matched: boolean;
    matchType: "exacto" | "similar" | null;
    /** Buzones distintos que lo reportaron como estafa en los últimos 30 días. */
    reportCount: number;
    /** Buzones distintos que votaron «legítimo» en los últimos 30 días. */
    legitimoCount?: number;
    /**
     * Qué hizo la comunidad con el veredicto:
     * - "agrava": el analizador ya lo había marcado y la comunidad lo subió a peligroso.
     * - "informa": el analizador ya lo había marcado; los votos se muestran, sin cambiar el color.
     * - "aviso": el analizador no halló señales; se muestra un aviso aparte, sin cambiar el color.
     * - "confirmado": el equipo revisó los reportes y confirmó la estafa (peligroso).
     * - "ninguno": no hay nada que mostrar.
     */
    efecto?: "agrava" | "informa" | "aviso" | "confirmado" | "ninguno";
    /** Estado del caso en la revisión del equipo (ver threat_signatures.sql). */
    revision?: EstadoRevision | null;
  };
  /**
   * Qué fuentes alcanzaron a responder en ESTE análisis. Si una falla o se agota
   * su cuota, el veredicto se calcula con las demás y la persona debe saberlo:
   * no puede ser una degradación silenciosa. Solo lo llena /api/analyze; el
   * análisis local del navegador no consulta ninguna fuente externa.
   */
  fuentes?: FuentesConsultadas;
  /** Momento del análisis (ISO). Un enlace puede cambiar después: el veredicto vale para ese momento. */
  analizadoEn?: string;
}

/** "no-configurada": el despliegue no tiene la clave; "no-respondio": falló o se agotó el tiempo. */
export type EstadoFuente = "respondio" | "no-respondio" | "no-configurada";

export interface FuentesConsultadas {
  safeBrowsing: EstadoFuente;
  virusTotal: EstadoFuente;
  comunidad: EstadoFuente;
  /** Antigüedad del dominio (RDAP o WHOIS de NIC Chile). */
  antiguedad: "respondio" | "sin-dato";
}

// -----------------------------------------------------------------------------
// Listas de referencia
// -----------------------------------------------------------------------------

// Acortadores de URL conocidos (globales + chilenos). Las instituciones serias
// rara vez usan acortadores en comunicaciones oficiales.
export const URL_SHORTENERS: string[] = [
  "bit.ly", "bitly.com", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd",
  "buff.ly", "rebrand.ly", "cutt.ly", "rb.gy", "shorturl.at", "lnk.ink",
  "did.li", "t.ly", "soo.gd", "v.gd", "x.co", "tiny.cc", "cli.gs", "shorte.st",
  "adf.ly", "bc.vc", "bl.ink", "short.io", "kutt.it", "n9.cl", "acortar.link",
  "acortaurl.com", "urlz.fr", "lc.cx", "hyperurl.co", "surl.li", "l.ink",
  "1url.com", "snip.ly", "clck.ru", "u.to", "gg.gg", "shrtco.de", "s.id",
  "qr.ae", "po.st", "ity.im", "q.gs", "u.nu", "rb.gy", "tr.im", "ulvis.net",
  "shorturl.com", "rotf.lol", "tinu.be", "cutt.us", "linklyhq.com",
];

// Dominios oficiales chilenos de confianza (lista blanca).
export const SAFE_DOMAINS: string[] = [
  "bancoestado.cl", "bancochile.cl", "santander.cl", "bci.cl", "scotiabank.cl",
  "itau.cl", "bancofalabella.cl", "bancoripley.cl", "coopeuch.cl", "tenpo.cl",
  "mercadopago.cl", "falabella.com", "ripley.cl", "paris.cl", "lider.cl",
  "correoschile.cl", "chilexpress.cl", "starken.cl", "bluexpress.cl",
  "sii.cl", "gob.cl", "tesoreria.cl", "chileatiende.gob.cl", "registrocivil.cl",
  "afphabitat.cl", "afpcuprum.cl", "afpprovida.cl", "afpmodelo.cl", "afpcapital.cl",
  "metrogas.cl", "enel.cl", "aguasandinas.cl", "cge.cl", "entel.cl", "movistar.cl",
  "wom.cl", "claro.cl", "vtr.com", "autopistacentral.cl", "costaneranorte.cl",
  "tag.cl", "vespucio.cl", "google.com", "microsoft.com", "apple.com",
  "youtube.com", "gmail.com", "outlook.com", "live.com", "office.com",
  "github.com", "facebook.com", "instagram.com", "whatsapp.com", "linkedin.com",
  "x.com", "twitter.com", "amazon.com", "netflix.com", "spotify.com",
  "mercadolibre.cl", "wikipedia.org", "cloudflare.com", "openai.com", "anthropic.com",
  // Dominios propios de marcas de IMPERSONATED_BRANDS que el motor marcaba como
  // imitación de sí mismas (sonda del 17-dic-2026): Correos de Chile usa
  // correos.cl, y Santander y MercadoPago tienen dominios fuera de .cl.
  "correos.cl", "santander.com", "santanderconsumer.cl", "mercadopago.com",
  // La propia app: el analizador marcaba su enlace como sospechoso por estar
  // en vercel.app.
  "fishintt-app.vercel.app",
];

// Marcas frecuentemente suplantadas en estafas chilenas (para detectar imitación).
// `needles` son nombres propios: aparecer en un dominio ajeno ya es imitación.
// `genericas` son palabras del rubro («autopista», «correos», «subsidio») que
// usan también empresas legítimas, como las concesionarias Vespucio Sur o
// Autopista del Sol: solo cuentan si el enlace tiene además otra señal
// estructural. Antes contaban solas y marcaban como imitación a esas empresas
// (sonda del 17-dic-2026).
const IMPERSONATED_BRANDS: { brand: string; needles: string[]; genericas?: string[] }[] = [
  { brand: "BancoEstado", needles: ["bancoestado", "banco-estado", "bestado"] },
  { brand: "Banco de Chile", needles: ["bancochile", "banco-chile", "bch"] },
  { brand: "Santander", needles: ["santander"] },
  { brand: "BCI", needles: ["bci"] },
  { brand: "Chilexpress", needles: ["chilexpress", "chile-express", "chilexp"] },
  { brand: "Correos de Chile", needles: ["correoschile", "correos-chile"], genericas: ["correos"] },
  { brand: "TAG / Autopistas", needles: ["tag"], genericas: ["autopista", "vespucio", "costanera"] },
  { brand: "SII / Tesorería", needles: ["sii", "tesoreria", "tesoreria-gob"], genericas: ["impuestos"] },
  { brand: "ChileAtiende / Gobierno", needles: ["chileatiende", "gob-cl"], genericas: ["subsidio", "bono"] },
  { brand: "Falabella", needles: ["falabella", "cmr"] },
  { brand: "MercadoPago", needles: ["mercadopago", "mercado-pago"] },
];

// Plataformas de hosting gratuito: el dominio padre es legítimo, pero cualquiera
// puede crear un subdominio. Vector habitual para alojar páginas de captura sin
// tener que registrar un dominio propio.
// Plataformas para desarrolladores: una institución o una PyME no publica ahí
// su sitio de cara al cliente, así que estar ahí ya es señal.
const HOSTING_GRATUITO = [
  "web.app", "firebaseapp.com", "pages.dev", "workers.dev", "netlify.app",
  "vercel.app", "github.io", "glitch.me", "repl.co", "replit.app",
  "000webhostapp.com", "herokuapp.com", "onrender.com", "surge.sh", "r2.dev",
  "neocities.org",
];
// Constructores de sitios que sí usan PyMEs y particulares (§2.2.2): estar ahí
// no basta para sospechar; hace falta otra señal (sin HTTPS, palabras de acceso
// en el nombre o la ruta, marca, ruta o parámetros aleatorios).
const CONSTRUCTORES_SITIOS = ["wixsite.com", "weebly.com", "blogspot.com"];
// Palabras de captura de credenciales en el NOMBRE del sitio (no en la ruta).
const NOMBRE_DE_CAPTURA = /(login|signin|password|verifica|validar|account|webmail|wallet)/i;

// Señales de que la ruta corresponde a una captura de credenciales, o a un sitio
// legítimo comprometido (los CMS hackeados cuelgan la página falsa de wp-*).
const RUTA_CREDENCIALES =
  /(login|ingreso|acceso|signin|clave|password|verificar|verificacion|validar|cuenta|account|formulario|actualizar|seguridad|wp-content|wp-includes|wp-admin)/i;

// TLDs frecuentemente abusados en phishing.
const DANGEROUS_TLDS = [
  ".tk", ".ml", ".ga", ".cf", ".gq", ".top", ".click", ".xyz", ".live",
  ".online", ".site", ".info", ".rest", ".buzz", ".cyou", ".sbs", ".monster",
];

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

export function normalizeUrl(input: string): string {
  let s = input.trim();
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  try {
    const u = new URL(s);
    u.hash = "";
    // host en minúscula, sin "www."
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    return u.toString().replace(/\/$/, "");
  } catch {
    return s.toLowerCase();
  }
}

function getTld(host: string): string {
  const i = host.lastIndexOf(".");
  return i >= 0 ? host.slice(i) : "";
}

function looksRandom(segment: string): boolean {
  if (!segment) return false;
  // Cadena corta alfanumérica con mezcla de letras y números o mayúsculas/minúsculas.
  const clean = segment.replace(/[^A-Za-z0-9]/g, "");
  if (clean.length < 4 || clean.length > 16) return false;
  const hasUpper = /[A-Z]/.test(clean);
  const hasLower = /[a-z]/.test(clean);
  const hasDigit = /\d/.test(clean);
  const classes = [hasUpper, hasLower, hasDigit].filter(Boolean).length;
  return classes >= 2;
}

// Coincidencia de marca: para needles largos basta el substring; para los cortos
// (tag, bci, sii, bch, cmr, bono) exigimos límites para no marcar palabras como
// "instagram" (contiene "tag") o "subcity" (contiene "bci").
function matchesBrand(host: string, needle: string): boolean {
  if (needle.length >= 5) return host.includes(needle);
  return new RegExp(`(^|[^a-z0-9])${needle}([^a-z0-9]|$)`).test(host);
}

// Host que es una IP literal. Las instituciones legítimas nunca publican así
// sus servicios de cara al público.
const IP_LITERAL = /^\d{1,3}(\.\d{1,3}){3}$/;

// Dominio internacionalizado (punycode). El estándar URL convierte a "xn--"
// cualquier host con caracteres no-ASCII, que es justamente el vector de
// homóglifos (p. ej. "bancoestado.cl" escrito con 'о' cirílica). Ningún sitio
// chileno legítimo de los que nos interesan lo usa.
function isPunycodeHost(host: string): boolean {
  return host.split(".").some((label) => label.startsWith("xn--"));
}

// Distancia de edición, para detectar imitaciones tipográficas (typosquatting).
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[n];
}

// Etiqueta registrable del host: "santandor" de "www.santandor.cl",
// "chileatiende" de "chileatiende.gob.cl".
function registrableLabel(host: string): string {
  const parts = host.split(".");
  if (parts.length >= 3 && ["gob", "co", "com"].includes(parts[parts.length - 2])) {
    return parts[parts.length - 3] || "";
  }
  return parts.length >= 2 ? parts[parts.length - 2] : host;
}

// ¿El dominio imita tipográficamente a uno oficial? Se exige etiqueta de al
// menos 5 caracteres y distancia muy baja, para no generar falsos positivos.
function findTyposquat(host: string): string | null {
  const label = registrableLabel(host);
  if (label.length < 5) return null;
  const umbral = label.length >= 8 ? 2 : 1;
  for (const safe of SAFE_DOMAINS) {
    const safeLabel = registrableLabel(safe);
    if (safeLabel.length < 5) continue;
    if (label === safeLabel) return null; // es el dominio real, no una imitación
    const d = levenshtein(label, safeLabel);
    if (d > 0 && d <= umbral) return safe;
  }
  return null;
}

// -----------------------------------------------------------------------------
// Anatomía del enlace (determinista)
// -----------------------------------------------------------------------------

export function buildAnatomy(inputUrl: string): UrlAnatomy {
  const normalizedUrl = normalizeUrl(inputUrl);
  const redFlags: string[] = [];

  let host = "";
  let tld = "";
  let hasHttps = false;
  let subdomainCount = 0;
  let pathPattern: UrlAnatomy["pathPattern"] = "vacío";
  let hasRandomQuery = false;
  let rutaCompleta = "";

  try {
    const u = new URL(normalizedUrl);
    host = u.hostname;
    tld = getTld(host);
    hasHttps = u.protocol === "https:";
    subdomainCount = Math.max(0, host.split(".").length - 2);

    rutaCompleta = u.pathname + u.search;
    const firstSeg = u.pathname.split("/").filter(Boolean)[0] || "";
    pathPattern = !firstSeg ? "vacío" : looksRandom(firstSeg) ? "aleatorio" : "normal";

    if (u.search) {
      const params = [...u.searchParams.keys()];
      // Query sin claves reconocibles o con "claves" aleatorias = sospechoso.
      const rawQuery = u.search.replace(/^\?/, "");
      hasRandomQuery =
        params.length === 0 ? looksRandom(rawQuery) : params.some((k) => looksRandom(k));
    }
  } catch {
    redFlags.push("URL mal formada o inválida");
  }

  const shortenerService = URL_SHORTENERS.find((s) => host === s || host.endsWith("." + s)) || null;
  const isShortener = !!shortenerService;

  // Marca suplantada (solo si NO es un dominio oficial).
  const isOfficial = SAFE_DOMAINS.some((d) => host === d || host.endsWith("." + d));
  let brandImpersonated: string | null = null;
  if (!isOfficial) {
    for (const b of IMPERSONATED_BRANDS) {
      if (b.needles.some((n) => matchesBrand(host, n))) {
        brandImpersonated = b.brand;
        break;
      }
    }
  }

  // Indicadores estructurales adicionales (§2.4.1.a: hay que poder decirle al
  // usuario QUÉ indicador se activó, no solo el veredicto).
  const isIpLiteral = IP_LITERAL.test(host);
  const isPunycode = isPunycodeHost(host);
  const typosquatOf = !isOfficial && !isIpLiteral ? findTyposquat(host) : null;
  const hasDangerousTld = DANGEROUS_TLDS.some((t) => host.endsWith(t));
  const isOfficialDomain = isOfficial;

  // Hosting gratuito: el host cuelga de la plataforma, no ES la plataforma.
  const plataformaGratuita =
    [...HOSTING_GRATUITO, ...CONSTRUCTORES_SITIOS].find((p) => host.endsWith("." + p)) || null;

  // Marca en la RUTA. Solo cuenta si además la ruta parece un flujo de
  // credenciales o de CMS comprometido: un medio de prensa puede nombrar
  // legítimamente a un banco en la URL de una noticia.
  let brandInPath: string | null = null;
  if (!isOfficial && rutaCompleta && RUTA_CREDENCIALES.test(rutaCompleta)) {
    const ruta = rutaCompleta.toLowerCase();
    for (const b of IMPERSONATED_BRANDS) {
      // En la ruta valen también las palabras genéricas: la regla ya exige que
      // la ruta parezca un flujo de credenciales.
      if ([...b.needles, ...(b.genericas ?? [])].some((n) => n.length >= 5 && ruta.includes(n))) {
        brandInPath = b.brand;
        break;
      }
    }
  }

  // Constructor de sitios: cuenta solo con otra señal.
  const esConstructor = !!plataformaGratuita && CONSTRUCTORES_SITIOS.includes(plataformaGratuita);
  const nombreEnPlataforma = plataformaGratuita ? host.slice(0, -(plataformaGratuita.length + 1)) : "";
  const constructorConSenales =
    !hasHttps ||
    pathPattern === "aleatorio" ||
    hasRandomQuery ||
    NOMBRE_DE_CAPTURA.test(nombreEnPlataforma) ||
    RUTA_CREDENCIALES.test(rutaCompleta) ||
    !!brandImpersonated ||
    !!brandInPath;
  const freeHostingService =
    plataformaGratuita && (!esConstructor || constructorConSenales) ? plataformaGratuita : null;
  const sitioEnConstructor = plataformaGratuita && !freeHostingService ? plataformaGratuita : null;

  // Palabra genérica del rubro: cuenta como imitación solo con otra señal que
  // un sitio legítimo no suele tener. No se incluye la ruta de credenciales:
  // la concesionaria legítima también tiene su página de ingreso.
  if (!isOfficial && !brandImpersonated) {
    const otraSenal =
      isShortener || hasDangerousTld || !hasHttps || !!plataformaGratuita ||
      pathPattern === "aleatorio" || hasRandomQuery || subdomainCount > 2 ||
      isIpLiteral || isPunycode || !!typosquatOf;
    if (otraSenal) {
      for (const b of IMPERSONATED_BRANDS) {
        if ((b.genericas ?? []).some((n) => matchesBrand(host, n))) {
          brandImpersonated = b.brand;
          break;
        }
      }
    }
  }

  if (freeHostingService)
    redFlags.push(`Alojado en hosting gratuito (${freeHostingService})`);
  if (brandInPath)
    redFlags.push(`Menciona a ${brandInPath} en la ruta, pero el dominio no le pertenece`);
  if (isIpLiteral) redFlags.push("El enlace apunta a una dirección IP, no a un dominio");
  if (isPunycode) redFlags.push("Dominio con caracteres especiales (posible homóglifo)");
  if (typosquatOf) redFlags.push(`Se parece al dominio oficial ${typosquatOf} pero no lo es`);
  if (isShortener) redFlags.push(`Enlace acortado (${shortenerService})`);
  if (hasDangerousTld) redFlags.push(`TLD de alto riesgo (${tld})`);
  if (!hasHttps) redFlags.push("Sin HTTPS (conexión no cifrada)");
  if (subdomainCount > 2) redFlags.push("Demasiados subdominios");
  if (pathPattern === "aleatorio") redFlags.push("Ruta con apariencia aleatoria");
  if (hasRandomQuery) redFlags.push("Parámetros de URL aleatorios/inusuales");
  if (brandImpersonated) redFlags.push(`Imita el nombre de ${brandImpersonated}`);

  return {
    inputUrl,
    normalizedUrl,
    host,
    tld,
    isShortener,
    shortenerService,
    hasHttps,
    subdomainCount,
    pathPattern,
    hasRandomQuery,
    brandImpersonated,
    isIpLiteral,
    isPunycode,
    typosquatOf,
    hasDangerousTld,
    isOfficialDomain,
    freeHostingService,
    sitioEnConstructor,
    brandInPath,
    redFlags,
    domainAgeDays: null,
    certChainValid: null,
    lookalikeOf: null,
    domainResolves: null,
    scamCategory: null,
    aiSummary: null,
  };
}

// -----------------------------------------------------------------------------
// Firma para comparar enlaces "similares" en la base comunitaria
// -----------------------------------------------------------------------------

export function buildSignature(a: UrlAnatomy): string {
  // Misma firma => enlaces estructuralmente equivalentes.
  return [
    a.isShortener ? `short:${a.shortenerService}` : `host:${a.host}`,
    `tld:${a.tld}`,
    `path:${a.pathPattern}`,
    a.brandImpersonated ? `brand:${a.brandImpersonated}` : "brand:none",
  ].join("|");
}

// -----------------------------------------------------------------------------
// Scoring (0..100, mayor = más seguro)
// -----------------------------------------------------------------------------

/**
 * Revisión humana: con 3 buzones sobre el mismo sitio, el caso pasa a la cola
 * del equipo. «pendiente» no cambia nada; «confirmado» lo deja en rojo;
 * «descartado» borra los votos anteriores a la decisión (lo hace la base).
 */
export type EstadoRevision = "pendiente" | "confirmado" | "descartado";

export interface CommunityHit {
  matchType: "exacto" | "similar";
  /** Votos «estafa» vigentes, uno por buzón (ver threat_signatures.sql). */
  reportCount: number;
  /** Votos «legítimo» vigentes, uno por buzón. */
  legitimoCount?: number;
  /** Decisión del equipo sobre el sitio (o el enlace, si es de acortador). */
  revision?: EstadoRevision | null;
}

/**
 * Buzones distintos que deben votar «estafa» para que la comunidad pese.
 * Los votos ya vienen contados por buzón, con 30 días de vigencia y a lo más
 * 10 enlaces por cuenta al día: ver threat_signatures.sql.
 */
const UMBRAL_REPORTES = 3;
/** Proporción mínima de votos «estafa» sobre el total para que cuenten. */
const ACUERDO_MINIMO = 0.7;

/**
 * Interpreta las filas de la RPC match_threats. Prefiere la coincidencia
 * exacta; si el enlace exacto no tiene votos «estafa», usa la del mismo sitio.
 * Acepta también la versión anterior de la RPC (solo report_count), para que
 * la app no se rompa si se publica antes de ejecutar el SQL nuevo.
 */
export function comunidadDesdeFilas(filas: unknown): CommunityHit | null {
  if (!Array.isArray(filas)) return null;
  const estado = filas.find((x: any) => x?.match_type === "revision")?.revision;
  const revision: EstadoRevision | null =
    estado === "pendiente" || estado === "confirmado" || estado === "descartado" ? estado : null;
  const votos = votosDesdeFilas(filas);
  if (votos) return { ...votos, revision };
  // Una confirmación vale aunque los votos ya hayan vencido.
  return revision === "confirmado" ? { matchType: "similar", reportCount: 0, legitimoCount: 0, revision } : null;
}

function votosDesdeFilas(filas: any[]): CommunityHit | null {
  const leer = (tipo: "exacto" | "similar"): CommunityHit | null => {
    const f = filas.find((x: any) => x?.match_type === tipo);
    if (!f) return null;
    const estafa = Number(f.votos_estafa ?? f.report_count) || 0;
    const legitimo = Number(f.votos_legitimo) || 0;
    return estafa + legitimo > 0 ? { matchType: tipo, reportCount: estafa, legitimoCount: legitimo } : null;
  };
  const exacto = leer("exacto");
  if (exacto && exacto.reportCount > 0) return exacto;
  return leer("similar") ?? exacto;
}

/** Nivel, puntaje 1..7 y recomendación que corresponden a un puntaje interno. */
function clasificarPuntaje(
  raw: number,
  isOfficial: boolean
): Pick<AnalysisResult, "riskLevel" | "score" | "recommendation"> {
  const score = Math.round((raw / 100) * 6) + 1; // 1..7
  if (raw >= 67) {
    return {
      riskLevel: "safe",
      score,
      // Honestidad del veredicto: solo con un dominio de la whitelist sabemos que
      // el sitio es legítimo. En el resto únicamente sabemos que NO hallamos
      // señales, que no es lo mismo, y el motor no detecta el 100% de los casos.
      recommendation: isOfficial
        ? "Es el sitio oficial. Aun así, nunca ingreses tus claves si llegaste desde un enlace que no pediste."
        : "No encontramos señales de fraude, pero eso no garantiza que el sitio sea legítimo. Si te llegó sin que lo pidieras, verifica por un canal oficial antes de ingresar datos.",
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

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Aplica los votos de la comunidad sobre un veredicto YA calculado por el
 * analizador. Debe ir al final del pipeline, después de todas las señales
 * técnicas, porque la regla depende de lo que el analizador concluyó.
 *
 * Regla (diciembre 2026, tras la prueba PS-10; sigue a urlscan, VirusTotal,
 * Safe Browsing y SmartScreen, donde los votos nunca deciden solos):
 * - El color lo decide el analizador. La comunidad solo puede AGRAVAR un enlace
 *   que el analizador ya marcó: con 3 buzones o más y al menos 70 % de votos
 *   «estafa», pasa a peligroso.
 * - Si el analizador no halló señales, los votos nunca cambian el color. Con 3
 *   buzones o más en ESE enlace se muestra un aviso aparte; con menos, nada.
 *   Así, quien controle varias cuentas no puede pintar de amarillo a una PyME.
 * - Los votos de otras direcciones del mismo sitio («similar») nunca generan
 *   el aviso: un reporte no contagia al resto del dominio.
 * - Los sitios oficiales no cambian nunca.
 */
export function aplicarComunidad(
  r: AnalysisResult,
  c: CommunityHit | null | undefined
): AnalysisResult {
  const ninguno = { matched: false, matchType: null, reportCount: 0, legitimoCount: 0, efecto: "ninguno" as const };
  if (!c) return { ...r, community: ninguno };

  const estafa = c.reportCount;
  const legitimo = c.legitimoCount ?? 0;
  const decisivo = estafa >= UMBRAL_REPORTES && estafa / (estafa + legitimo) >= ACUERDO_MINIMO;
  const datos = { matchType: c.matchType, reportCount: estafa, legitimoCount: legitimo, revision: c.revision ?? null };
  const cuentas = plural(estafa, "cuenta", "cuentas distintas");

  // Revisión humana: una persona del equipo miró el caso y confirmó la estafa.
  // Es lo único que puede poner en rojo un enlace en el que el analizador no
  // vio nada (p. ej. una estafa alojada en un WordPress hackeado). Los sitios
  // oficiales quedan fuera: un error del equipo no puede bloquear al banco.
  if (c.revision === "confirmado" && !r.anatomy.isOfficialDomain) {
    const raw = Math.min(r.rawScore, 12);
    return {
      ...r,
      rawScore: raw,
      ...clasificarPuntaje(raw, false),
      reasons: [
        c.matchType === "exacto" || c.reportCount === 0
          ? "⚠ El equipo de Fishin't revisó los reportes y confirmó que es una estafa"
          : "⚠ El equipo de Fishin't revisó los reportes de este sitio y confirmó que es una estafa",
        ...r.reasons,
      ],
      community: { ...datos, matched: true, efecto: "confirmado" },
    };
  }
  if (estafa < 1) return { ...r, community: ninguno };

  if (r.anatomy.isOfficialDomain) {
    if (!decisivo) return { ...r, community: ninguno };
    return {
      ...r,
      reasons: [
        ...r.reasons,
        "Hay reportes de usuarios sobre este sitio, pero es un dominio oficial verificado. Desconfía de cómo llegaste al enlace",
      ],
      community: ninguno,
    };
  }

  if (r.riskLevel === "safe") {
    const aviso = decisivo && c.matchType === "exacto";
    return {
      ...r,
      community: aviso ? { ...datos, matched: true, efecto: "aviso" } : ninguno,
    };
  }

  if (decisivo) {
    const raw = Math.min(r.rawScore, 12);
    return {
      ...r,
      rawScore: raw,
      ...clasificarPuntaje(raw, false),
      reasons: [
        c.matchType === "exacto"
          ? `⚠ Reportado como estafa por ${cuentas} de la comunidad`
          : `⚠ Otras direcciones de este sitio fueron reportadas como estafa por ${cuentas} de la comunidad`,
        ...r.reasons,
      ],
      community: { ...datos, matched: true, efecto: "agrava" },
    };
  }

  return {
    ...r,
    reasons: [
      ...r.reasons,
      c.matchType === "exacto"
        ? `${plural(estafa, "cuenta de la comunidad lo reportó", "cuentas de la comunidad lo reportaron")} como estafa; todavía no alcanza para cambiar el resultado`
        : `${plural(estafa, "cuenta de la comunidad reportó", "cuentas de la comunidad reportaron")} otra dirección de este sitio como estafa`,
    ],
    community: { ...datos, matched: true, efecto: "informa" },
  };
}

export function scoreUrl(a: UrlAnatomy, community?: CommunityHit | null): AnalysisResult {
  const reasons: string[] = [];
  let raw = 100;

  const isOfficial = SAFE_DOMAINS.some((d) => a.host === d || a.host.endsWith("." + d));

  if (a.host === "") {
    raw = 10;
    reasons.push("URL mal formada o inválida");
  } else if (isOfficial) {
    raw = 95;
    reasons.push("Dominio oficial verificado");
  } else {
    if (a.isShortener) {
      raw -= 65;
      reasons.push(`Enlace acortado (${a.shortenerService}) — oculta el destino real`);
    }
    if (a.hasDangerousTld) {
      raw -= 40;
      reasons.push(`TLD frecuentemente usado en phishing (${a.tld})`);
    }
    if (!a.hasHttps) {
      raw -= 20;
      reasons.push("Sitio sin HTTPS (conexión no cifrada)");
    }
    if (a.subdomainCount > 2) {
      raw -= 15;
      reasons.push("Múltiples subdominios sospechosos");
    }
    if (a.brandImpersonated) {
      raw -= 45;
      reasons.push(`Imita el nombre de ${a.brandImpersonated} sin ser su dominio oficial`);
    }
    if (a.brandInPath) {
      raw -= 40;
      reasons.push(
        `La dirección nombra a ${a.brandInPath} en la ruta, pero el dominio (${a.host}) no le pertenece: puede ser un sitio ajeno vulnerado`
      );
    }
    if (a.freeHostingService) {
      raw -= 35;
      reasons.push(
        `Alojado en ${a.freeHostingService}, una plataforma gratuita donde cualquiera puede publicar`
      );
    }
    if (a.isIpLiteral) {
      raw -= 50;
      reasons.push(
        "Apunta a una dirección IP en vez de un dominio: los servicios legítimos nunca lo hacen"
      );
    }
    if (a.typosquatOf) {
      raw -= 50;
      reasons.push(
        `Imita tipográficamente al dominio oficial ${a.typosquatOf} (cambia o quita letras)`
      );
    }
    if (a.isPunycode) {
      raw -= 35;
      reasons.push(
        "El dominio usa caracteres de otro alfabeto para parecerse a uno real (homóglifos)"
      );
    }
    if (a.pathPattern === "aleatorio") {
      raw -= 12;
      reasons.push("Ruta con caracteres aleatorios (típico de campañas masivas)");
    }
    if (a.hasRandomQuery) {
      raw -= 15;
      reasons.push("Parámetros de URL aleatorios/inusuales");
    }
    if (raw === 100) {
      // Sin señales de riesgo: tratar como seguro (pero no perfecto como un
      // dominio oficial verificado). Esto evita marcar como sospechoso a
      // cualquier sitio legítimo desconocido (youtube, github, etc.).
      raw = 80;
      reasons.push("Sin señales de riesgo detectadas");
      if (a.sitioEnConstructor) {
        reasons.push(
          `Está en ${a.sitioEnConstructor}, donde cualquiera puede crear un sitio gratis: no podemos confirmar quién está detrás`
        );
      }
    }
  }

  raw = Math.max(0, Math.min(100, raw));

  const motor: AnalysisResult = {
    url: a.inputUrl,
    rawScore: raw,
    ...clasificarPuntaje(raw, isOfficial),
    reasons,
    anatomy: a,
  };

  // La comunidad se aplica sobre el veredicto del analizador, nunca antes.
  // En /api/analyze se llama con community = null y aplicarComunidad() va al
  // final, después de las señales de red.
  return aplicarComunidad(motor, community);
}

// Conveniencia: análisis 100% determinista en una llamada (fallback sin red/IA).
export function analyzeLocally(inputUrl: string, community?: CommunityHit | null): AnalysisResult {
  return scoreUrl(buildAnatomy(inputUrl), community);
}
