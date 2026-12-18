// =============================================================================
// Fishin't — Revisión humana de los reportes (cliente)
// =============================================================================
// Helpers sobre las RPC de supabase/threat_signatures.sql. Con 3 buzones
// distintos sobre el mismo sitio, el caso entra a la cola del equipo:
//   - «confirmado»: el sitio sale en rojo aunque el analizador no vea señales
//     (90 días; los oficiales nunca cambian);
//   - «descartado»: los buzones que lo habían reportado dejan de contar en ese
//     sitio, para siempre;
//   - mientras está pendiente, decide el analizador, igual que sin equipo.
// El equipo ve el sitio, los conteos y los enlaces sin parámetros, nunca quién
// reportó. En modo demo (getSupabase() === null) no hay cola.
// =============================================================================

import { getSupabase } from "./supabase";

export type DecisionRevision = "confirmado" | "descartado";

export interface CasoRevision {
  /** Dominio del sitio, o el enlace completo si es de acortador. */
  clave: string;
  tipo: "sitio" | "enlace";
  estado: "pendiente" | DecisionRevision;
  votos_estafa: number;
  votos_legitimo: number;
  /** Enlaces distintos reportados en el caso. */
  enlaces: number;
  /** Hasta 5 enlaces reportados, SIN parámetros (pueden traer tokens o correos). */
  ejemplos: string[];
  ultimo_voto: string | null;
  creado: string;
  decidido: string | null;
  /** Confirmado hace más de 90 días: ya no cambia el resultado. */
  confirmacion_vencida: boolean;
}

/** ¿La cuenta actual es del equipo de revisión? false sin sesión o en modo demo. */
export async function esEquipoRevision(): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.rpc("es_equipo_revision");
    return !error && data === true;
  } catch {
    return false;
  }
}

/** Casos pendientes o ya decididos. null si no se pudo leer (sin acceso o sin red). */
export async function listarRevisiones(
  cual: "pendiente" | "decididos"
): Promise<CasoRevision[] | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc("get_revisiones", { p_estado: cual });
    if (error) return null;
    return (data as CasoRevision[] | null) ?? [];
  } catch {
    return null;
  }
}

/** La RPC devuelve un estado en vez de lanzar error. */
export async function decidirRevision(
  clave: string,
  estado: DecisionRevision
): Promise<"ok" | "no-autorizado" | "invalido" | "no-existe" | "error"> {
  const supabase = getSupabase();
  if (!supabase) return "error";
  try {
    const { data, error } = await supabase.rpc("decidir_revision", {
      p_clave: clave,
      p_estado: estado,
    });
    if (error) return "error";
    return data === "ok" || data === "no-autorizado" || data === "invalido" || data === "no-existe"
      ? data
      : "error";
  } catch {
    return "error";
  }
}

/**
 * Enlaces para revisar el caso SIN abrir el sitio: urlscan.io y VirusTotal lo
 * visitan por nosotros. Abrir una estafa en el propio navegador expone a quien
 * revisa (descargas, scripts, registro de su IP).
 */
export function herramientasDeRevision(caso: Pick<CasoRevision, "clave" | "tipo">) {
  if (caso.tipo === "sitio") {
    return [
      { nombre: "urlscan.io", href: `https://urlscan.io/domain/${encodeURIComponent(caso.clave)}` },
      { nombre: "VirusTotal", href: `https://www.virustotal.com/gui/domain/${encodeURIComponent(caso.clave)}` },
    ];
  }
  return [
    { nombre: "urlscan.io", href: `https://urlscan.io/search/#${encodeURIComponent(`page.url:"${caso.clave}"`)}` },
    { nombre: "VirusTotal", href: `https://www.virustotal.com/gui/search/${encodeURIComponent(caso.clave)}` },
  ];
}

/** Muestra un enlace reportado sin que se pueda abrir por error. */
export function desactivarEnlace(url: string): string {
  return url.replace(/^http/i, "hxxp").replace(/\./g, "[.]");
}
