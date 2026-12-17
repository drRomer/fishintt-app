// PS-01 a PS-08: pruebas de acceso cruzado de la Red Protegida.
//
// Carga los tres SQL reales de supabase/ en un PostgreSQL local (PGlite) y
// ejecuta cada operación como lo haría un cliente: rol "authenticated" y
// auth.uid() tomado del token. El esquema "auth" de Supabase se reemplaza por
// un sustituto mínimo; las tablas, políticas y funciones son las del proyecto.
//
// Uso:  node scripts/seguridad/ps-acceso.mjs
import { crearBaseLocal } from "./bd-local.mjs";

const db = await crearBaseLocal();

// Cinco cuentas: administrador y protegido de dos grupos, y una sin grupo.
const U = {
  A1: "00000000-0000-0000-0000-0000000000a1",
  M1: "00000000-0000-0000-0000-0000000000b1",
  A2: "00000000-0000-0000-0000-0000000000a2",
  M2: "00000000-0000-0000-0000-0000000000b2",
  S0: "00000000-0000-0000-0000-0000000000c0",
};
for (const [alias, id] of Object.entries(U)) {
  await db.query("INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)", [
    id, `${alias.toLowerCase()}@prueba.test`, { name: `Cuenta ${alias}` },
  ]);
}

async function como(alias, sql, params = []) {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [alias ? U[alias] : ""]);
  await db.exec(`SET ROLE ${alias ? "authenticated" : "anon"}`);
  try {
    const r = await db.query(sql, params);
    return { filas: r.rows, error: null };
  } catch (e) {
    return { filas: [], error: e.message };
  } finally {
    await db.exec("RESET ROLE");
  }
}
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;

// Escenario: dos grupos, cada uno con una persona protegida y una alerta.
const red = {};
for (const [a, m, k] of [["A1", "M1", "g1"], ["A2", "M2", "g2"]]) {
  const n = (await como(a, "SELECT * FROM create_protected_network($1)", [`Grupo ${k}`])).filas[0];
  await como(m, "SELECT * FROM join_protected_network($1, $2)", [n.invite_code, ""]);
  await como(m, "SELECT record_member_alert($1, 'dangerous', '')", [`https://estafa-${k}.test`]);
  red[k] = n;
}
const alertaG2 = (await admin("SELECT id FROM member_alerts WHERE network_id = $1", [red.g2.id]))[0].id;

const resultados = [];
function registrar(id, caso, esperado, obtenido, pasa) {
  resultados.push({ id, pasa });
  console.log(`\n${id}  ${caso}\n  esperado: ${esperado}\n  obtenido: ${obtenido}\n  estado:   ${pasa ? "PASA" : "FALLA"}`);
}
const resumen = (r) => (r.error ? `error «${r.error}»` : `${r.filas.length} filas`);

console.log("Pruebas de acceso cruzado — " + new Date().toISOString());
console.log("Atacante: A1 (administrador del grupo 1). Objetivo: grupo 2.");

// Control positivo: sin esto, "0 filas" podría significar que no hay datos.
const propios = await como("A2", "SELECT * FROM get_network_members($1)", [red.g2.id]);
const suyas = await como("A2", "SELECT * FROM get_network_alerts($1)", [red.g2.id]);
console.log(`Control: A2, dueña del grupo 2, ve ${propios.filas.length} integrantes y ${suyas.filas.length} alerta(s).`);
if (propios.filas.length !== 2 || suyas.filas.length !== 1) process.exit(2);

let r = await como("A1", "SELECT * FROM get_network_members($1)", [red.g2.id]);
registrar("PS-01", "Consultar los integrantes de un grupo ajeno", "0 filas o rechazo", resumen(r), r.filas.length === 0);

r = await como("A1", "SELECT * FROM get_network_alerts($1)", [red.g2.id]);
registrar("PS-02", "Consultar las alertas de un grupo ajeno", "0 filas o rechazo", resumen(r), r.filas.length === 0);

await como("A1", "SELECT resolve_member_alert($1)", [alertaG2]);
const resuelta = (await admin("SELECT resolved FROM member_alerts WHERE id = $1", [alertaG2]))[0].resolved;
registrar("PS-03", "Marcar como atendida una alerta ajena", "la alerta sigue sin atender", `resolved = ${resuelta}`, resuelta === false);

r = await como("A1", "SELECT remove_network_member($1, $2)", [red.g2.id, U.M2]);
const sigue = (await admin("SELECT count(*)::int AS n FROM network_members WHERE network_id = $1 AND user_id = $2", [red.g2.id, U.M2]))[0].n;
registrar("PS-04", "Retirar a un integrante de un grupo ajeno", "rechazo; la persona permanece", `${resumen(r)}; integrante presente: ${sigue === 1}`, Boolean(r.error) && sigue === 1);

await como("A1", "SELECT delete_protected_network($1)", [red.g2.id]);
const existe = (await admin("SELECT count(*)::int AS n FROM protected_networks WHERE id = $1", [red.g2.id]))[0].n;
registrar("PS-05", "Eliminar un grupo ajeno", "el grupo sigue existiendo", `grupo presente: ${existe === 1}`, existe === 1);

const detalle = [];
let limpio = true;
for (const quien of ["A1", "M1", "S0", null]) {
  for (const tabla of ["protected_networks", "network_members", "member_alerts", "network_join_attempts"]) {
    r = await como(quien, `SELECT * FROM ${tabla}`);
    if (r.filas.length) limpio = false;
    detalle.push(`${quien ?? "sin sesión"}/${tabla}: ${resumen(r)}`);
  }
}
r = await como("S0", "INSERT INTO network_members (network_id, user_id, role) VALUES ($1, $2, 'admin')", [red.g2.id, U.S0]);
if (!r.error) limpio = false;
detalle.push(`inserción directa como admin: ${resumen(r)}`);
registrar("PS-06", "Consulta y escritura directa a las tablas de la Red", "0 filas y escritura rechazada", "\n    " + detalle.join("\n    "), limpio);

// La función devuelve un estado en vez de lanzar un error, para que el intento
// fallido quede registrado (ver PS-16).
r = await como("S0", "SELECT join_protected_network($1, $2) AS estado", ["ZZZZZZZZ", ""]);
const dentro = (await admin("SELECT count(*)::int AS n FROM network_members WHERE user_id = $1", [U.S0]))[0].n;
const estado = r.error ? `error «${r.error}»` : `estado «${r.filas[0]?.estado}»`;
registrar("PS-07", "Unirse con un código inválido", "rechazo; la cuenta no queda en ningún grupo", `${estado}; grupos de S0: ${dentro}`, (Boolean(r.error) || r.filas[0]?.estado === "invalido") && dentro === 0);

r = await como("M1", "SELECT * FROM get_my_alerts()");
const urls = r.filas.map((f) => f.domain);
registrar("PS-08", "La persona protegida consulta sus alertas", "solo las propias", `${urls.length} alerta(s): ${urls.join(", ")}`, urls.length === 1 && urls[0].includes("g1"));

const ok = resultados.filter((x) => x.pasa).length;
console.log(`\nRESUMEN: ${ok} de ${resultados.length} pruebas pasan.`);
process.exit(ok === resultados.length ? 0 : 1);
