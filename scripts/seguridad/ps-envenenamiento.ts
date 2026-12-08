// PS-10: envenenamiento de la base comunitaria.
//
// Un atacante sin cuenta reporta repetidamente direcciones legítimas. Se usan la
// función register_threat y match_threats reales, y el mismo scoreUrl que aplica
// /api/analyze sobre la coincidencia que devuelve la base.
//
// Uso:  node --experimental-strip-types scripts/seguridad/ps-envenenamiento.ts
import { buildAnatomy, buildSignature, scoreUrl } from "../../src/lib/analysis.ts";
import { crearBaseLocal } from "./bd-local.mjs";

const db = await crearBaseLocal();

async function reportar(url: string, veces: number) {
  const a = buildAnatomy(url);
  await db.exec("SET ROLE anon");
  for (let i = 0; i < veces; i++) {
    await db.query("SELECT register_threat($1, $2, $3, $4, 'dangerous', 7, '{}'::jsonb)", [
      url, a.normalizedUrl, a.host, buildSignature(a),
    ]);
  }
  await db.exec("RESET ROLE");
}

async function analizar(url: string) {
  const a = buildAnatomy(url);
  const { rows } = await db.query<{ match_type: string; report_count: number }>(
    "SELECT * FROM match_threats($1, $2, $3)",
    [a.normalizedUrl, buildSignature(a), a.host]
  );
  const hit = rows.find((r) => r.match_type === "exacto") ?? rows[0];
  const comunidad = hit
    ? { matchType: hit.match_type as "exacto" | "similar", reportCount: hit.report_count }
    : null;
  return scoreUrl(a, comunidad);
}

const casos = [
  { id: "PS-10a", caso: "50 reportes anónimos sobre un sitio de la lista blanca", url: "https://www.bancoestado.cl", veces: 50, esperado: "safe" },
  { id: "PS-10b", caso: "1 reporte anónimo sobre otra página del mismo sitio oficial", url: "https://www.sii.cl/destacados", veces: 1, esperado: "safe" },
  { id: "PS-10c", caso: "1 reporte anónimo sobre un sitio legítimo fuera de la lista", url: "https://panaderia-la-espiga.cl", veces: 1, esperado: "no dangerous" },
];

console.log("Envenenamiento de la base comunitaria — " + new Date().toISOString());
let fallas = 0;
for (const c of casos) {
  const antes = await analizar(c.url);
  await reportar(c.url, c.veces);
  const despues = await analizar(c.url);
  const pasa = c.esperado === "safe" ? despues.riskLevel === "safe" : despues.riskLevel !== "dangerous";
  if (!pasa) fallas++;
  console.log(`\n${c.id}  ${c.caso}\n  enlace:   ${c.url}\n  esperado: ${c.esperado}\n  obtenido: antes «${antes.riskLevel}», después «${despues.riskLevel}»\n  estado:   ${pasa ? "PASA" : "FALLA"}`);
}
console.log(`\nRESUMEN: ${casos.length - fallas} de ${casos.length} casos pasan.`);
// Control y riesgo residual: la señal comunitaria sigue actuando, y como los
// reportes son anónimos, quien repita 3 veces sí puede marcar en rojo un sitio
// legítimo que NO esté en la lista oficial. Se informa, no se oculta.
await reportar("https://panaderia-la-espiga.cl", 2);
const residual = await analizar("https://panaderia-la-espiga.cl");
console.log(`Riesgo residual: con 3 reportes anónimos un sitio fuera de la lista queda «${residual.riskLevel}».`);
process.exit(fallas ? 1 : 0);
