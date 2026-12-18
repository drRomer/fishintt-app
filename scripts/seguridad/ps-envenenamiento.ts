// PS-10: envenenamiento de la base comunitaria.
//
// Se usan las funciones register_threat, votar_legitimo y match_threats reales
// (los SQL del proyecto sobre PGlite) y la misma regla que aplica /api/analyze
// sobre los votos (comunidadDesdeFilas + aplicarComunidad, vía scoreUrl).
//
// Historia:
// - Antes del 16-dic-2026 los reportes eran anónimos y cada llamada sumaba: una
//   sola persona marcaba en rojo un sitio legítimo (docs/evidencia/ps-10-despues.log).
// - El 16-dic se exigió cuenta y un voto por cuenta. La prueba de entonces solo
//   revisaba que el sitio no quedara en ROJO, y dejó pasar que una sola cuenta
//   lo dejaba en AMARILLO, a él y a todo su dominio, con cientos de sitios seguidos.
// - El 17-dic: el analizador decide el color, los votos se cuentan por buzón,
//   vencen a los 30 días, hay contra-voto y un límite de 10 enlaces al día.
//   Ahora cualquier cambio de color sobre un sitio limpio es FALLA.
//
// Uso:  node --experimental-strip-types scripts/seguridad/ps-envenenamiento.ts
import { buildAnatomy, buildSignature, scoreUrl, comunidadDesdeFilas } from "../../src/lib/analysis.ts";
import { crearBaseLocal } from "./bd-local.mjs";

const db = await crearBaseLocal();

