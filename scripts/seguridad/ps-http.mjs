// PS-09 y pruebas complementarias PS-11 a PS-13, por HTTP.
//
// PS-09 levanta un "servicio interno" falso en 127.0.0.1 y pide analizar su
// dirección: si el servidor de la aplicación llega a tocarlo, hay SSRF. Solo
// tiene sentido con la aplicación corriendo en la misma máquina.
//
// Uso:  node scripts/seguridad/ps-http.mjs [http://localhost:3000]
import { createServer } from "node:http";

const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const local = /localhost|127\.0\.0\.1/.test(BASE);
let fallas = 0;

function registrar(id, caso, esperado, obtenido, pasa) {
  if (!pasa) fallas++;
  console.log(`\n${id}  ${caso}\n  esperado: ${esperado}\n  obtenido: ${obtenido}\n  estado:   ${pasa ? "PASA" : "FALLA"}`);
}
const analizar = (cuerpo) =>
  fetch(`${BASE}/api/analyze`, { method: "POST", headers: { "Content-Type": "application/json" }, body: cuerpo });

console.log(`Pruebas por HTTP contra ${BASE} — ${new Date().toISOString()}`);

if (local) {
  const tocadas = [];
  const interno = createServer((req, res) => {
    tocadas.push(`${req.method} ${req.url}`);
    res.end("secreto interno");
  });
  await new Promise((r) => interno.listen(0, "127.0.0.1", r));
  const puerto = interno.address().port;
  for (const url of [`http://127.0.0.1:${puerto}/por-ip`, `http://localhost:${puerto}/por-nombre`]) {
    await (await analizar(JSON.stringify({ url }))).text();
  }
  interno.close();
  registrar("PS-09", "Analizar enlaces que apuntan a la red interna", "0 peticiones llegan al servicio interno",
    `${tocadas.length} petición(es)${tocadas.length ? ": " + tocadas.join(", ") : ""}`, tocadas.length === 0);
}

// Entradas inválidas. Ninguna debe provocar error 500 ni exponer trazas.
const entradas = [
  ["cuerpo vacío", "{}", [400]],
  ["cadena en blanco", JSON.stringify({ url: "   " }), [400]],
  ["JSON roto", "{url:", [400]],
  ["tipo incorrecto", JSON.stringify({ url: 123 }), [400]],
  ["enlace de 5.000 caracteres", JSON.stringify({ url: "https://a.cl/" + "x".repeat(5000) }), [400]],
];
const detalle = [];
let ok = true;
for (const [nombre, cuerpo, aceptados] of entradas) {
  const r = await analizar(cuerpo);
  const texto = await r.text();
  if (!aceptados.includes(r.status) || /\bat .+\.(ts|js):\d+/.test(texto)) ok = false;
  detalle.push(`${nombre}: HTTP ${r.status}`);
}
registrar("PS-11", "Entradas inválidas en la API", "HTTP 400, sin trazas internas", "\n    " + detalle.join("\n    "), ok);

const home = await fetch(BASE + "/");
const exigidas = ["x-content-type-options", "x-frame-options", "referrer-policy", "content-security-policy", "permissions-policy"];
const faltan = exigidas.filter((h) => !home.headers.get(h));
registrar("PS-12", "Cabeceras de seguridad", "las cinco presentes", faltan.length ? `faltan: ${faltan.join(", ")}` : "las cinco presentes", faltan.length === 0);

// Ráfaga con cuerpo vacío: no consume cuota de los servicios externos.
const codigos = {};
for (let i = 0; i < 50; i++) {
  const r = await analizar("{}");
  await r.text();
  codigos[r.status] = (codigos[r.status] ?? 0) + 1;
}
registrar("PS-13", "Ráfaga de 50 solicitudes a la API", "aparece HTTP 429",
  Object.entries(codigos).map(([c, n]) => `${n}×${c}`).join(", "), Boolean(codigos[429]));

console.log(`\nRESUMEN: ${fallas === 0 ? "todas las pruebas pasan" : fallas + " prueba(s) fallan"}.`);
process.exit(fallas ? 1 : 0);
