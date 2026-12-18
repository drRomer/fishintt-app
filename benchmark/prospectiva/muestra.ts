// Arma la muestra de la evaluación prospectiva (ver PROTOCOLO.md).
//
// Uso:
//   node --experimental-strip-types benchmark/prospectiva/muestra.ts <feed.txt> <top-1m.csv>
//
// Los archivos crudos NO se guardan en el repo: son datos externos (el feed
// trae direcciones de estafas activas). Se escribe solo benchmark/prospectiva/
// muestra.jsonl, con las direcciones de estafa desactivadas («hxxps», «[.]»)
// para que nadie las abra por error.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildAnatomy } from "../../src/lib/analysis.ts";

const SEMILLA = 20261218;
const N_FRAUDES = 200;
const N_LEGITIMOS = 300;
const SALIDA = new URL("./muestra.jsonl", import.meta.url);

const [rutaFeed, rutaTranco] = process.argv.slice(2);
if (!rutaFeed || !rutaTranco) {
  console.error("Uso: muestra.ts <feed.txt> <top-1m.csv>");
  process.exit(1);
}
if (existsSync(SALIDA)) {
  console.error("Ya existe muestra.jsonl: la muestra se arma una sola vez. Bórrala a mano si de verdad hay que rehacerla.");
  process.exit(1);
}

// Generador pseudoaleatorio con semilla (mulberry32): la muestra es reproducible.
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const azar = mulberry32(SEMILLA);
function barajar<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const desactivar = (u: string) => u.replace(/^http/i, "hxxp").replace(/\./g, "[.]");

// Estafas: una dirección por dominio, en orden aleatorio.
const lineas = readFileSync(rutaFeed, "utf8")
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter((s) => /^https?:\/\/\S+$/i.test(s));
const porHost = new Map<string, string>();
for (const u of barajar(lineas)) {
  const h = buildAnatomy(u).host;
  if (h && !porHost.has(h)) porHost.set(h, u);
}
const fraudes = [...porHost.values()].slice(0, N_FRAUDES);

// Legítimos: dominios .cl de Tranco (formato «rango,dominio»).
const dominiosCl = readFileSync(rutaTranco, "utf8")
  .split(/\r?\n/)
  .map((l) => l.trim().split(","))
  .filter(([r, d]) => /^\d+$/.test(r ?? "") && /^[a-z0-9.-]+\.cl$/i.test(d ?? ""))
  .map(([r, d]) => ({ rango: Number(r), dominio: d.toLowerCase() }));
const legitimos = barajar(dominiosCl).slice(0, N_LEGITIMOS);

const filas: object[] = [];
let n = 0;
for (const u of fraudes) {
  const a = buildAnatomy(u);
  filas.push({
    n: ++n,
    url: desactivar(u),
    fraude: true,
    fuente: "openphish",
    chile: a.host.endsWith(".cl") || a.brandImpersonated !== null,
  });
}
for (const l of legitimos) {
  filas.push({ n: ++n, url: `https://${l.dominio}`, fraude: false, fuente: "tranco", rango: l.rango });
}
writeFileSync(SALIDA, filas.map((f) => JSON.stringify(f)).join("\n") + "\n", "utf8");

console.log(`Feed: ${lineas.length} direcciones, ${porHost.size} dominios distintos → ${fraudes.length} estafas en la muestra`);
console.log(`Tranco: ${dominiosCl.length} dominios .cl → ${legitimos.length} legítimos en la muestra`);
console.log(`Estafas chilenas (.cl o marca chilena): ${filas.filter((f: any) => f.chile).length}`);
console.log(`Escrito ${fileURLToPath(SALIDA)}`);
