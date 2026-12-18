// Muestra HISTÓRICA chilena (ver «Cambios» en PROTOCOLO.md): el listado que aportó
// el usuario, en su mayoría del repositorio del CSIRT en GitHub (csirtcl/Fraude,
// 2022–2024). Solo se mide la capa 1 (reglas locales): casi todos esos sitios ya
// no existen, así que no tiene sentido consultarlos en línea.
//
// Uso:
//   node --experimental-strip-types benchmark/csirt/historica.ts <phishing_cl_iocs.jsonl> --motor <carpeta>
//
// Escribe muestra-historica.jsonl (direcciones desactivadas) y resultados-historica.jsonl.
// No usa las IP, los remitentes ni los asuntos del listado.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const entrada = process.argv[2];
const i = process.argv.indexOf("--motor");
if (!entrada || i < 0) {
  console.error("Uso: historica.ts <phishing_cl_iocs.jsonl> --motor <carpeta>");
  process.exit(1);
}
const raizMotor = pathToFileURL(process.argv[i + 1].replace(/[\\/]?$/, "/"));
const raizRepo = new URL("../../", import.meta.url);
const dir = new URL("./", import.meta.url);
const MUESTRA = new URL("muestra-historica.jsonl", dir);
const RESULTADOS = new URL("resultados-historica.jsonl", dir);

// Mismo motor que la muestra principal (misma huella).
const archivos = [
  "src/lib/analysis.ts",
  "src/app/api/analyze/route.ts",
  ...readdirSync(new URL("src/lib/server/", raizMotor)).map((f) => `src/lib/server/${f}`),
].sort();
const hash = createHash("sha256");
for (const f of archivos) hash.update(f).update(readFileSync(new URL(f, raizMotor)));
const huella = hash.digest("hex");
const esperada = readFileSync(new URL("huella.txt", dir), "utf8").split("\n")[0].trim();
if (huella !== esperada) {
  console.error(`El motor no es el de la muestra principal (${huella.slice(0, 12)} ≠ ${esperada.slice(0, 12)}).`);
  process.exit(1);
}
const { analyzeLocally, buildAnatomy } = await import(new URL("src/lib/analysis.ts", raizMotor).href);

// --- Muestra ---
if (existsSync(MUESTRA)) {
  console.error("Ya existe muestra-historica.jsonl: se arma una sola vez.");
  process.exit(1);
}
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const azar = mulberry32(20261218);
const barajar = <T,>(xs: T[]) => {
  const a = [...xs];
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(azar() * (k + 1));
    [a[k], a[j]] = [a[j], a[k]];
  }
  return a;
};
const reactivar = (s: string) => s.replace(/^hxxp/i, "http").replace(/\[\.\]/g, ".");
const desactivar = (u: string) => u.replace(/^http/i, "hxxp").replace(/\./g, "[.]");

const textoRepo = [
  ...readdirSync(new URL("benchmark/", raizRepo)).filter((f) => f.endsWith(".ts")).map((f) => `benchmark/${f}`),
  ...readdirSync(new URL("src/lib/data/", raizRepo)).filter((f) => f.endsWith(".ts")).map((f) => `src/lib/data/${f}`),
]
  .map((f) => readFileSync(new URL(f, raizRepo), "utf8"))
  .join("\n")
  .toLowerCase();

const registros = readFileSync(entrada, "utf8")
  .split(/\r?\n/)
  .filter(Boolean)
  .map((l) => JSON.parse(l))
  .filter((r) => r.tipo === "url" || r.tipo === "dominio");

const porHost = new Map<string, any>();
for (const r of barajar(registros)) {
  let url = reactivar(String(r.ioc).trim());
  if (!/^[a-z]+:\/\//i.test(url)) url = "https://" + url;
  if (!/^https?:\/\//i.test(url)) continue; // p. ej. wss:// (canal de control, no es un enlace que reciba la víctima)
  const host = buildAnatomy(url).host;
  if (!host || porHost.has(host)) continue;
  porHost.set(host, { ...r, url, host });
}
const unicos = [...porHost.values()];
const excluidos = unicos.filter((c) => textoRepo.includes(c.host.toLowerCase()));
const elegidos = unicos.filter((c) => !textoRepo.includes(c.host.toLowerCase()));

const fuente = (u: string) =>
  u.includes("github.com/csirtcl") ? "csirt-github" : u.includes("csirt.gob.cl") ? "csirt-web" : u.includes("cmfchile") ? "cmf" : "otra";
const filas = elegidos.map((c, k) => ({
  n: k + 1,
  url: desactivar(c.url),
  categoria: c.categoria,
  entidad: c.entidad_suplantada || "",
  entidadOrigen: c.entidad_origen || "",
  anio: (c.fecha_primera || "").slice(0, 4),
  rol: c.rol || "",
  servicioLegitimo: !!c.servicio_legitimo,
  fuente: fuente(c.fuente_url || ""),
  alerta: (c.alertas || [])[0] || "",
}));
writeFileSync(MUESTRA, filas.map((f) => JSON.stringify(f)).join("\n") + "\n", "utf8");
console.log(`Registros URL/dominio: ${registros.length} · hosts distintos: ${unicos.length} · excluidos por estar en el repo: ${excluidos.length} → muestra: ${filas.length}`);

// --- Capa 1 ---
const resultados = filas.map((f) => {
  const r = analyzeLocally(reactivar(f.url));
  return { n: f.n, local: r.riskLevel, razones: r.reasons };
});
writeFileSync(RESULTADOS, resultados.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
console.log(`Capa 1 lista: ${resultados.length} enlaces. Métricas: python -I benchmark/csirt/metricas.py`);
