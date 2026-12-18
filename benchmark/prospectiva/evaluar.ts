// Corre la evaluación prospectiva sobre muestra.jsonl (ver PROTOCOLO.md).
//
// Necesita dos servidores LOCALES de prueba con el mismo código, ambos sin
// Supabase ni Gemini:
//   - «sin listas»: sin GOOGLE_SAFE_BROWSING_KEY ni VIRUSTOTAL_API_KEY (capa 2);
//   - «con listas»: con esas dos claves, como en producción (capa 3).
//
// Uso:
//   node --experimental-strip-types benchmark/prospectiva/evaluar.ts \
//     --sin-listas http://localhost:3002 --con-listas http://localhost:3003 \
//     [--solo fraudes|legitimos] [--maximo N] [--pausa 16]
//
// --solo permite repartir la evaluación según la cuota diaria de VirusTotal
// (500 consultas; se renueva a las 00:00 UTC, 21:00 en Chile en verano).
// --pausa es el tiempo MÍNIMO entre el inicio de un análisis y el siguiente:
// el plan gratuito de VirusTotal admite 4 consultas por minuto.
//
// Se puede interrumpir y retomar: salta los casos ya escritos en resultados.jsonl.
import { createHash } from "node:crypto";
import { readFileSync, appendFileSync, existsSync, writeFileSync, readdirSync } from "node:fs";
import { analyzeLocally } from "../../src/lib/analysis.ts";

const arg = (nombre: string, porOmision: string) => {
  const i = process.argv.indexOf(nombre);
  return i > -1 ? process.argv[i + 1] : porOmision;
};
const SIN_LISTAS = arg("--sin-listas", "http://localhost:3002");
const CON_LISTAS = arg("--con-listas", "http://localhost:3003");
const PAUSA_MS = Number(arg("--pausa", "16")) * 1000;
const SOLO = arg("--solo", "todos");
// Tope de casos en esta corrida, para no agotar la cuota del día.
const MAXIMO = Number(arg("--maximo", "100000"));

const dir = new URL("./", import.meta.url);
const raiz = new URL("../../", import.meta.url);
const MUESTRA = new URL("muestra.jsonl", dir);
const RESULTADOS = new URL("resultados.jsonl", dir);
const HUELLA = new URL("huella.txt", dir);

// 1. Motor congelado: huella de los archivos que deciden el veredicto.
const archivos = [
  "src/lib/analysis.ts",
  "src/app/api/analyze/route.ts",
  ...readdirSync(new URL("src/lib/server/", raiz)).map((f) => `src/lib/server/${f}`),
].sort();
const hash = createHash("sha256");
for (const f of archivos) hash.update(f).update(readFileSync(new URL(f, raiz)));
const huella = hash.digest("hex");
if (existsSync(HUELLA)) {
  const anterior = readFileSync(HUELLA, "utf8").split("\n")[0].trim();
  if (anterior !== huella) {
    console.error(`El motor cambió desde que empezó la evaluación (${anterior.slice(0, 12)} → ${huella.slice(0, 12)}). Se detiene.`);
    process.exit(1);
  }
} else {
  writeFileSync(HUELLA, `${huella}\n${new Date().toISOString()}\n${archivos.join("\n")}\n`, "utf8");
}
console.log(`Huella del motor: ${huella.slice(0, 12)}…`);

// 2. Muestra y casos ya hechos.
const muestra = readFileSync(MUESTRA, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const hechos = new Set(
  existsSync(RESULTADOS)
    ? readFileSync(RESULTADOS, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).n)
    : []
);
const reactivar = (u: string) => u.replace(/^hxxp/i, "http").replace(/\[\.\]/g, ".");

async function analizar(base: string, url: string) {
  const res = await fetch(`${base}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${base}`);
  return res.json();
}

const pendientes = muestra
  .filter((m) => !hechos.has(m.n) && (SOLO === "todos" || (SOLO === "fraudes") === m.fraude))
  .slice(0, MAXIMO);
console.log(`${muestra.length} casos, ${hechos.size} hechos, ${pendientes.length} pendientes`);

for (const m of pendientes) {
  const inicio = Date.now();
  const url = reactivar(m.url);
  const fila: Record<string, unknown> = { n: m.n, fraude: m.fraude, hora: new Date().toISOString() };
  try {
    const [sin, con] = await Promise.all([analizar(SIN_LISTAS, url), analizar(CON_LISTAS, url)]);
    const razones: string[] = con.reasons ?? [];
    const texto = razones.join(" | ");
    fila.local = analyzeLocally(url).riskLevel;
    fila.sinListas = sin.riskLevel;
    fila.conListas = con.riskLevel;
    fila.vtMaliciosos = Number(texto.match(/VirusTotal: (\d+) motor(?:es)?[^|]*malicioso/)?.[1] ?? 0);
    fila.vtSospechosos = Number(texto.match(/VirusTotal: (\d+) motor(?:es)?[^|]*sospechoso/)?.[1] ?? 0);
    fila.safeBrowsing = /Google Safe Browsing/.test(texto);
    fila.resuelve = con.anatomy?.domainResolves ?? null;
    fila.edadDias = con.anatomy?.domainAgeDays ?? null;
    fila.razones = razones;
  } catch (e) {
    fila.error = (e as Error).message;
  }
  appendFileSync(RESULTADOS, JSON.stringify(fila) + "\n", "utf8");
  console.log(`${m.n}/${muestra.length} ${m.fraude ? "F" : "L"} ${fila.error ? `ERROR ${fila.error}` : `${fila.local} / ${fila.sinListas} / ${fila.conListas}`}`);
  await new Promise((r) => setTimeout(r, Math.max(0, PAUSA_MS - (Date.now() - inicio))));
}
console.log("Listo. Métricas: python -I benchmark/prospectiva/metricas.py");
