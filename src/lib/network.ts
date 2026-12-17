// =============================================================================
// Fishin't — Red Empresa / Familia Protegida (cliente)
// =============================================================================
// Helpers sobre las RPCs SECURITY DEFINER de supabase/protected_networks.sql.
// Requiere cuenta real (Supabase). En modo demo (getSupabase() === null) las
// funciones devuelven null/estado no disponible: la UI muestra un aviso.
// =============================================================================

import { getSupabase } from "./supabase";
import { getStoredUser } from "./session";
import type { RiskLevel } from "./analysis";

export interface MyNetwork {
  id: string;
  name: string;
  invite_code: string | null; // solo visible para el admin
  /** Vencimiento del código (7 días desde que se generó). Solo para el admin. */
  invite_expires_at: string | null;
  role: "admin" | "protegido";
  admin_id: string;
  member_count: number;
}

export interface NetworkMember {
  user_id: string;
  role: "admin" | "protegido";
  display_name: string | null;
  /**
   * Teléfono de `profiles.phone`, el que la persona edita en /perfil. Solo lo
   * recibe el admin de la red. null si no lo ha registrado.
   */
  phone: string | null;
  created_at: string;
}

export interface MemberAlert {
  id: string;
  network_id: string;
  member_id: string | null;
  member_name: string | null;
  /**
   * Solo el dominio del enlace, nunca la dirección completa: la ruta y los
   * parámetros pueden traer tokens o correos, y la alerta queda asociada a la
   * persona. Para intervenir basta con saber qué sitio fue.
   */
  domain: string;
  risk_level: RiskLevel;
  resolved: boolean;
  created_at: string;
}

// ¿La función está disponible? (requiere Supabase real, no modo demo)
export function networkAvailable(): boolean {
  return getSupabase() !== null;
}

export async function getMyNetwork(): Promise<MyNetwork | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("get_my_network");
  const rows = (data as MyNetwork[] | null) ?? [];
  if (error || rows.length === 0) return null;
  return rows[0];
}

export async function createNetwork(name: string): Promise<MyNetwork | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { error } = await supabase.rpc("create_protected_network", { p_name: name });
  if (error) return null;
  return getMyNetwork(); // re-lee para traer rol, código y conteo
}

// La RPC devuelve un estado en vez de un error, para que el intento fallido
// quede registrado y cuente para el límite (5 cada 15 minutos).
const MENSAJE_UNIRSE: Record<string, string> = {
  invalido: "Código inválido. Revisa que esté bien escrito.",
  vencido: "Ese código venció. Pide uno nuevo a quien administra la red.",
  bloqueado: "Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.",
};

/**
 * Unirse a una red. No se pide un nombre: el que se muestra es el del perfil.
 * Se manda vacío a propósito para que la RPC caiga en profiles.name, que es la
 * única fuente del nombre en el producto.
 */
export async function joinNetwork(
  code: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "Necesitas una cuenta real para unirte." };
  const { data, error } = await supabase.rpc("join_protected_network", {
    p_code: code.trim().toUpperCase(),
    p_name: "",
  });
  if (error) return { ok: false, error: error.message || "No se pudo unir." };
  if (data !== "ok") {
    return { ok: false, error: MENSAJE_UNIRSE[String(data)] ?? "No se pudo unir." };
  }
  return { ok: true };
}

/** El admin genera un código nuevo; el anterior deja de servir. */
export async function regenerateInviteCode(
  networkId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "No disponible en modo demo." };
  const { error } = await supabase.rpc("regenerate_invite_code", { p_network_id: networkId });
  if (error) return { ok: false, error: error.message || "No se pudo generar un código nuevo." };
  return { ok: true };
}

export async function getMembers(networkId: string): Promise<NetworkMember[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_network_members", { p_network_id: networkId });
  if (error) return [];
  return (data as NetworkMember[] | null) ?? [];
}

export async function getAlerts(networkId: string): Promise<MemberAlert[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_network_alerts", { p_network_id: networkId });
  if (error) return [];
  return (data as MemberAlert[] | null) ?? [];
}

// Registra una alerta cuando un protegido analiza un enlace de riesgo.
// Recibe SOLO el dominio (anatomy.host): la dirección completa no sale del
// dispositivo hacia la Red. La RPC lo recorta igual, por defensa en capas.
// Best-effort: si falla o no hay red, no interrumpe el análisis.
export async function recordAlert(dominio: string, risk: RiskLevel): Promise<void> {
  const supabase = getSupabase();
  if (!supabase || !dominio) return;
  try {
    const name = getStoredUser()?.name ?? null;
    await supabase.rpc("record_member_alert", { p_url: dominio, p_risk: risk, p_name: name });
  } catch {
    /* silencioso */
  }
}

export async function resolveAlert(alertId: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  await supabase.rpc("resolve_member_alert", { p_alert_id: alertId });
}

// Las alertas del propio usuario. Si el admin ve lo que te pasó, tú también.
export async function getMyAlerts(): Promise<MemberAlert[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_my_alerts");
  if (error) return [];
  return (data as MemberAlert[] | null) ?? [];
}

// -----------------------------------------------------------------------------
// Salir / eliminar
// -----------------------------------------------------------------------------

export async function leaveNetwork(
  networkId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "No disponible en modo demo." };
  const { error } = await supabase.rpc("leave_protected_network", {
    p_network_id: networkId,
  });
  if (error) return { ok: false, error: error.message || "No se pudo salir de la red." };
  return { ok: true };
}

export async function removeMember(
  networkId: string,
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "No disponible en modo demo." };
  const { error } = await supabase.rpc("remove_network_member", {
    p_network_id: networkId,
    p_user_id: userId,
  });
  if (error) return { ok: false, error: error.message || "No se pudo eliminar al miembro." };
  return { ok: true };
}

export async function deleteNetwork(
  networkId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "No disponible en modo demo." };
  const { error } = await supabase.rpc("delete_protected_network", {
    p_network_id: networkId,
  });
  if (error) return { ok: false, error: error.message || "No se pudo eliminar la red." };
  return { ok: true };
}
