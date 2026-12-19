"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Shield,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Search,
  Link as LinkIcon,
  Users,
  Microscope,
} from "lucide-react";
import { analyzeLocally, type AnalysisResult, type EstadoFuente } from "@/lib/analysis";
import { recordAnalysis } from "@/lib/activity";
import { recordAlert } from "@/lib/network";
import { getSupabase } from "@/lib/supabase";
import { isLoggedIn } from "@/lib/session";
import { Microcapsula } from "@/components/Microcapsula";

// Extrae el primer enlace de un texto. Al compartir desde Android, la URL suele
// venir incrustada en el campo "text" junto a otras palabras, no en "url".
function extraerUrl(texto: string): string {
  const m = texto.match(/https?:\/\/[^\s]+/i);
  if (m) return m[0];
  // Sin esquema: algo con forma de dominio.
  const d = texto.match(/[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/[^\s]*)?/i);
  return d ? d[0] : texto.trim();
}

function AnalizarContent() {
  const params = useSearchParams();
  const [url, setUrl] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);

  // Entrada desde "Compartir con Fishin't" del sistema operativo (§2.4.1.a),
  // declarada como share_target en public/manifest.json.
  useEffect(() => {
    const compartido = params.get("url") || params.get("text") || "";
    if (!compartido.trim()) return;
    const limpio = extraerUrl(compartido);
    setUrl(limpio);
    void analizar(limpio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  async function analizar(valor: string) {
    if (!valor.trim()) return;
    setAnalyzing(true);
    setResult(null);

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: valor }),
      });
      if (!res.ok) throw new Error("API error");
      const data: AnalysisResult = await res.json();
      setResult(data);
      recordAnalysis(data.riskLevel !== "safe");
      // Si el usuario es protegido de una red, avisa al admin (best-effort).
      // Solo el dominio: la ruta y los parámetros no se guardan en la alerta.
      if (data.riskLevel !== "safe") void recordAlert(data.anatomy.host, data.riskLevel);
    } catch {
      // Fallback: análisis determinista en el cliente (sin red/comunidad).
      const local = analyzeLocally(valor);
      setResult(local);
      recordAnalysis(local.riskLevel !== "safe");
      if (local.riskLevel !== "safe") void recordAlert(local.anatomy.host, local.riskLevel);
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    await analizar(url);
  }

  function reset() {
    setUrl("");
    setResult(null);
  }

  return (
    <div className="fade-in">
      {/* Header */}
      <div className="px-5 pt-6 pb-4 bg-white border-b border-navy-50">
        <Link href="/home" className="inline-flex items-center gap-2 text-navy-500 hover:text-navy-700 text-sm mb-3">
          <ArrowLeft className="w-4 h-4" /> Volver
        </Link>
        <h1 className="text-2xl font-bold text-navy-700">Analizar enlace</h1>
        <p className="text-sm text-navy-500 mt-1">
          Pega cualquier URL sospechosa y verifica su riesgo en segundos
        </p>
      </div>

      <div className="px-5 py-5">
        {/* Form */}
        {!result && !analyzing && (
          <form onSubmit={handleAnalyze} className="space-y-3">
            <div className="bg-white rounded-2xl shadow-card p-4">
              <label className="text-xs font-semibold text-navy-500 uppercase tracking-wide mb-2 block">
                URL sospechosa
              </label>
              <div className="relative">
                <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-navy-300" />
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://ejemplo-sospechoso.com"
                  className="w-full pl-10 pr-3 py-3 bg-surface-alt border border-navy-100 rounded-xl text-navy-700 placeholder-navy-300 focus:outline-none focus:ring-2 focus:ring-navy-300 focus:border-transparent text-sm"
                  autoFocus
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!url.trim()}
              className="w-full bg-navy-700 hover:bg-navy-800 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold py-4 rounded-2xl transition-colors flex items-center justify-center gap-2"
            >
              <Shield className="w-5 h-5" /> Analizar enlace
            </button>
            <p className="text-xs text-navy-400 text-center">
              Para verificarlo, el enlace se envía completo a Google Safe Browsing y VirusTotal.
              No analices enlaces que contengan tus datos personales o claves.
            </p>

            {/* Tips */}
            <div className="bg-white rounded-2xl shadow-card p-5 mt-4">
              <h3 className="text-sm font-semibold text-navy-700 mb-3">¿Qué analizamos?</h3>
              <ul className="space-y-2 text-sm text-navy-600">
                <li className="flex gap-2"><span className="text-safe-500">•</span> Anatomía del enlace (acortadores, dominio, ruta, parámetros)</li>
                <li className="flex gap-2"><span className="text-safe-500">•</span> Expansión del destino real de enlaces acortados</li>
                <li className="flex gap-2"><span className="text-safe-500">•</span> Base de datos comunitaria de enlaces reportados</li>
                <li className="flex gap-2"><span className="text-safe-500">•</span> Patrones de estafas conocidas en Chile</li>
              </ul>
            </div>

            {/* Ejemplos de prueba */}
            <div className="bg-navy-50 rounded-2xl p-4 mt-4">
              <p className="text-xs font-semibold text-navy-600 uppercase tracking-wide mb-2">
                Prueba estos ejemplos
              </p>
              <div className="space-y-1.5">
                {[
                  { url: "bancoestado.cl", label: "Sitio oficial (seguro)" },
                  { url: "https://bit.ly/4vhSAdt?17l6", label: "Falso cobro TAG" },
                  { url: "https://did.li/Qg3ZH", label: "Falso subsidio" },
                ].map((ex) => (
                  <button
                    key={ex.url}
                    onClick={() => setUrl(ex.url)}
                    className="block w-full text-left text-xs bg-white hover:bg-surface-alt rounded-lg px-3 py-2 border border-navy-100"
                  >
                    <span className="font-mono text-navy-700 break-all">{ex.url}</span>
                    <span className="text-navy-400 ml-2">— {ex.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </form>
        )}

        {/* Analyzing state */}
        {analyzing && (
          <div className="flex flex-col items-center justify-center py-16 fade-in">
            <div className="relative mb-6">
              <div className="w-24 h-24 bg-brand-500 rounded-full flex items-center justify-center pulse-ring">
                <Shield className="w-10 h-10 text-white animate-pulse" />
              </div>
            </div>
            <p className="text-lg font-semibold text-navy-700">Analizando enlace...</p>
            <p className="text-sm text-navy-400 mt-1">Expandiendo destino y cruzando reportes</p>
            <Loader2 className="w-5 h-5 text-navy-400 animate-spin mt-4" />
          </div>
        )}

        {/* Result */}
        {result && !analyzing && (
          <div className="fade-in">
            <RiskResult result={result} />

            {/* Paso 6 del flujo (§5.1): intervención formativa en el momento crítico */}
            <Microcapsula result={result} />

            <div className="mt-4 space-y-3">
              <button
                onClick={reset}
                className="w-full bg-navy-700 hover:bg-navy-800 text-white font-semibold py-3.5 rounded-2xl transition-colors"
              >
                Analizar otro enlace
              </button>
              {result.riskLevel !== "safe" ? (
                <Link
                  href={`/reportar?url=${encodeURIComponent(result.url)}`}
                  className="block w-full border-2 border-brand-500 text-brand-500 font-semibold py-3 rounded-2xl text-center hover:bg-brand-50 transition-colors"
                >
                  Reportar como amenaza
                </Link>
              ) : (
                // «Sin señales» no es «seguro»: el motor no detecta todo, y la
                // estafa alojada en un sitio limpio solo la cubren los reportes y
                // la revisión humana. Por eso también se puede reportar aquí, con
                // menos énfasis. En un sitio oficial no: ningún reporte lo cambia
                // (ver aplicarComunidad), y ofrecerlo prometería algo falso.
                // La letra chica describe el mecanismo sin prometer que alguien
                // revise: «pendiente» no cambia nada si el equipo no revisa.
                !result.anatomy.isOfficialDomain && (
                  <div className="text-center">
                    <Link
                      href={`/reportar?url=${encodeURIComponent(result.url)}`}
                      className="inline-block text-sm text-navy-500 hover:text-navy-700 font-medium pt-2 underline"
                    >
                      ¿Igual te parece una estafa? Repórtalo
                    </Link>
                    <p className="text-xs text-navy-400 mt-1 px-4">
                      Si tres personas distintas lo reportan, pasa a la cola de revisión del equipo.
                    </p>
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Lo que dice la comunidad, separado del veredicto del analizador. Los votos
// solo agravan un enlace que el analizador ya marcó; sobre uno sin señales se
// muestran como aviso aparte y el color no cambia (ver aplicarComunidad). Lo
// único que pone en rojo un sitio sin señales es la confirmación del equipo.
function AvisoComunidad({ result }: { result: AnalysisResult }) {
  const c = result.community;
  // La sesión vive en sessionStorage: se lee después de montar.
  const [logueado, setLogueado] = useState(false);
  const [voto, setVoto] = useState<"listo" | "enviando" | "ok" | "limite" | "error">("listo");
  useEffect(() => setLogueado(isLoggedIn()), []);

  if (!c?.matched || !c.efecto || c.efecto === "ninguno") return null;

  const n = c.reportCount;
  const cuentas = `${n} ${n === 1 ? "cuenta" : "cuentas distintas"}`;
  const exacto = c.matchType === "exacto";
  const texto = {
    agrava: exacto
      ? `Reportado como estafa por ${cuentas} de la comunidad`
      : `Otras direcciones de este sitio fueron reportadas como estafa por ${cuentas}`,
    informa: exacto
      ? `${cuentas} lo ${n === 1 ? "reportó" : "reportaron"} como estafa. Todavía no alcanza para cambiar el resultado.`
      : `${cuentas} ${n === 1 ? "reportó" : "reportaron"} otra dirección de este sitio como estafa.`,
    aviso: `${cuentas} lo reportaron como estafa, pero nuestro análisis no encontró señales técnicas. Si te llegó sin pedirlo, verifica por un canal oficial antes de ingresar datos.`,
    confirmado: "El equipo de Fishin't revisó los reportes y confirmó que es una estafa.",
  }[c.efecto];
  const grave = c.efecto === "agrava" || c.efecto === "confirmado";
  const m = c.legitimoCount ?? 0;

  async function votarLegitimo() {
    const supabase = getSupabase();
    if (!supabase) return;
    setVoto("enviando");
    try {
      const { data, error } = await supabase.rpc("votar_legitimo", {
        p_normalized: result.anatomy.normalizedUrl,
      });
      setVoto(error ? "error" : data === "ok" ? "ok" : data === "limite" ? "limite" : "error");
    } catch {
      setVoto("error");
    }
  }

  return (
    <div className="bg-white/80 backdrop-blur rounded-xl p-3 mb-4">
      <div className="flex items-start gap-2">
        <Users
          className={`w-4 h-4 flex-shrink-0 mt-0.5 ${grave ? "text-brand-500" : "text-warn-500"}`}
        />
        <div className="text-xs font-medium text-navy-700">
          {texto}
          {m > 0 && c.efecto !== "confirmado" && (
            <span className="block mt-1 text-navy-500">
              {m} {m === 1 ? "cuenta cree" : "cuentas creen"} que es legítimo.
            </span>
          )}
          {c.revision === "pendiente" && (
            <span className="block mt-1 text-navy-500">Está en la cola de revisión del equipo de Fishin&apos;t.</span>
          )}
        </div>
      </div>
      {/* Tras la confirmación del equipo, un voto ya no cambia nada: no se ofrece. */}
      {exacto && c.efecto !== "confirmado" && logueado && getSupabase() && (
        <div className="mt-2 pl-6 text-xs">
          {voto === "listo" || voto === "enviando" ? (
            <button
              type="button"
              onClick={votarLegitimo}
              disabled={voto === "enviando"}
              className="font-semibold text-navy-700 underline disabled:opacity-50"
            >
              {voto === "enviando" ? "Enviando…" : "Creo que es legítimo"}
            </button>
          ) : (
            <span className="text-navy-500">
              {voto === "ok" &&
                "Registramos tu voto. Vale por 30 días y solo puede deshacer lo que agregó la comunidad, no las señales del analizador."}
              {voto === "limite" && "Alcanzaste el máximo de 10 votos en 24 horas."}
              {voto === "error" && "No pudimos registrar tu voto en este momento."}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function RiskResult({ result }: { result: AnalysisResult }) {
  const a = result.anatomy;
  const config = {
    safe: {
      // El motor NO detecta el 100% de los casos: un check verde que diga
      // "Seguro" sobre un enlace que solo no activó señales le fabrica al
      // usuario la confianza que el estafador necesita. Cuando el dominio está
      // en la whitelist sí lo sabemos; en el resto, solo sabemos que no hallamos
      // nada, y la etiqueta lo dice tal cual.
      Icon: a.isOfficialDomain ? CheckCircle2 : Search,
      label: a.isOfficialDomain ? "Sitio oficial" : "Sin señales de riesgo",
      bg: "bg-safe-50", border: "border-safe-200",
      text: "text-safe-900", score: "text-safe-500", barFill: "bg-safe-500",
    },
    suspicious: {
      Icon: AlertCircle, label: "Sospechoso", bg: "bg-warn-50", border: "border-warn-200",
      text: "text-warn-900", score: "text-warn-500", barFill: "bg-warn-500",
    },
    dangerous: {
      Icon: AlertTriangle, label: "Peligroso", bg: "bg-brand-50", border: "border-brand-200",
      text: "text-brand-900", score: "text-brand-500", barFill: "bg-brand-500",
    },
  }[result.riskLevel];

  const { Icon } = config;

  return (
    <div className={`rounded-3xl border-2 ${config.border} ${config.bg} p-6`}>
      <div className="flex items-start gap-3 mb-4">
        <Icon className={`w-7 h-7 ${config.score} flex-shrink-0 mt-1`} />
        <div className="flex-1 min-w-0">
          <div className={`text-xs font-semibold uppercase tracking-wide ${config.text}`}>
            Resultado
          </div>
          <div className={`text-2xl sm:text-3xl font-bold leading-tight ${config.text}`}>{config.label}</div>
        </div>
      </div>

      {/* Comunidad */}
      <AvisoComunidad result={result} />

      <div className="bg-white/70 backdrop-blur rounded-xl p-3 mb-4">
        <div className="text-xs font-semibold text-navy-500 uppercase tracking-wide mb-1">
          URL analizada
        </div>
        <div className="font-mono text-sm text-navy-700 break-all">{result.url}</div>
        {result.expandedUrl && (
          <div className="mt-2 pt-2 border-t border-navy-100">
            <div className="text-xs font-semibold text-navy-500 uppercase tracking-wide mb-1">
              Destino real
            </div>
            <div className="font-mono text-xs text-brand-600 break-all">{result.expandedUrl}</div>
          </div>
        )}
      </div>

      {/* Anatomía */}
      <div className="bg-white/70 backdrop-blur rounded-xl p-3 mb-4">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-navy-500 uppercase tracking-wide mb-2">
          <Microscope className="w-3.5 h-3.5" /> Anatomía del enlace
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Chip label={`Host: ${a.host || "—"}`} />
          {a.isShortener && <Chip label={`Acortador: ${a.shortenerService}`} danger />}
          <Chip label={a.hasHttps ? "HTTPS" : "Sin HTTPS"} danger={!a.hasHttps} />
          <Chip label={`Ruta: ${a.pathPattern}`} danger={a.pathPattern === "aleatorio"} />
          {a.brandImpersonated && <Chip label={`Imita: ${a.brandImpersonated}`} danger />}
          {a.scamCategory && <Chip label={a.scamCategory} danger />}
        </div>
      </div>

      <div className="mb-4">
        <div className="text-xs font-semibold text-navy-500 uppercase tracking-wide mb-2">
          Razones detectadas
        </div>
        <ul className="space-y-1.5">
          {result.reasons.map((r, i) => (
            <li key={i} className={`text-sm flex gap-2 ${config.text}`}>
              <span className={config.score}>•</span> {r}
            </li>
          ))}
        </ul>
      </div>

      <div className={`text-sm ${config.text} leading-relaxed border-t border-white/50 pt-4 font-medium`}>
        {result.recommendation}
      </div>

      <FuentesDelAnalisis result={result} />
    </div>
  );
}

// Qué fuentes alcanzaron a responder y cuándo se hizo el análisis. Si una lista
// externa falla o agota su cuota, el resultado sale igual, con las demás: quien
// lo lee tiene que saber que esta vez faltó una (observación del profesor sobre
// la «degradación silenciosa»). Y como un enlace puede cambiar después de
// revisado, el veredicto lleva su hora.
const NOMBRE_FUENTE: Record<"safeBrowsing" | "virusTotal" | "comunidad", string> = {
  safeBrowsing: "Google Safe Browsing",
  virusTotal: "VirusTotal",
  comunidad: "reportes de la comunidad",
};

function FuentesDelAnalisis({ result }: { result: AnalysisResult }) {
  const f = result.fuentes;
  if (!f) {
    return (
      <p className="mt-3 text-xs text-navy-600 leading-relaxed">
        Revisado solo en tu teléfono: no se pudo consultar el servidor, así que faltan las listas de
        amenazas, la antigüedad del dominio y los reportes de la comunidad. Vuelve a analizarlo con
        conexión.
      </p>
    );
  }
  const claves = ["safeBrowsing", "virusTotal", "comunidad"] as const;
  const con = (e: EstadoFuente) => claves.filter((k) => f[k] === e).map((k) => NOMBRE_FUENTE[k]);
  const respondieron = ["el analizador de Fishin't", ...con("respondio")];
  const fallaron = con("no-respondio");
  const fecha = result.analizadoEn ? new Date(result.analizadoEn) : null;
  return (
    <div className="mt-3 text-xs text-navy-600 leading-relaxed space-y-1">
      {fecha && !isNaN(fecha.getTime()) && (
        <p>
          Analizado el{" "}
          {fecha.toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" })} a
          las {fecha.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}.
        </p>
      )}
      <p>Revisado con: {listaEnPalabras(respondieron)}.</p>
      {fallaron.length > 0 && (
        <p className="font-semibold text-warn-900">
          No respondió: {listaEnPalabras(fallaron)}. El resultado se calculó con las demás fuentes y
          puede ser menos completo; vuelve a analizarlo en unos minutos.
        </p>
      )}
      <p>Un enlace puede cambiar después de revisado. Si vas a abrirlo más tarde, vuelve a analizarlo.</p>
    </div>
  );
}

function listaEnPalabras(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`;
}

function Chip({ label, danger = false }: { label: string; danger?: boolean }) {
  return (
    <span
      className={`text-[11px] font-medium px-2 py-1 rounded-lg ${
        danger ? "bg-brand-100 text-brand-700" : "bg-navy-50 text-navy-600"
      }`}
    >
      {label}
    </span>
  );
}

export default function AnalizarPage() {
  return (
    <Suspense fallback={null}>
      <AnalizarContent />
    </Suspense>
  );
}
