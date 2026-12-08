// PF-04 a PF-06: atribución de indicador, primer intento y cálculo del CRD.
//
// Uso:  node --experimental-strip-types scripts/pruebas-funcionales.ts
import { readFileSync } from "node:fs";

const almacen = new Map<string, string>();
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
};
const { registrarEjercicio, getEjercicios, computeC } = await import("../src/lib/ejercicios.ts");
const { computeCrd } = await import("../src/lib/activity.ts");

let fallas = 0;
const registrar = (id: string, caso: string, obtenido: string, pasa: boolean) => {
  if (!pasa) fallas++;
  console.log(`\n${id}  ${caso}\n  obtenido: ${obtenido}\n  estado:   ${pasa ? "PASA" : "FALLA"}`);
};
console.log("Pruebas funcionales — " + new Date().toISOString());

const filas = readFileSync(new URL("../benchmark/independiente/resultados.jsonl", import.meta.url), "utf8")
  .trim().split("\n").map((l) => JSON.parse(l));
const alertas = filas.filter((f) => f.veredicto !== "safe");
const conRazon = alertas.filter((f) => f.razones.some((r: string) => !r.startsWith("IA:")));
registrar("PF-04", "Cada veredicto de riesgo explicita el indicador que lo originó",
  `${conRazon.length} de ${alertas.length} veredictos de la evaluación independiente traen al menos un indicador`,
  conRazon.length === alertas.length && alertas.length > 0);

registrarEjercicio("prueba-01", "basico", false);
registrarEjercicio("prueba-01", "basico", true);
const r = getEjercicios();
registrar("PF-05", "Un segundo intento no modifica el componente de Conocimiento",
  `registros: ${r.length}; C = ${computeC(r)}`, r.length === 1 && computeC(r) === 0);

// Casos calculados a mano con CRD = 10·(0,65·C + 0,35·U), U = 55·mín(A,15)/15 + 45·mín(R,8)/8
const casos = [
  { a: 0, rep: 0, c: 0, esperado: 0 },
  { a: 15, rep: 8, c: 100, esperado: 1000 },
  { a: 10, rep: 3, c: 75, esperado: 675 },
  { a: 0, rep: 0, c: 100, esperado: 650 },
  { a: 40, rep: 20, c: 0, esperado: 350 },
];
const detalle = casos.map((k) => {
  const v = computeCrd({ analyses: k.a, blocked: 0, educationViewed: false } as any, k.rep, k.c).score;
  if (v !== k.esperado) fallas++;
  return `A=${k.a} R=${k.rep} C=${k.c} → ${v} (esperado ${k.esperado})`;
});
registrar("PF-06", "El valor del CRD coincide con la fórmula de 3.2.1", "\n    " + detalle.join("\n    "),
  detalle.every((d) => /→ (\d+) \(esperado \1\)/.test(d)));

console.log(`\nRESUMEN: ${fallas ? fallas + " falla(s)" : "las tres pruebas pasan"}.`);
process.exit(fallas ? 1 : 0);