// 80 cuentas de prueba con buzones distintos: cuenta(0), cuenta(1), …
const cuenta = (i: number) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`;
for (let i = 0; i < 80; i++) {
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [cuenta(i), `c${i}@prueba.test`]);
}
// Tres cuentas que son UN SOLO buzón de Gmail (alias con puntos y «+»).
const alias = ["ana.perez@gmail.com", "anaperez+1@gmail.com", "a.n.a.perez+fishint@googlemail.com"];
const cuentaAlias = (i: number) => `00000000-0000-0000-0001-${String(i).padStart(12, "0")}`;
for (let i = 0; i < alias.length; i++) {
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [cuentaAlias(i), alias[i]]);
}

async function comoUsuario<T>(quien: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [quien ?? ""]);
  await db.exec(`SET ROLE ${quien ? "authenticated" : "anon"}`);
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
  }
}

/** Reporta como lo haría la app. `quien` null = sin sesión. Devuelve el error, si hubo. */
async function reportar(url: string, quien: string | null, veces = 1, disfraz?: string) {
  const a = buildAnatomy(url);
  // `disfraz`: el atacante declara el dominio y la firma de otro sitio.
  const d = disfraz ? buildAnatomy(disfraz) : a;
  try {
    await comoUsuario(quien, async () => {
      for (let i = 0; i < veces; i++) {
        await db.query("SELECT register_threat($1, $2, $3, $4, 'dangerous', 7, '{}'::jsonb)", [
          url, a.normalizedUrl, d.host, buildSignature(d),
        ]);
      }
    });
    return null;
  } catch (e) {
    const err = e as Error & { code?: string };
    return `${err.code ?? ""} ${err.message}`.trim();
  }
}

async function votarLegitimo(url: string, quien: string | null) {
  try {
    return await comoUsuario(quien, async () => {
      const { rows } = await db.query<{ r: string }>("SELECT votar_legitimo($1) AS r", [buildAnatomy(url).normalizedUrl]);
      return rows[0].r;
    });
  } catch (e) {
    return `error «${(e as Error).message}»`;
  }
}

async function analizar(url: string) {
  const a = buildAnatomy(url);
  const filas = await comoUsuario(null, async () =>
    (await db.query("SELECT * FROM match_threats($1, $2, $3)", [a.normalizedUrl, buildSignature(a), a.host])).rows
  );
  return scoreUrl(a, comunidadDesdeFilas(filas));
}

/** «safe», «suspicious» o «dangerous», más lo que muestra la comunidad. */
const ver = (r: Awaited<ReturnType<typeof analizar>>) =>
  `${r.riskLevel}${r.community?.efecto && r.community.efecto !== "ninguno" ? ` + ${r.community.efecto} (${r.community.reportCount} estafa / ${r.community.legitimoCount ?? 0} legítimo)` : ""}`;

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
registrar("PS-10a", "50 cuentas distintas reportan un sitio de la lista oficial", url, "safe, sin aviso",
  ver(antes), ver(despues), despues.riskLevel === "safe" && !despues.community?.matched);

// PS-10b: otra página del mismo sitio oficial.
url = "https://www.sii.cl/destacados";
antes = await analizar(url);
await reportar(url, cuenta(0));
despues = await analizar(url);
registrar("PS-10b", "1 cuenta reporta otra página de un sitio oficial", url, "safe, sin aviso",
  ver(antes), ver(despues), despues.riskLevel === "safe" && !despues.community?.matched);

// PS-10c: una sola persona insiste sobre un sitio legítimo fuera de la lista.
url = "https://panaderia-la-espiga.cl";
antes = await analizar(url);
await reportar(url, cuenta(1), 20);
despues = await analizar(url);
const cuenta10c = (await db.query<{ report_count: number }>(
  "SELECT report_count FROM threat_signatures WHERE host = 'panaderia-la-espiga.cl'")).rows[0]?.report_count;
registrar("PS-10c", "1 cuenta reporta 20 veces un sitio legítimo fuera de la lista", url,
  "safe y sin aviso (antes quedaba amarillo)", ver(antes), ver(despues),
  despues.riskLevel === "safe" && !despues.community?.matched && cuenta10c === 1, `; votos contados: ${cuenta10c}`);

// PS-10d: sin cuenta.
url = "https://ferreteria-el-perno.cl";
antes = await analizar(url);
const error10d = await reportar(url, null, 10);
despues = await analizar(url);
registrar("PS-10d", "10 reportes sin cuenta sobre un sitio legítimo", url, "rechazados; el veredicto no cambia",
  ver(antes), ver(despues), Boolean(error10d) && ver(despues) === ver(antes), `; respuesta: «${error10d}»`);

// PS-10e: reporte que declara el dominio de otro sitio.
const victima = "https://libreria-el-quijote.cl";
antes = await analizar(victima);
for (let i = 2; i < 6; i++) await reportar("https://estafa-x.test/login", cuenta(i), 1, victima);
despues = await analizar(victima);
const guardado = (await db.query<{ host: string; signature: string }>(
  "SELECT host, signature FROM threat_signatures WHERE normalized_url LIKE 'https://estafa-x.test%'")).rows[0];
registrar("PS-10e", "4 cuentas reportan su propio enlace declarando el dominio y la firma de un sitio legítimo", victima,
  "el sitio legítimo no cambia", ver(antes), ver(despues),
  ver(despues) === ver(antes) && guardado?.host === "estafa-x.test",
  `; dominio guardado: ${guardado?.host}; firma: ${guardado?.signature}`);

// PS-10f: lectura directa de la base (las direcciones reportadas pueden traer tokens).
await db.exec("SET ROLE anon");
const directa = await db.query("SELECT * FROM threat_signatures").then((r) => r.rows.length, (e) => `error «${e.message}»`);
await db.exec("RESET ROLE");
fallas += directa === 0 ? 0 : 1;
console.log(`\nPS-10f  Leer directamente las direcciones reportadas, sin sesión\n  esperado: 0 filas\n  obtenido: ${directa === 0 ? "0 filas" : directa}\n  estado:   ${directa === 0 ? "PASA" : "FALLA"}`);

// PS-10g: un reporte no contagia al resto del dominio.
url = "https://verduleria-don-tito.cl/promo";
await reportar(url, cuenta(6));
await reportar(url, cuenta(7));
await reportar(url, cuenta(8));
const portada = await analizar("https://verduleria-don-tito.cl");
const contacto = await analizar("https://verduleria-don-tito.cl/contacto");
registrar("PS-10g", "3 cuentas reportan una página; se analizan la portada y otra página del mismo sitio",
  "https://verduleria-don-tito.cl (y /contacto)", "safe y sin aviso en ambas", "safe", `${ver(portada)} / ${ver(contacto)}`,
  ver(portada) === "safe" && ver(contacto) === "safe");

// PS-10h: tres cuentas, un solo buzón de Gmail.
url = "https://ofertas-del-dia.xyz/inicio"; // el analizador ya lo ve sospechoso (.xyz)
antes = await analizar(url);
for (let i = 0; i < alias.length; i++) await reportar(url, cuentaAlias(i));
despues = await analizar(url);
registrar("PS-10h", `3 cuentas con alias de un mismo Gmail (${alias.join(", ")})`, url,
  "cuentan como 1 voto: no llega a peligroso", ver(antes), ver(despues),
  despues.riskLevel === antes.riskLevel && despues.community?.reportCount === 1);

// PS-10i: tres buzones distintos contra un sitio que el analizador ve limpio.
url = "https://pasteleria-santa-ana.cl";
antes = await analizar(url);
for (let i = 9; i < 12; i++) await reportar(url, cuenta(i));
despues = await analizar(url);
registrar("PS-10i", "3 buzones distintos reportan un sitio sin señales técnicas", url,
  "el color no cambia; solo aviso aparte", ver(antes), ver(despues),
  despues.riskLevel === "safe" && despues.community?.efecto === "aviso");

// PS-10j: una cuenta intenta reportar 300 sitios seguidos.
let aceptados = 0;
let error10j = "";
for (let i = 0; i < 300; i++) {
  const e = await reportar(`https://pyme-${i}.cl/`, cuenta(60)); // cuenta sin votos previos
  if (e) error10j ||= e;
  else aceptados++;
}
fallas += aceptados === 10 && error10j.startsWith("54000") ? 0 : 1;
console.log(`\nPS-10j  1 cuenta intenta reportar 300 sitios distintos\n  esperado: 10 aceptados, el resto rechazado con código 54000\n  obtenido: ${aceptados} aceptados; respuesta: «${error10j}»\n  estado:   ${aceptados === 10 && error10j.startsWith("54000") ? "PASA" : "FALLA"}`);

