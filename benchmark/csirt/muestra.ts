// Arma la muestra chilena a partir de las alertas del CSIRT (ver PROTOCOLO.md).
//
// Uso:
//   node --experimental-strip-types benchmark/csirt/muestra.ts <alertas.jsonl> [<alertas-2.jsonl> ...]
//
// Los archivos crudos quedan fuera del repositorio. Se escribe solo
// benchmark/csirt/muestra.jsonl, con las direcciones desactivadas («hxxps», «[.]»).
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildAnatomy } from "../../src/lib/analysis.ts";

const SEMILLA = 20261218;
const TOPE = 150;
const SALIDA = new URL("./muestra.jsonl", import.meta.url);
const raiz = new URL("../../", import.meta.url);

const entradas = process.argv.slice(2);
if (entradas.length === 0) {
  console.error("Uso: muestra.ts <alertas.jsonl> [...]");
  process.exit(1);
}
if (existsSync(SALIDA)) {
  console.error("Ya existe muestra.jsonl: la muestra se arma una sola vez. Bórrala a mano si de verdad hay que rehacerla.");
  process.exit(1);
}

// Mismo generador con semilla que la evaluación prospectiva (mulberry32).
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

// Texto del repositorio con el que se afinaron las reglas: un host que aparece
// aquí no es una prueba independiente.
const textoRepo = [
  ...readdirSync(new URL("benchmark/", raiz)).filter((f) => f.endsWith(".ts")).map((f) => `benchmark/${f}`),
  ...readdirSync(new URL("src/lib/data/", raiz)).filter((f) => f.endsWith(".ts")).map((f) => `src/lib/data/${f}`),
]
  .map((f) => readFileSync(new URL(f, raiz), "utf8"))
  .join("\n")
  .toLowerCase();

type Indicador = { tipo: string; valor: string; comentario: string };
type Alerta = { codigo: string; fecha: string | null; titulo: string; indicadores: Indicador[] };

const alertas: Alerta[] = entradas.flatMap((p) =>
  readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
);
const codigos = new Set(alertas.map((a) => a.codigo));

type Candidato = { url: string; host: string; alerta: string; fecha: string | null; institucion: string; comentario: string };
const candidatos: Candidato[] = [];
let indicadoresUrl = 0;
for (const a of alertas) {
  for (const ind of a.indicadores) {
    if (ind.tipo.trim().toUpperCase() !== "URL") continue;
    indicadoresUrl++;
    let url = ind.valor.trim().replace(/^hxxp/i, "http").replace(/\[\.\]/g, ".");
    if (!/^https?:\/\//i.test(url)) url = "http://" + url;
    const host = buildAnatomy(url).host;
    if (!host) continue;
    candidatos.push({
      url,
      host,
      alerta: a.codigo,
      fecha: a.fecha,
      institucion: a.titulo.replace(/\s*-\s*Campaña Fraudulenta$/i, ""),
      comentario: ind.comentario,
    });
  }
}

const porHost = new Map<string, Candidato>();
for (const c of barajar(candidatos)) if (!porHost.has(c.host)) porHost.set(c.host, c);
const unicos = [...porHost.values()];
const excluidos = unicos.filter((c) => textoRepo.includes(c.host.toLowerCase()));
const elegibles = unicos.filter((c) => !textoRepo.includes(c.host.toLowerCase()));
const elegidos = elegibles.slice(0, TOPE);

const filas = elegidos.map((c, i) => ({
  n: i + 1,
  url: desactivar(c.url),
  fraude: true,
  fuente: "csirt",
  alerta: c.alerta,
  fecha: c.fecha,
  institucion: c.institucion,
  comentario: c.comentario,
}));
writeFileSync(SALIDA, filas.map((f) => JSON.stringify(f)).join("\n") + "\n", "utf8");

console.log(`Alertas: ${codigos.size} · indicadores URL: ${indicadoresUrl} · hosts distintos: ${unicos.length}`);
console.log(`Excluidos por aparecer en el repositorio: ${excluidos.length}${excluidos.length ? " (" + excluidos.map((c) => desactivar(c.host)).join(", ") + ")" : ""}`);
console.log(`Elegibles: ${elegibles.length} → en la muestra: ${elegidos.length}`);
console.log(`Escrito ${fileURLToPath(SALIDA)}`);
