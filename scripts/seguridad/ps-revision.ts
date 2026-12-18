// PS-18: revisión humana de los reportes de la comunidad.
//
// Con 3 buzones distintos sobre el mismo sitio, el caso pasa a la cola del
// equipo. «pendiente» no cambia nada, «confirmado» deja el sitio en rojo y
// «descartado» anula para siempre los buzones que habían votado en él.
// Se usan los SQL reales del proyecto (PGlite) y la misma regla que aplica
// /api/analyze (comunidadDesdeFilas + aplicarComunidad, vía scoreUrl).
//
// Uso:  node --experimental-strip-types scripts/seguridad/ps-revision.ts
import { readFileSync } from "node:fs";
import { buildAnatomy, buildSignature, scoreUrl, comunidadDesdeFilas } from "../../src/lib/analysis.ts";
import { crearBaseLocal } from "./bd-local.mjs";

const db = await crearBaseLocal();
// El archivo debe poder ejecutarse dos veces seguidas en el SQL Editor.
await db.exec(readFileSync(new URL("../../supabase/threat_signatures.sql", import.meta.url), "utf8"));

const cuenta = (i: number) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`;
for (let i = 0; i < 30; i++) {
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [cuenta(i), `c${i}@prueba.test`]);
}
// Tres cuentas que son UN SOLO buzón de Gmail.
const alias = ["ana.perez@gmail.com", "anaperez+1@gmail.com", "a.n.a.perez+fishint@googlemail.com"];
const cuentaAlias = (i: number) => `00000000-0000-0000-0001-${String(i).padStart(12, "0")}`;
for (let i = 0; i < alias.length; i++) {
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [cuentaAlias(i), alias[i]]);
}
// La cuenta del equipo se agrega a mano, como en el SQL Editor.
const EQUIPO = "00000000-0000-0000-0002-000000000001";
await db.query("INSERT INTO auth.users (id, email) VALUES ($1, 'equipo@prueba.test')", [EQUIPO]);
await db.query("INSERT INTO equipo_revision (user_id) VALUES ($1)", [EQUIPO]);

async function comoUsuario<T>(quien: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [quien ?? ""]);
  await db.exec(`SET ROLE ${quien ? "authenticated" : "anon"}`);
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
  }
}

/** Ejecuta una consulta como alguien; devuelve las filas o el mensaje de error. */
async function como(quien: string | null, sql: string, params: unknown[] = []) {
  try {
    return await comoUsuario(quien, async () => (await db.query<any>(sql, params)).rows);
  } catch (e) {
    const err = e as Error & { code?: string };
    return `${err.code ?? ""} ${err.message}`.trim();
  }
}

async function reportar(url: string, quien: string) {
  const a = buildAnatomy(url);
  const r = await como(quien, "SELECT register_threat($1, $2, $3, $4, 'dangerous', 7, '{}'::jsonb)", [
    url, a.normalizedUrl, a.host, buildSignature(a),
  ]);
  if (typeof r === "string") throw new Error(`register_threat falló: ${r}`);
}

async function analizar(url: string) {
  const a = buildAnatomy(url);
  const filas = await comoUsuario(null, async () =>
    (await db.query("SELECT * FROM match_threats($1, $2, $3)", [a.normalizedUrl, buildSignature(a), a.host])).rows
  );
  return scoreUrl(a, comunidadDesdeFilas(filas));
}

const ver = (r: Awaited<ReturnType<typeof analizar>>) => {
  const c = r.community;
  const extra = c?.efecto && c.efecto !== "ninguno" ? ` + ${c.efecto}` : "";
  return `${r.riskLevel}${extra}${c?.revision ? ` [revisión: ${c.revision}]` : ""}`;
};

const caso = async (clave: string) =>
  (await db.query<{ estado: string; tipo: string }>("SELECT estado, tipo FROM revisiones WHERE clave = $1", [clave])).rows[0];
const decidir = async (clave: string, estado: string) => {
  const r = await como(EQUIPO, "SELECT decidir_revision($1, $2) AS r", [clave, estado]);
  return typeof r === "string" ? r : r[0].r;
};

let fallas = 0;
function registrar(id: string, titulo: string, esperado: string, obtenido: string, pasa: boolean) {
  if (!pasa) fallas++;
  console.log(`\n${id}  ${titulo}\n  esperado: ${esperado}\n  obtenido: ${obtenido}\n  estado:   ${pasa ? "PASA" : "FALLA"}`);
}

console.log("Revisión humana de reportes — " + new Date().toISOString());

// PS-18b: menos de 3 buzones no abre caso, aunque sean 4 cuentas.
await reportar("https://cafeteria-el-grano.cl/promo", cuenta(0));
for (let i = 0; i < 3; i++) await reportar("https://cafeteria-el-grano.cl/promo", cuentaAlias(i));
let c = await caso("cafeteria-el-grano.cl");
registrar("PS-18b", "4 cuentas reportan un sitio, pero 3 son alias del mismo Gmail (2 buzones)",
  "no entra a la cola", c ? `caso ${c.estado}` : "sin caso", !c);

// PS-18c: 3 buzones en páginas distintas del mismo sitio abren UN caso del sitio.
await reportar("https://tienda-ofertas-locas.cl/a", cuenta(2));
await reportar("https://tienda-ofertas-locas.cl/b?token=secreto123&mail=x@y.cl", cuenta(3));
await reportar("https://tienda-ofertas-locas.cl/c", cuenta(4));
c = await caso("tienda-ofertas-locas.cl");
const cola = await como(EQUIPO, "SELECT * FROM get_revisiones('pendiente')");
const fila = Array.isArray(cola) ? cola.find((f) => f.clave === "tienda-ofertas-locas.cl") : null;
const conParametros = JSON.stringify(fila ?? {}).includes("secreto123");
registrar("PS-18c", "3 buzones reportan 3 páginas distintas del mismo sitio (una con ?token=…)",
  "un caso «sitio» pendiente, 3 votos, 3 enlaces, sin parámetros en lo que ve el equipo",
  `${c ? `caso ${c.tipo} ${c.estado}` : "sin caso"}; votos ${fila?.votos_estafa}, enlaces ${fila?.enlaces}; ejemplos ${JSON.stringify(fila?.ejemplos)}`,
  c?.tipo === "sitio" && c?.estado === "pendiente" && fila?.votos_estafa === 3 && fila?.enlaces === 3 && !conParametros);

// PS-18d: en un acortador el caso es el enlace, no «bit.ly».
for (const [i, codigo] of ["abc1", "abc2", "abc3"].entries()) await reportar(`https://bit.ly/${codigo}`, cuenta(5 + i));
const sinCasoAcortador = !(await caso("bit.ly"));
for (let i = 5; i < 8; i++) await reportar("https://bit.ly/xyz9", cuenta(i));
c = await caso(buildAnatomy("https://bit.ly/xyz9").normalizedUrl);
registrar("PS-18d", "3 buzones reportan 3 enlaces distintos de bit.ly; después, los 3 reportan el mismo",
  "lo primero no abre caso; lo segundo abre un caso «enlace»",
  `bit.ly como sitio: ${sinCasoAcortador ? "sin caso" : "CON CASO"}; enlace repetido: ${c ? `caso ${c.tipo} ${c.estado}` : "sin caso"}`,
  sinCasoAcortador && c?.tipo === "enlace" && c?.estado === "pendiente");

