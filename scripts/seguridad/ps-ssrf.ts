// PS-09 (complemento): clasificación de direcciones por el filtro anti-SSRF.
//
// Uso:  node --experimental-strip-types scripts/seguridad/ps-ssrf.ts
import { esIpPublica } from "../../src/lib/server/red-segura.ts";

const privadas = [
  "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
  "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254",
];
const publicas = ["8.8.8.8", "1.1.1.1", "200.14.80.1", "2606:4700:4700::1111"];

let fallas = 0;
console.log("Filtro de direcciones — " + new Date().toISOString());
for (const [lista, esperado] of [[privadas, false], [publicas, true]] as const) {
  for (const ip of lista) {
    const ok = esIpPublica(ip) === esperado;
    if (!ok) fallas++;
    console.log(`  ${ok ? "PASA " : "FALLA"} ${ip.padEnd(26)} ${esIpPublica(ip) ? "permitida" : "bloqueada"}`);
  }
}
console.log(`RESUMEN: ${privadas.length + publicas.length - fallas} de ${privadas.length + publicas.length} direcciones bien clasificadas.`);
process.exit(fallas ? 1 : 0);
