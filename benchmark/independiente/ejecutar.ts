// Evalúa el sistema DESPLEGADO sobre el conjunto independiente, una sola vez.
// Registra cada respuesta y además el veredicto del motor local (sin red), para
// separar el aporte de las reglas del de los servicios externos.
//
// Uso: node --experimental-strip-types benchmark/independiente/ejecutar.ts <commit>
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { analyzeLocally } from "../../src/lib/analysis.ts";

const BASE = "https://fishintt-app.vercel.app";
const PAUSA_MS = 16_000; // VirusTotal gratuito admite 4 consultas por minuto
const aqui = (f: string) => new URL(f, import.meta.url);
const leer = (f: string) => readFileSync(aqui(f), "utf8").split("\n").filter(Boolean);
const restaurar = (u: string) => u.replace(/^hxxp/i, "http").replace(/\[\.\]/g, ".");

const casos = [
  ...leer("phishing.txt").map((u) => ({ url: restaurar(u), neutro: u, fraude: true })),
  ...leer("legitimos.txt").map((u) => ({ url: u, neutro: u, fraude: false })),
];
const registro = aqui("resultados.jsonl");
if (existsSync(registro)) throw new Error("Ya hay resultados: el conjunto se evalúa una sola vez.");
writeFileSync(registro, "");
console.log(`Inicio ${new Date().toISOString()} | commit ${process.argv[2]} | ${casos.length} casos`);

for (const [i, c] of casos.entries()) {
  let fila: Record<string, unknown> = { n: i + 1, url: c.neutro, fraude: c.fraude };
  for (let intento = 0; intento < 3; intento++) {
    try {
      const r = await fetch(`${BASE}/api/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: c.url }),
        signal: AbortSignal.timeout(60_000),
      });
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      fila = {
        ...fila,
        hora: new Date().toISOString(),
        veredicto: d.riskLevel,
        puntaje: d.rawScore,
        razones: d.reasons,
        resuelve: d.anatomy?.domainResolves ?? null,
        local: analyzeLocally(c.url).riskLevel,
        error: undefined,
      };
      break;
    } catch (e) {
      fila.error = (e as Error).message;
      await new Promise((s) => setTimeout(s, 30_000));
    }
  }
  appendFileSync(registro, JSON.stringify(fila) + "\n");
  console.log(`${i + 1}/${casos.length} ${c.fraude ? "F" : "L"} ${fila.veredicto ?? "ERROR " + fila.error}`);
  await new Promise((s) => setTimeout(s, PAUSA_MS));
}
console.log(`Fin ${new Date().toISOString()}`);
