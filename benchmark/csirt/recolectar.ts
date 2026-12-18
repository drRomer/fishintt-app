// Recolecta las alertas «Campaña Fraudulenta» (ACF26-) del CSIRT Nacional dentro
// de la ventana del protocolo (ver PROTOCOLO.md) y escribe los datos CRUDOS en un
// archivo fuera del repositorio: traen direcciones de estafas, algunas activas.
//
// Uso:
//   node --experimental-strip-types benchmark/csirt/recolectar.ts <salida.jsonl> [codigo-inicial]
//
// Recorre los códigos correlativos hacia atrás desde el inicial (y hacia adelante,
// por si se publicó alguna después). Una solicitud cada 1,5 s: es un sitio público
// del Estado y robots.txt permite /alertas/.
import { appendFileSync, existsSync } from "node:fs";

const [salida, inicial = "01241"] = process.argv.slice(2);
if (!salida) {
  console.error("Uso: recolectar.ts <salida.jsonl> [codigo-inicial]");
  process.exit(1);
}
if (existsSync(salida)) {
  console.error("La salida ya existe: no se sobrescribe.");
  process.exit(1);
}

const DESDE = new Date("2026-06-17T00:00:00-04:00");
const HASTA = new Date("2026-12-18T00:00:00-03:00");
const PAUSA_MS = 1500;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const limpiar = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

type Alerta = {
  codigo: string;
  fecha: string | null;
  titulo: string;
  indicadores: { tipo: string; valor: string; comentario: string }[];
};

async function leer(codigo: string): Promise<Alerta | "no-existe" | "redirige"> {
  const r = await fetch(`https://csirt.gob.cl/alertas/acf26-${codigo}/`, {
    redirect: "manual",
    headers: { "User-Agent": "Mozilla/5.0 (evaluacion academica)" },
    signal: AbortSignal.timeout(30_000),
  });
  if (r.status === 404) return "no-existe";
  if (r.status >= 300 && r.status < 400) return "redirige";
  if (!r.ok) throw new Error(`HTTP ${r.status} en ACF26-${codigo}`);
  const html = (await r.text()).replace(/<span class='zerowidth-separator'> <\/span>/g, "");

  const titulo = limpiar(html.match(/<title>([^<]+)<\/title>/)?.[1] ?? "").replace(/\s*-\s*CSIRT Nacional$/, "");
  const f = html.match(new RegExp(`(\\d{1,2}) de (${MESES.join("|")}) de (\\d{4}) a las (\\d{2}):(\\d{2})`));
  const fecha = f
    ? `${f[3]}-${String(MESES.indexOf(f[2]) + 1).padStart(2, "0")}-${f[1].padStart(2, "0")}T${f[4]}:${f[5]}`
    : null;

  const indicadores: Alerta["indicadores"] = [];
  const i = html.indexOf("Indicadores de Compromiso");
  if (i > -1) {
    const tabla = html.slice(i, html.indexOf("</table>", i));
    for (const fila of tabla.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const celdas = [...fila[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => limpiar(c[1]));
      if (celdas.length >= 2) indicadores.push({ tipo: celdas[0], valor: celdas[1], comentario: celdas[2] ?? "" });
    }
  }
  return { codigo: `ACF26-${codigo}`, fecha, titulo, indicadores };
}

const enVentana = (fecha: string | null) => {
  if (!fecha) return true; // sin fecha legible: se guarda y se decide a mano
  const d = new Date(fecha + ":00-03:00");
  return d >= DESDE && d < HASTA;
};

let guardadas = 0;
async function recorrer(desde: number, paso: 1 | -1) {
  let fallosSeguidos = 0;
  for (let n = desde; n > 0 && fallosSeguidos < 3; n += paso) {
    const codigo = String(n).padStart(5, "0");
    const a = await leer(codigo);
    await dormir(PAUSA_MS);
    if (a === "no-existe") {
      fallosSeguidos++;
      console.log(`ACF26-${codigo} no existe`);
      continue;
    }
    if (a === "redirige") {
      console.log(`ACF26-${codigo} redirige a otra alerta: se cuenta una vez`);
      continue;
    }
    if (!enVentana(a.fecha)) {
      fallosSeguidos++;
      console.log(`ACF26-${codigo} ${a.fecha} fuera de la ventana`);
      continue;
    }
    fallosSeguidos = 0;
    appendFileSync(salida, JSON.stringify(a) + "\n", "utf8");
    guardadas++;
    const urls = a.indicadores.filter((x) => x.tipo.toUpperCase() === "URL").length;
    console.log(`ACF26-${codigo} ${a.fecha} ${urls} URL · ${a.titulo}`);
  }
}

// Con «--solo-atras» se retoma una recolección interrumpida sin volver a mirar
// hacia adelante (lo de adelante ya está en el otro archivo).
const base = Number(inicial);
if (!process.argv.includes("--solo-atras")) await recorrer(base + 1, 1); // por si hay alertas más nuevas
await recorrer(base, -1);
console.log(`Listo: ${guardadas} alertas en la ventana.`);