// PS-18e: «pendiente» no cambia nada (si nadie revisa, la app funciona igual).
const limpio = "https://cafeteria-buen-dia.cl";
const antesE = ver(await analizar(limpio));
for (let i = 8; i < 11; i++) await reportar(limpio, cuenta(i));
let r = await analizar(limpio);
registrar("PS-18e", "3 buzones reportan un sitio sin señales; el caso queda pendiente",
  "sigue «Sin señales» con el aviso aparte, igual que sin equipo",
  `antes «${antesE}», después «${ver(r)}»`,
  r.riskLevel === "safe" && r.community?.efecto === "aviso" && r.community?.revision === "pendiente");

// PS-18f: «confirmado» deja el sitio en rojo, también en páginas que nadie reportó.
const decF = await decidir("cafeteria-buen-dia.cl", "confirmado");
r = await analizar(limpio);
const otra = await analizar(`${limpio}/otra-pagina`);
registrar("PS-18f", "El equipo confirma el caso anterior",
  "peligroso en la página reportada y en otra página del sitio",
  `decisión: ${decF}; reportada «${ver(r)}»; otra página «${ver(otra)}»`,
  decF === "ok" && r.riskLevel === "dangerous" && otra.riskLevel === "dangerous" && otra.community?.efecto === "confirmado");

