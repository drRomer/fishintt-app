// Evalúa la muestra chilena del CSIRT (ver PROTOCOLO.md) en dos fases separadas:
//
//   --fase sin  → capas 1 y 2: reglas locales + servidor SIN listas. No gasta
//                 cuota de VirusTotal; se puede correr en cualquier momento.
//   --fase con  → capa 3: servidor CON Safe Browsing y VirusTotal (1 consulta
//                 de VirusTotal por enlace; respetar la cuota diaria de 500).
//
// Las fases no se corren a la vez: en la prospectiva, consultar los dos servidores
// en paralelo hizo que el WHOIS de NIC Chile respondiera distinto a cada uno.
//
// --motor es la carpeta cuyo código corre el servidor (por omisión, este repo).
// Se guarda la huella de ese motor y la evaluación se detiene si cambia.
//
// Uso:
//   node --experimental-strip-types benchmark/csirt/evaluar.ts --fase sin \
//     --servidor http://localhost:3012 --motor <carpeta> [--pausa 3]
//   node --experimental-strip-types benchmark/csirt/evaluar.ts --fase con \
//     --servidor http://localhost:3013 --motor <carpeta> [--pausa 16] [--maximo N]
import { createHash } from "node:crypto";
import { readFileSync, appendFileSync, existsSync, writeFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const arg = (nombre: string, porOmision: string) => {
  const i = process.argv.indexOf(nombre);
  return i > -1 ? process.argv[i + 1] : porOmision;
};
const FASE = arg("--fase", "");
if (FASE !== "sin" && FASE !== "con") {
  console.error("Indica --fase sin | con");
  process.exit(1);
}
const SERVIDOR = arg("--servidor", FASE === "sin" ? "http://localhost:3012" : "http://localhost:3013");
const PAUSA_MS = Number(arg("--pausa", FASE === "sin" ? "3" : "16")) * 1000;
const MAXIMO = Number(arg("--maximo", "100000"));

const dir = new URL("./", import.meta.url);
const motorArg = arg("--motor", "");
const raiz = motorArg ? pathToFileURL(motorArg.replace(/[\\/]?$/, "/")) : new URL("../../", import.meta.url);
const MUESTRA = new URL("muestra.jsonl", dir);
const RESULTADOS = new URL(`resultados-${FASE}.jsonl`, dir);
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
    console.error(`El motor no es el de esta evaluación (${anterior.slice(0, 12)} ≠ ${huella.slice(0, 12)}). Se detiene.`);
    process.exit(1);
  }
} else {
  writeFileSync(HUELLA, `${huella}\n${new Date().toISOString()}\n${archivos.join("\n")}\n`, "utf8");
}
console.log(`Huella del motor: ${huella.slice(0, 12)}…`);

// Las reglas locales se toman del MISMO motor que corre el servidor.
const { analyzeLocally } = await import(new URL("src/lib/analysis.ts", raiz).href);

// 2. Muestra y casos ya hechos.
const muestra = readFileSync(MUESTRA, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const hechos = new Set(
  existsSync(RESULTADOS)
    ? readFileSync(RESULTADOS, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).n)
    : []
);
const reactivar = (u: string) => u.replace(/^hxxp/i, "http").replace(/\[\.\]/g, ".");

async function analizar(url: string) {
  const res = await fetch(`${SERVIDOR}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${SERVIDOR}`);
  return res.json();
}

const pendientes = muestra.filter((m) => !hechos.has(m.n)).slice(0, MAXIMO);
console.log(`Fase ${FASE}: ${muestra.length} casos, ${hechos.size} hechos, ${pendientes.length} pendientes`);

for (const m of pendientes) {
  const inicio = Date.now();
  const url = reactivar(m.url);
  const fila: Record<string, unknown> = { n: m.n, hora: new Date().toISOString() };
  // Enlaces a los que se les reemplazó el correo de una víctima: el marcador
  // cambia el texto que miran las reglas, y el original no se envía a terceros.
  if (FASE === "con" && m.correoRedactado) {
    fila.error = "omitido: el enlace traía el correo de una víctima (no se envía a VirusTotal ni a Google)";
    appendFileSync(RESULTADOS, JSON.stringify(fila) + "\n", "utf8");
    console.log(`${m.n}/${muestra.length} omitido (correo de víctima)`);
    continue;
  }
  try {
    const r = await analizar(url);
    const razones: string[] = r.reasons ?? [];
    fila.resuelve = r.anatomy?.domainResolves ?? null;
    fila.edadDias = r.anatomy?.domainAgeDays ?? null;
    if (FASE === "sin") {
      fila.local = analyzeLocally(url).riskLevel;
      fila.sinListas = r.riskLevel;
    } else {
      const texto = razones.join(" | ");
      fila.conListas = r.riskLevel;
      // Dos redacciones: «VirusTotal: N motores…» y, desde el 17-dic, «Aviso: N motor(es) de VirusTotal…».
      const vt = (tipo: string) =>
        Number(
          texto.match(new RegExp(`VirusTotal: (\\d+) motor(?:es)?[^|]*${tipo}`))?.[1] ??
            texto.match(new RegExp(`(\\d+) motor(?:es)? de VirusTotal[^|]*${tipo}`))?.[1] ??
            0
        );
      fila.vtMaliciosos = vt("malicioso");
      fila.vtSospechosos = vt("sospechoso");
      fila.safeBrowsing = /Google Safe Browsing/.test(texto);
    }
    fila.razones = razones;
  } catch (e) {
    fila.error = (e as Error).message;
  }
  appendFileSync(RESULTADOS, JSON.stringify(fila) + "\n", "utf8");
  const veredicto = FASE === "sin" ? `${fila.local} / ${fila.sinListas}` : `${fila.conListas}`;
  console.log(`${m.n}/${muestra.length} ${fila.error ? `ERROR ${fila.error}` : veredicto}`);
  await new Promise((res) => setTimeout(res, Math.max(0, PAUSA_MS - (Date.now() - inicio))));
}
console.log(`Listo (fase ${FASE}). Métricas: python -I benchmark/csirt/metricas.py`);