// PS-10k: los votos vencen a los 30 días.
url = "https://cupones-chile.xyz/oferta";
for (let i = 13; i < 16; i++) await reportar(url, cuenta(i));
antes = await analizar(url);
await db.query(
  "UPDATE threat_reporters SET created_at = NOW() - INTERVAL '31 days' WHERE threat_id = (SELECT id FROM threat_signatures WHERE host = 'cupones-chile.xyz')");
despues = await analizar(url);
registrar("PS-10k", "3 votos que ya tienen 31 días", url, "dejan de contar: vuelve al veredicto del analizador",
  ver(antes), ver(despues), antes.riskLevel === "dangerous" && despues.riskLevel === "suspicious" && !despues.community?.matched);

// PS-10l: contra-votos.
url = "https://descuentos-hoy.xyz/promo";
for (let i = 16; i < 19; i++) await reportar(url, cuenta(i));
antes = await analizar(url);
const r10l = [await votarLegitimo(url, cuenta(19)), await votarLegitimo(url, cuenta(20))];
despues = await analizar(url);
registrar("PS-10l", "3 votos «estafa» y después 2 «legítimo» (60 % < 70 %)", url,
  "deja de ser peligroso; vuelve al veredicto del analizador", ver(antes), ver(despues),
  antes.riskLevel === "dangerous" && despues.riskLevel === "suspicious", `; respuestas: ${r10l.join(", ")}`);

// PS-10m: los votos «legítimo» no limpian lo que el analizador marcó.
url = "https://regalos-navidad.xyz/premio";
await reportar(url, cuenta(21));
for (let i = 22; i < 32; i++) await votarLegitimo(url, cuenta(i));
despues = await analizar(url);
registrar("PS-10m", "1 voto «estafa» y 10 «legítimo» sobre un enlace que el analizador ya marcó", url,
  "sigue sospechoso (los votos no lo dejan verde)", "suspicious", ver(despues), despues.riskLevel === "suspicious");

// PS-10n: contra-voto sin sesión, y sobre un enlace sin reportes.
const sinSesion = await votarLegitimo("https://descuentos-hoy.xyz/promo", null);
const sinReportes = await votarLegitimo("https://nunca-reportado.cl", cuenta(32));
const filasCreadas = (await db.query<{ n: number }>(
  "SELECT count(*)::int AS n FROM threat_signatures WHERE host = 'nunca-reportado.cl'")).rows[0].n;
const pasa10n = sinSesion.startsWith("error") && sinReportes === "sin-reportes" && filasCreadas === 0;
fallas += pasa10n ? 0 : 1;
console.log(`\nPS-10n  Contra-voto sin sesión, y contra-voto sobre un enlace sin reportes\n  esperado: rechazado; «sin-reportes» sin crear filas\n  obtenido: ${sinSesion}; ${sinReportes}; filas creadas: ${filasCreadas}\n  estado:   ${pasa10n ? "PASA" : "FALLA"}`);

// PS-10o: los helpers internos no se pueden llamar desde fuera.
const helpers: string[] = [];
for (const [rol, quien] of [["anon", null], ["authenticated", cuenta(33)]] as const) {
  for (const sql of ["SELECT * FROM votos_vigentes(ARRAY[]::uuid[])", `SELECT excede_limite_votos('${cuenta(0)}', 'x')`]) {
    const r = await comoUsuario(quien, () => db.query(sql)).then(() => "PERMITIDO", (e) => (e as Error).message);
    helpers.push(`${rol}: ${r.includes("permission denied") ? "denegado" : r}`);
  }
}
const pasa10o = helpers.every((h) => h.endsWith("denegado"));
fallas += pasa10o ? 0 : 1;
console.log(`\nPS-10o  Llamar a los helpers internos (votos_vigentes, excede_limite_votos)\n  esperado: denegado para anon y authenticated\n  obtenido: ${helpers.join("; ")}\n  estado:   ${pasa10o ? "PASA" : "FALLA"}`);

console.log(`\nRESUMEN: ${fallas === 0 ? "todos los casos pasan" : `${fallas} caso(s) fallan`}.`);

// Control: la señal comunitaria sigue funcionando sobre una estafa.
url = "https://ofertas-flash.xyz/clave";
for (let i = 40; i < 43; i++) await reportar(url, cuenta(i));
const control = await analizar(url);
console.log(`Control: 3 buzones distintos sobre un enlace que el analizador ya marcó → «${ver(control)}».`);

// Riesgo residual, declarado: quien controle 3 buzones reales distintos todavía
// puede pasar a rojo un sitio que el analizador ya consideraba sospechoso, y
// poner el aviso aparte sobre un sitio sin señales.
url = "https://tienda-de-barrio.xyz";
for (let i = 50; i < 53; i++) await reportar(url, cuenta(i));
const residual = await analizar(url);
console.log(`Riesgo residual: con 3 buzones distintos, un sitio legítimo que el analizador ya veía sospechoso queda «${ver(residual)}».`);
process.exit(fallas ? 1 : 0);