// PS-18g: confirmar un sitio oficial no lo cambia.
for (let i = 11; i < 14; i++) await reportar("https://www.bancoestado.cl", cuenta(i));
const decG = await decidir("bancoestado.cl", "confirmado");
r = await analizar("https://www.bancoestado.cl");
registrar("PS-18g", "3 buzones reportan BancoEstado y el equipo lo confirma por error",
  "sigue «Sitio oficial», sin aviso", `decisión: ${decG}; resultado «${ver(r)}»`,
  r.riskLevel === "safe" && !r.community?.matched);

// PS-18h: «descartado» anula a esos buzones en ese sitio, aunque vuelvan.
const marcado = "https://comercial-del-sur.xyz";
const antesH = await analizar(marcado);
await reportar(marcado, cuenta(14));
await reportar(marcado, cuenta(15));
await reportar(marcado, cuentaAlias(0));
const conVotos = ver(await analizar(marcado));
const decH = await decidir("comercial-del-sur.xyz", "descartado");
const trasDescartar = ver(await analizar(marcado));
// Los mismos buzones vuelven: otra vez, con otra cuenta del mismo Gmail y en otra página.
await reportar(marcado, cuenta(14));
await reportar(marcado, cuenta(15));
await reportar(marcado, cuentaAlias(1));
await reportar(`${marcado}/pagar`, cuenta(14));
await reportar(`${marcado}/pagar`, cuenta(15));
await reportar(`${marcado}/pagar`, cuentaAlias(2));
const vuelven = ver(await analizar(marcado));
const vuelvenOtra = ver(await analizar(`${marcado}/pagar`));
const estadoVuelven = (await caso("comercial-del-sur.xyz"))?.estado;
registrar("PS-18h", "El equipo descarta un caso; los mismos 3 buzones vuelven a reportar (alias y otra página incluidos)",
  "el analizador ya lo veía sospechoso: sospechoso sin votos tras descartar, y los mismos buzones no lo reabren",
  `antes «${ver(antesH)}», con votos «${conVotos}», decisión ${decH}, tras descartar «${trasDescartar}», vuelven «${vuelven}» / otra página «${vuelvenOtra}», caso ${estadoVuelven}`,
  antesH.riskLevel === "suspicious" && conVotos.startsWith("dangerous + agrava") &&
    // Sin votos que contar no hay nada de la comunidad que mostrar.
    trasDescartar === "suspicious" && vuelven === "suspicious" && vuelvenOtra === "suspicious" &&
    estadoVuelven === "descartado");

// PS-18i: 3 buzones NUEVOS sí reabren el caso, y sus votos cuentan.
for (let i = 17; i < 20; i++) await reportar(marcado, cuenta(i));
const estadoNuevos = (await caso("comercial-del-sur.xyz"))?.estado;
r = await analizar(marcado);
registrar("PS-18i", "3 buzones distintos de los anulados reportan el sitio descartado",
  "el caso vuelve a «pendiente» y la regla normal se aplica (agrava, porque el analizador ya lo marcó)",
  `caso ${estadoNuevos}; resultado «${ver(r)}»`,
  estadoNuevos === "pendiente" && r.riskLevel === "dangerous" && r.community?.efecto === "agrava");

// PS-18j: una confirmación vence a los 90 días.
await db.query("UPDATE revisiones SET decidido = NOW() - INTERVAL '91 days' WHERE clave = 'cafeteria-buen-dia.cl'");
const vencida = await analizar(`${limpio}/otra-pagina`);
const decididos = await como(EQUIPO, "SELECT * FROM get_revisiones('decididos')");
const marca = Array.isArray(decididos) ? decididos.find((f) => f.clave === "cafeteria-buen-dia.cl")?.confirmacion_vencida : null;
registrar("PS-18j", "Pasan 91 días desde que el equipo confirmó el sitio",
  "vuelve a decidir el analizador (otra página: sin señales); el panel la marca vencida",
  `otra página «${ver(vencida)}»; marcada vencida en el panel: ${marca}`,
  vencida.riskLevel === "safe" && marca === true);

