// PS-16 y PS-17: códigos de invitación y minimización de las alertas de la Red.
//
// Mismo arnés que PS-01 a PS-08: los SQL reales de supabase/ sobre un
// PostgreSQL local (PGlite), rol "authenticated" y auth.uid() tomado del token.
//
// Uso:  node scripts/seguridad/ps-red.mjs
import { readFileSync } from "node:fs";
import { crearBaseLocal } from "./bd-local.mjs";

const db = await crearBaseLocal();

const U = {
  A1: "00000000-0000-0000-0000-0000000000a1", // admin del grupo
  M1: "00000000-0000-0000-0000-0000000000b1", // protegida
  X1: "00000000-0000-0000-0000-0000000000e1", // atacante que prueba códigos
  X2: "00000000-0000-0000-0000-0000000000e2", // otra cuenta sin grupo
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
    return { filas: (await db.query(sql, params)).rows, error: null };
  } catch (e) {
    return { filas: [], error: e.message };
  } finally {
    await db.exec("RESET ROLE");
  }
}
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
const unirse = async (alias, codigo) =>
  (await como(alias, "SELECT join_protected_network($1, '') AS e", [codigo])).filas[0]?.e;
const grupos = async (alias) =>
  (await admin("SELECT count(*)::int AS n FROM network_members WHERE user_id = $1", [U[alias]]))[0].n;

const resultados = [];
function registrar(id, caso, esperado, obtenido, pasa) {
  resultados.push({ id, pasa });
  console.log(`\n${id}  ${caso}\n  esperado: ${esperado}\n  obtenido: ${obtenido}\n  estado:   ${pasa ? "PASA" : "FALLA"}`);
}

console.log("Códigos de invitación y alertas de la Red — " + new Date().toISOString());
const red = (await como("A1", "SELECT * FROM create_protected_network('Familia')")).filas[0];

// ---------------------------------------------------------------- PS-16
const muestras = (await admin("SELECT gen_invite_code() AS c FROM generate_series(1, 2000)")).map((f) => f.c);
const formato = muestras.every((c) => /^[A-HJKMNP-Z2-9]{8}$/.test(c));
const distintos = new Set(muestras).size;
registrar("PS-16a", "Formato y unicidad de 2.000 códigos generados",
  "8 caracteres del alfabeto sin 0/O/1/I/L; sin repetidos",
  `formato correcto: ${formato}; distintos: ${distintos} de 2000; ejemplo: ${muestras[0]}; código de la red: ${red.invite_code}`,
  formato && distintos === 2000 && /^[A-HJKMNP-Z2-9]{8}$/.test(red.invite_code));

const vence = (await admin("SELECT invite_expires_at - created_at AS v FROM protected_networks WHERE id = $1", [red.id]))[0].v;
await admin("UPDATE protected_networks SET invite_expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [red.id]);
let e = await unirse("X2", red.invite_code);
registrar("PS-16b", "Unirse con un código vencido", "«vencido»; la cuenta no entra",
  `vigencia al crear: ${JSON.stringify(vence)}; estado «${e}»; grupos de X2: ${await grupos("X2")}`,
  e === "vencido" && (await grupos("X2")) === 0);
await admin("UPDATE protected_networks SET invite_expires_at = NOW() + INTERVAL '7 days' WHERE id = $1", [red.id]);

const estados = [];
for (const intento of ["AAAAAAAA", "BBBBBBBB", "CCCCCCCC", "DDDDDDDD", "EEEEEEEE"]) estados.push(await unirse("X1", intento));
e = await unirse("X1", red.invite_code);
registrar("PS-16c", "Seis intentos seguidos; el sexto con el código correcto",
  "los 5 primeros «invalido»; el 6.º «bloqueado» aunque el código sea correcto",
  `${estados.join(", ")}; 6.º: «${e}»; grupos de X1: ${await grupos("X1")}`,
  estados.every((x) => x === "invalido") && e === "bloqueado" && (await grupos("X1")) === 0);

await admin("UPDATE network_join_attempts SET created_at = created_at - INTERVAL '16 minutes'");
e = await unirse("X1", red.invite_code);
registrar("PS-16d", "Control: pasados 15 minutos, la misma cuenta con el código correcto",
  "«ok»; el bloqueo es temporal", `estado «${e}»; grupos de X1: ${await grupos("X1")}`, e === "ok" && (await grupos("X1")) === 1);

const ajeno = await como("M1", "SELECT regenerate_invite_code($1) AS c", [red.id]);
const viejo = red.invite_code;
const nuevo = (await como("A1", "SELECT regenerate_invite_code($1) AS c", [red.id])).filas[0]?.c;
e = await unirse("M1", viejo);
const e2 = await unirse("M1", nuevo);
registrar("PS-16e", "Cambiar el código: una cuenta que no es admin, y luego el admin",
  "la cuenta ajena es rechazada; con el código nuevo el anterior deja de servir",
  `no admin: ${ajeno.error ? `error «${ajeno.error}»` : "aceptado"}; código viejo «${e}»; código nuevo ${nuevo} «${e2}»`,
  Boolean(ajeno.error) && e === "invalido" && e2 === "ok");

// ---------------------------------------------------------------- PS-17
const url = "https://usuario:clave@www.Estafa-Banco.test:8443/restablecer?token=abc123&correo=persona@correo.cl#paso2";
await como("M1", "SELECT record_member_alert($1, 'dangerous', '')", [url]);
const guardado = (await admin("SELECT domain FROM member_alerts WHERE member_id = $1", [U.M1]))[0]?.domain;
const panel = (await como("A1", "SELECT * FROM get_network_alerts($1)", [red.id])).filas[0] ?? {};
const columnas = Object.keys(panel).join(", ");
registrar("PS-17a", "Una alerta con credenciales, token y correo en la dirección",
  "se guarda y se muestra solo el dominio",
  `guardado: «${guardado}»; el admin recibe: ${columnas} → «${panel.domain}»`,
  guardado === "estafa-banco.test" && panel.domain === "estafa-banco.test" && !("url" in panel));

// Una base con alertas de la versión anterior: se vuelve a ejecutar el SQL
// (es re-ejecutable) y las direcciones completas ya guardadas se recortan.
await admin("INSERT INTO member_alerts (network_id, member_id, member_name, domain, risk_level) VALUES ($1, $2, 'M1', $3, 'suspicious')",
  [red.id, U.M1, "https://sitio-viejo.test/pago?rut=12345678-9"]);
await db.exec(readFileSync(new URL("../../supabase/protected_networks.sql", import.meta.url), "utf8"));
const tras = (await admin("SELECT domain FROM member_alerts ORDER BY created_at")).map((f) => f.domain);
registrar("PS-17b", "Re-ejecutar el SQL sobre alertas guardadas con la dirección completa",
  "quedan solo dominios", tras.join(", "), tras.every((d) => !/[/?#:@]/.test(d)) && tras.includes("sitio-viejo.test"));

const ok = resultados.filter((x) => x.pasa).length;
console.log(`\nRESUMEN: ${ok} de ${resultados.length} pruebas pasan.`);
process.exit(ok === resultados.length ? 0 : 1);
