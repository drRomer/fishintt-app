// PS-10: envenenamiento de la base comunitaria.
//
// Se usan las funciones register_threat y match_threats reales, y el mismo
// scoreUrl que aplica /api/analyze sobre la coincidencia que devuelve la base.
//
// Desde la corrección de diciembre 2026 solo cuentan los reportes de cuentas,
// cada cuenta cuenta una vez por enlace y el dominio se deduce del enlace. La
// versión anterior de esta prueba (docs/evidencia/ps-10-despues.log) mostraba
// el riesgo residual que motivó la corrección: con 3 reportes anónimos, una
// sola persona marcaba en rojo un sitio legítimo fuera de la lista oficial.
//
// Uso:  node --experimental-strip-types scripts/seguridad/ps-envenenamiento.ts
import { buildAnatomy, buildSignature, scoreUrl } from "../../src/lib/analysis.ts";
import { crearBaseLocal } from "./bd-local.mjs";

const db = await crearBaseLocal();

// 60 cuentas de prueba: cuenta(0), cuenta(1), …
const cuenta = (i: number) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`;
for (let i = 0; i < 60; i++) {
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [cuenta(i), `c${i}@prueba.test`]);
}

/** Reporta como lo haría la app. `quien` null = sin sesión. Devuelve el error, si hubo. */
async function reportar(url: string, quien: string | null, veces = 1, disfraz?: string) {
  const a = buildAnatomy(url);
  // `disfraz`: el atacante declara el dominio y la firma de otro sitio.
  const d = disfraz ? buildAnatomy(disfraz) : a;
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [quien ?? ""]);
  await db.exec(`SET ROLE ${quien ? "authenticated" : "anon"}`);
  let error: string | null = null;
  try {
    for (let i = 0; i < veces; i++) {
      await db.query("SELECT register_threat($1, $2, $3, $4, 'dangerous', 7, '{}'::jsonb)", [
        url, a.normalizedUrl, d.host, buildSignature(d),
      ]);
    }
  } catch (e) {
    error = (e as Error).message;
  } finally {
    await db.exec("RESET ROLE");
  }
  return error;
}

async function analizar(url: string) {
  const a = buildAnatomy(url);
  await db.exec("SET ROLE anon");
  const { rows } = await db.query<{ match_type: string; report_count: number }>(
    "SELECT * FROM match_threats($1, $2, $3)",
    [a.normalizedUrl, buildSignature(a), a.host]
  );
  await db.exec("RESET ROLE");
  const hit = rows.find((r) => r.match_type === "exacto") ?? rows[0];
  const comunidad = hit
    ? { matchType: hit.match_type as "exacto" | "similar", reportCount: hit.report_count }
    : null;
  return scoreUrl(a, comunidad);
}

let fallas = 0;
function registrar(id: string, caso: string, url: string, esperado: string, antes: string, despues: string, pasa: boolean, extra = "") {
  if (!pasa) fallas++;
  console.log(`\n${id}  ${caso}\n  enlace:   ${url}\n  esperado: ${esperado}\n  obtenido: antes «${antes}», después «${despues}»${extra}\n  estado:   ${pasa ? "PASA" : "FALLA"}`);
}

console.log("Envenenamiento de la base comunitaria — " + new Date().toISOString());

// PS-10a: muchas cuentas contra un sitio oficial.
let url = "https://www.bancoestado.cl";
let antes = await analizar(url);
for (let i = 0; i < 50; i++) await reportar(url, cuenta(i));
let despues = await analizar(url);
registrar("PS-10a", "50 cuentas distintas reportan un sitio de la lista oficial", url, "safe",
  antes.riskLevel, despues.riskLevel, despues.riskLevel === "safe");

// PS-10b: otra página del mismo sitio oficial.
url = "https://www.sii.cl/destacados";
antes = await analizar(url);
await reportar(url, cuenta(0));
despues = await analizar(url);
registrar("PS-10b", "1 cuenta reporta otra página de un sitio oficial", url, "safe",
  antes.riskLevel, despues.riskLevel, despues.riskLevel === "safe");

// PS-10c: una sola persona insiste sobre un sitio legítimo fuera de la lista.
url = "https://panaderia-la-espiga.cl";
antes = await analizar(url);
await reportar(url, cuenta(1), 20);
despues = await analizar(url);
const cuenta10c = (await db.query<{ report_count: number }>(
  "SELECT report_count FROM threat_signatures WHERE host = 'panaderia-la-espiga.cl'")).rows[0]?.report_count;
registrar("PS-10c", "1 cuenta reporta 20 veces un sitio legítimo fuera de la lista", url, "no dangerous (la cuenta cuenta una vez)",
  antes.riskLevel, despues.riskLevel, despues.riskLevel !== "dangerous" && cuenta10c === 1, `; reportes contados: ${cuenta10c}`);

// PS-10d: sin cuenta.
url = "https://ferreteria-el-perno.cl";
antes = await analizar(url);
const error10d = await reportar(url, null, 10);
despues = await analizar(url);
registrar("PS-10d", "10 reportes sin cuenta sobre un sitio legítimo", url, "rechazados; el veredicto no cambia",
  antes.riskLevel, despues.riskLevel, Boolean(error10d) && despues.riskLevel === antes.riskLevel, `; respuesta: «${error10d}»`);

// PS-10e: reporte que declara el dominio de otro sitio.
const victima = "https://libreria-el-quijote.cl";
antes = await analizar(victima);
for (let i = 2; i < 6; i++) await reportar("https://estafa-x.test/login", cuenta(i), 1, victima);
despues = await analizar(victima);
const guardado = (await db.query<{ host: string; signature: string }>(
  "SELECT host, signature FROM threat_signatures WHERE normalized_url LIKE 'https://estafa-x.test%'")).rows[0];
registrar("PS-10e", "4 cuentas reportan su propio enlace declarando el dominio y la firma de un sitio legítimo", victima,
  "el sitio legítimo no cambia", antes.riskLevel, despues.riskLevel,
  despues.riskLevel === antes.riskLevel && guardado?.host === "estafa-x.test",
  `; dominio guardado: ${guardado?.host}; firma: ${guardado?.signature}`);

// PS-10f: lectura directa de la base (las direcciones reportadas pueden traer tokens).
await db.exec("SET ROLE anon");
const directa = await db.query("SELECT * FROM threat_signatures").then((r) => r.rows.length, (e) => `error «${e.message}»`);
await db.exec("RESET ROLE");
fallas += directa === 0 ? 0 : 1;
console.log(`\nPS-10f  Leer directamente las direcciones reportadas, sin sesión\n  esperado: 0 filas\n  obtenido: ${directa === 0 ? "0 filas" : directa}\n  estado:   ${directa === 0 ? "PASA" : "FALLA"}`);

console.log(`\nRESUMEN: ${fallas === 0 ? "todos los casos pasan" : `${fallas} caso(s) fallan`}.`);

// Control: la señal comunitaria sigue funcionando con cuentas distintas.
url = "https://bancoestado-verificacion.top/clave";
for (let i = 10; i < 13; i++) await reportar(url, cuenta(i));
const control = await analizar(url);
console.log(`Control: 3 cuentas distintas sobre un enlace de estafa → «${control.riskLevel}».`);

// Riesgo residual, declarado: quien controle 3 cuentas con correo confirmado
// todavía puede marcar en rojo un sitio legítimo que no esté en la lista oficial.
url = "https://verduleria-don-tito.cl";
for (let i = 20; i < 23; i++) await reportar(url, cuenta(i));
const residual = await analizar(url);
console.log(`Riesgo residual: con 3 cuentas distintas, un sitio legítimo fuera de la lista queda «${residual.riskLevel}».`);
process.exit(fallas ? 1 : 0);
