"use client";

// Panel de revisión humana: solo para las cuentas del equipo (equipo_revision).
// Un reporte es una SOLICITUD de revisión (como en PhishTank o Netcraft): con
// 3 buzones distintos sobre el mismo sitio, el caso llega aquí. Si nadie lo
// revisa no pasa nada malo: decide el analizador, igual que sin equipo.
// No está en el BottomNav (máximo 5 pestañas): se entra desde /perfil.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ShieldAlert,
  ShieldCheck,
  ExternalLink,
  Loader2,
  Lock,
  Info,
  Users,
} from "lucide-react";
import { buildAnatomy } from "@/lib/analysis";
import { isLoggedIn } from "@/lib/session";
import {
  esEquipoRevision,
  listarRevisiones,
  decidirRevision,
  herramientasDeRevision,
  desactivarEnlace,
  type CasoRevision,
  type DecisionRevision,
} from "@/lib/revision";

type Vista = "pendiente" | "decididos";

const fecha = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("es-CL", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

export default function RevisionPage() {
  const [acceso, setAcceso] = useState<"cargando" | "si" | "no">("cargando");
  const [vista, setVista] = useState<Vista>("pendiente");
  const [casos, setCasos] = useState<CasoRevision[] | null>(null);
  const [pendientes, setPendientes] = useState<number | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoggedIn()) {
      setAcceso("no");
      return;
    }
    void esEquipoRevision().then((si) => setAcceso(si ? "si" : "no"));
  }, []);

  const cargar = useCallback(async (v: Vista) => {
    setCasos(null);
    const lista = await listarRevisiones(v);
    setCasos(lista ?? []);
    if (lista === null) setAviso("No pudimos leer la cola. Revisa tu conexión.");
    if (v === "pendiente" && lista) setPendientes(lista.length);
  }, []);

  useEffect(() => {
    if (acceso === "si") void cargar(vista);
  }, [acceso, vista, cargar]);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 3500);
    return () => clearTimeout(t);
  }, [aviso]);

  async function decidir(caso: CasoRevision, estado: DecisionRevision) {
    const r = await decidirRevision(caso.clave, estado);
    const textos = {
      ok: estado === "confirmado" ? "Confirmado: el sitio sale en rojo por 90 días." : "Descartado: esos reportes dejan de contar.",
      "no-autorizado": "Tu cuenta no es del equipo de revisión.",
      invalido: "Decisión no válida.",
      "no-existe": "Ese caso ya no está en la cola.",
      error: "No pudimos guardar la decisión. Inténtalo de nuevo.",
    };
    setAviso(textos[r]);
    await cargar(vista);
    if (vista !== "pendiente") void listarRevisiones("pendiente").then((l) => l && setPendientes(l.length));
  }

  return (
    <div className="fade-in pb-6">
      {aviso && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-navy-700 text-white text-sm px-4 py-2.5 rounded-xl shadow-card max-w-[90%] text-center">
          {aviso}
        </div>
      )}

      <div className="px-5 pt-6 pb-4 bg-white border-b border-navy-50">
        <Link href="/perfil" className="inline-flex items-center gap-2 text-navy-500 hover:text-navy-700 text-sm mb-3">
          <ArrowLeft className="w-4 h-4" /> Volver
        </Link>
        <h1 className="text-2xl font-bold text-navy-700">Revisión de reportes</h1>
        <p className="text-sm text-navy-500 mt-1">
          Sitios que 3 o más personas distintas reportaron como estafa.
        </p>
      </div>

      {acceso === "cargando" && (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 text-navy-400 animate-spin" />
        </div>
      )}

      {acceso === "no" && (
        <div className="px-5 py-8">
          <div className="bg-white rounded-2xl shadow-card p-6 text-center">
            <Lock className="w-8 h-8 text-navy-300 mx-auto mb-3" />
            <p className="text-sm font-semibold text-navy-700">Esta sección es solo para el equipo de Fishin&apos;t.</p>
            <p className="text-xs text-navy-500 mt-2">
              Los reportes de la comunidad llegan aquí para que una persona los revise.
            </p>
          </div>
        </div>
      )}

      {acceso === "si" && (
        <div className="px-5 py-5 space-y-4">
          <ComoRevisar />

          <div className="flex gap-2" role="tablist">
            {(["pendiente", "decididos"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={vista === v}
                onClick={() => setVista(v)}
                className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  vista === v ? "bg-navy-700 text-white" : "bg-white text-navy-600 shadow-card"
                }`}
              >
                {v === "pendiente" ? `Pendientes${pendientes !== null ? ` (${pendientes})` : ""}` : "Decididos"}
              </button>
            ))}
          </div>

          {casos === null && (
            <div className="flex justify-center py-10">
              <Loader2 className="w-6 h-6 text-navy-400 animate-spin" />
            </div>
          )}

          {casos?.length === 0 && (
            <div className="bg-white rounded-2xl shadow-card p-6 text-center text-sm text-navy-500">
              {vista === "pendiente" ? "No hay casos pendientes." : "Todavía no hay casos decididos."}
            </div>
          )}

          {casos?.map((caso) => (
            <TarjetaCaso key={caso.clave} caso={caso} onDecidir={decidir} />
          ))}
        </div>
      )}
    </div>
  );
}

function ComoRevisar() {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="bg-navy-50 rounded-2xl p-4 text-xs text-navy-700">
      <button
        onClick={() => setAbierto(!abierto)}
        className="flex items-center gap-2 font-semibold w-full text-left"
        aria-expanded={abierto}
      >
        <Info className="w-4 h-4 flex-shrink-0" /> Cómo revisar un caso
      </button>
      {abierto && (
        <ul className="mt-3 space-y-2 pl-6 list-disc">
          <li>
            <strong>No abras el enlace en tu navegador.</strong> Usa urlscan.io o VirusTotal: ellos visitan el sitio por ti
            y muestran capturas y detecciones.
          </li>
          <li>
            <strong>Confirmar</strong>: el sitio sale en rojo para todos durante 90 días, aunque el analizador no vea
            señales. También marca un sitio legítimo que fue hackeado: confírmalo solo si hoy es peligroso.
          </li>
          <li>
            <strong>Descartar</strong>: las personas que lo reportaron dejan de contar en este sitio, para siempre. Si
            3 personas distintas lo vuelven a reportar, regresa a la cola.
          </li>
          <li>
            <strong>Si no decides, no pasa nada</strong>: mientras el caso está pendiente, el resultado lo decide el
            analizador.
          </li>
          <li>No vemos quién reportó: solo cuántas personas distintas lo hicieron.</li>
        </ul>
      )}
    </div>
  );
}

function TarjetaCaso({
  caso,
  onDecidir,
}: {
  caso: CasoRevision;
  onDecidir: (c: CasoRevision, e: DecisionRevision) => Promise<void>;
}) {
  const [preguntando, setPreguntando] = useState<DecisionRevision | null>(null);
  const [enviando, setEnviando] = useState(false);
  const oficial = buildAnatomy(caso.tipo === "sitio" ? `https://${caso.clave}` : caso.clave).isOfficialDomain;
  const opciones: DecisionRevision[] =
    caso.estado === "pendiente" ? ["confirmado", "descartado"] : caso.estado === "confirmado" ? ["descartado"] : ["confirmado"];

  async function confirmar() {
    if (!preguntando) return;
    setEnviando(true);
    await onDecidir(caso, preguntando);
    setEnviando(false);
    setPreguntando(null);
  }

  return (
    <div className="bg-white rounded-2xl shadow-card p-4">
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide bg-navy-50 text-navy-600 px-2 py-0.5 rounded-full">
          {caso.tipo === "sitio" ? "Sitio" : "Enlace de acortador"}
        </span>
        {caso.estado !== "pendiente" && (
          <span
            className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full ${
              caso.estado === "confirmado" ? "bg-brand-50 text-brand-700" : "bg-safe-50 text-safe-900"
            }`}
          >
            {caso.estado === "confirmado" ? "Confirmado" : "Descartado"}
          </span>
        )}
        {caso.confirmacion_vencida && (
          <span className="text-[10px] font-semibold uppercase tracking-wide bg-warn-50 text-warn-900 px-2 py-0.5 rounded-full">
            Vencida (más de 90 días)
          </span>
        )}
        {oficial && (
          <span className="text-[10px] font-semibold uppercase tracking-wide bg-safe-50 text-safe-900 px-2 py-0.5 rounded-full">
            Sitio oficial
          </span>
        )}
      </div>

      <p className="font-mono text-sm text-navy-700 break-all">{desactivarEnlace(caso.clave)}</p>

      <p className="flex items-start gap-1.5 text-xs text-navy-600 mt-2">
        <Users className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
        <span>
          {/* Tras descartar, los votos de esas personas ya no cuentan. */}
          {caso.votos_estafa === 0
            ? "Sin reportes vigentes"
            : `${caso.votos_estafa} ${caso.votos_estafa === 1 ? "persona lo reportó" : "personas distintas lo reportaron"} como estafa`}
          {caso.votos_legitimo > 0 && ` · ${caso.votos_legitimo} ${caso.votos_legitimo === 1 ? "cree" : "creen"} que es legítimo`}
          {caso.tipo === "sitio" && ` · ${caso.enlaces} ${caso.enlaces === 1 ? "enlace" : "enlaces distintos"}`}
        </span>
      </p>
      <p className="text-[11px] text-navy-400 mt-1">
        {caso.estado === "pendiente"
          ? `En la cola desde ${fecha(caso.creado)} · último reporte ${fecha(caso.ultimo_voto)}`
          : `Decidido el ${fecha(caso.decidido)}`}
      </p>

      {oficial && (
        <p className="text-[11px] text-navy-500 mt-2">
          Es un dominio oficial verificado: el resultado no cambia aunque lo confirmes. Puede ser una campaña que
          menciona el sitio real.
        </p>
      )}

      {caso.tipo === "sitio" && caso.ejemplos.length > 0 && (
        <div className="mt-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-navy-400 mb-1">
            Enlaces reportados (sin parámetros)
          </p>
          <ul className="space-y-0.5">
            {caso.ejemplos.map((e) => (
              <li key={e} className="font-mono text-[11px] text-navy-600 break-all">
                {desactivarEnlace(e)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mt-3">
        {herramientasDeRevision(caso).map((h) => (
          <a
            key={h.nombre}
            href={h.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-navy-700 bg-navy-50 hover:bg-navy-100 px-3 py-1.5 rounded-full"
          >
            Ver en {h.nombre} <ExternalLink className="w-3 h-3" />
          </a>
        ))}
      </div>

      {preguntando ? (
        <div className="mt-4 bg-surface-alt rounded-xl p-3">
          <p className="text-xs text-navy-700 font-medium">
            {preguntando === "confirmado"
              ? "¿Confirmar que es una estafa? Saldrá en rojo para todos durante 90 días."
              : "¿Descartar los reportes? Esas personas dejarán de contar en este sitio."}
          </p>
          <div className="flex gap-2 mt-3">
            <button
              onClick={() => setPreguntando(null)}
              disabled={enviando}
              className="flex-1 py-2 rounded-xl text-sm font-semibold bg-white text-navy-700 shadow-card disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              onClick={confirmar}
              disabled={enviando}
              className={`flex-1 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-50 ${
                preguntando === "confirmado" ? "bg-brand-500 hover:bg-brand-700" : "bg-navy-700 hover:bg-navy-800"
              }`}
            >
              {enviando ? "Guardando…" : preguntando === "confirmado" ? "Sí, confirmar" : "Sí, descartar"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2 mt-4">
          {opciones.map((o) => (
            <button
              key={o}
              onClick={() => setPreguntando(o)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                o === "confirmado"
                  ? "bg-brand-500 hover:bg-brand-700 text-white"
                  : "bg-white text-navy-700 border border-navy-100 hover:bg-navy-50"
              }`}
            >
              {o === "confirmado" ? <ShieldAlert className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
              {caso.estado === "pendiente"
                ? o === "confirmado" ? "Confirmar estafa" : "Descartar"
                : o === "confirmado" ? "Cambiar a confirmado" : "Cambiar a descartado"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
