// Límite de solicitudes por dirección de origen.
//
// Vive en memoria de cada instancia: frena una ráfaga desde un mismo origen,
// pero no es un límite global (en Vercel puede haber varias instancias). Para
// eso haría falta un almacén compartido.
const VENTANA_MS = 60_000;
const MAXIMO = 30;
const registros = new Map<string, number[]>();

/** Devuelve los segundos que faltan para reintentar, o 0 si puede pasar. */
export function excedeLimite(origen: string, ahora = Date.now()): number {
  const recientes = (registros.get(origen) ?? []).filter((t) => ahora - t < VENTANA_MS);
  if (recientes.length >= MAXIMO) {
    registros.set(origen, recientes);
    return Math.ceil((VENTANA_MS - (ahora - recientes[0])) / 1000);
  }
  recientes.push(ahora);
  registros.set(origen, recientes);
  if (registros.size > 5000) registros.clear();
  return 0;
}