// PS-18k: lo que ve el equipo no identifica a nadie.
const todo = JSON.stringify([cola, decididos]);
const identifica = [...Array.from({ length: 30 }, (_, i) => cuenta(i)), ...alias.map((a) => a.split("@")[0]), "prueba.test"]
  .filter((x) => todo.includes(x));
registrar("PS-18k", "Lo que devuelve get_revisiones al equipo",
  "ningún identificador ni correo de quien reportó", identifica.length ? `aparece: ${identifica.join(", ")}` : "ninguno",
  identifica.length === 0);

// PS-18a: nadie fuera del equipo ve la cola ni decide, ni puede sumarse al equipo.
const acceso: string[] = [];
const negado = (x: unknown) => typeof x === "string" && /permission denied|42501|row-level security/.test(x);
acceso.push(`anon get_revisiones: ${negado(await como(null, "SELECT * FROM get_revisiones()")) ? "denegado" : "PERMITIDO"}`);
acceso.push(`cuenta get_revisiones: ${negado(await como(cuenta(0), "SELECT * FROM get_revisiones()")) ? "denegado" : "PERMITIDO"}`);
const decAjena = await como(cuenta(0), "SELECT decidir_revision('tienda-ofertas-locas.cl', 'confirmado') AS r");
acceso.push(`cuenta decidir: ${Array.isArray(decAjena) ? decAjena[0].r : decAjena}`);
acceso.push(`anon decidir: ${negado(await como(null, "SELECT decidir_revision('x', 'confirmado')")) ? "denegado" : "PERMITIDO"}`);
const esEquipo = await como(cuenta(0), "SELECT es_equipo_revision() AS e");
const esEquipoSi = await como(EQUIPO, "SELECT es_equipo_revision() AS e");
acceso.push(`es_equipo: cuenta ${Array.isArray(esEquipo) && esEquipo[0].e}, equipo ${Array.isArray(esEquipoSi) && esEquipoSi[0].e}`);
const leeTabla = await como(cuenta(0), "SELECT * FROM revisiones");
acceso.push(`cuenta lee revisiones: ${Array.isArray(leeTabla) ? `${leeTabla.length} filas` : "denegado"}`);
acceso.push(`cuenta se suma al equipo: ${negado(await como(cuenta(0), "INSERT INTO equipo_revision (user_id) VALUES ($1)", [cuenta(0)])) ? "denegado" : "PERMITIDO"}`);
const cambiaCaso = await como(cuenta(0), "UPDATE revisiones SET estado = 'descartado' RETURNING clave");
acceso.push(`cuenta modifica revisiones: ${Array.isArray(cambiaCaso) ? `${cambiaCaso.length} filas` : "denegado"}`);
for (const f of ["SELECT encolar_revision('host:x|', 'https://x.cl')", "SELECT estado_de_revision('x')", "SELECT enlaces_del_caso('x', 'sitio')"]) {
  acceso.push(`cuenta ${f.slice(7, f.indexOf("("))}: ${negado(await como(cuenta(0), f)) ? "denegado" : "PERMITIDO"}`);
}
const sigueIgual = (await caso("tienda-ofertas-locas.cl"))?.estado;
const pasaA = !acceso.some((x) => x.includes("PERMITIDO")) && acceso.includes("cuenta decidir: no-autorizado") &&
  acceso.includes("es_equipo: cuenta false, equipo true") && acceso.includes("cuenta lee revisiones: 0 filas") &&
  acceso.includes("cuenta modifica revisiones: 0 filas") && sigueIgual === "pendiente";
registrar("PS-18a", "Acceso de quien no es del equipo (anon y cuenta común)",
  "no ve la cola, no decide, no se suma al equipo, no toca los casos ni los helpers",
  `${acceso.join("; ")}; el caso sigue ${sigueIgual}`, pasaA);

console.log(`\nRESUMEN: ${fallas === 0 ? "todos los casos pasan" : `${fallas} caso(s) fallan`}.`);
process.exit(fallas ? 1 : 0);
