// Arma el conjunto independiente ANTES de analizar nada. Se ejecuta una vez.
//
// Phishing: muestra al azar (semilla fija) del feed público de OpenPhish, un
// enlace por host. Legítimos: sitios chilenos que no están en los conjuntos de
// afinamiento/validación ni en la lista oficial del motor, y cuyo DNS resuelve.
// Los enlaces de phishing se guardan neutralizados (hxxp, [.]).
//
// Uso: node --experimental-strip-types benchmark/independiente/preparar.ts <feed.txt>
import { readFileSync, writeFileSync } from "node:fs";
import dns from "node:dns/promises";
import { buildAnatomy } from "../../src/lib/analysis.ts";

const SEMILLA = 20261208;
let estado = SEMILLA;
const azar = () => (estado = (estado * 48271) % 2147483647) / 2147483647;
const barajar = <T>(l: T[]) => {
  const c = [...l];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
};

const previos = ["dataset.ts", "holdout.ts"]
  .map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8"))
  .join("\n")
  .toLowerCase();

const feed = readFileSync(process.argv[2], "utf8").split("\n").map((l) => l.trim()).filter((l) => /^https?:\/\//i.test(l));
const porHost = new Map<string, string>();
for (const u of barajar(feed)) {
  const host = new URL(u).hostname;
  if (!porHost.has(host) && !previos.includes(host)) porHost.set(host, u);
}
const phishing = [...porHost.values()].slice(0, 50);

const candidatos = `munistgo.cl providencia.cl lascondes.cl maipu.cl nunoa.cl vinadelmarchile.cl concepcion.cl temuco.cl laserena.cl puertomontt.cl
umayor.cl uchile.cl uc.cl usach.cl udec.cl uach.cl utem.cl udp.cl uai.cl unab.cl inacap.cl duoc.cl
clinicaalemana.cl clinicalascondes.cl redsalud.cl achs.cl mutual.cl cruzverde.cl salcobrand.cl farmaciasahumada.cl integramedica.cl incancer.cl
aguasandinas.cl cge.cl metrogas.cl wom.cl gtd.cl esval.cl essbio.cl sodimac.cl lider.cl jumbo.cl pcfactory.cl abc.cl hites.com lapolar.cl easy.cl
turbus.cl pullmanbus.cl efe.cl metro.cl starken.cl blue.cl biobiochile.cl cooperativa.cl emol.com latercera.com tvn.cl bcn.cl junaeb.cl junji.gob.cl
senama.gob.cl sernac.cl coopeuch.cl afpcapital.cl cuprum.cl consorcio.cl bice.cl
uandes.cl uss.cl ucentral.cl ucsc.cl ucn.cl pucv.cl ubiobio.cl clinicadavila.cl clinicasantamaria.cl saesa.cl frontel.cl copec.cl skyairline.com rancagua.cl talca.cl valdivia.cl`.split(/\s+/);
const rutas = ["", "/contacto", "", "/servicios", "", "/noticias", "", "/admision", "", "/pagos-en-linea"];

const legitimos: string[] = [];
for (const d of barajar(candidatos)) {
  if (legitimos.length === 50) break;
  if (previos.includes(d) || buildAnatomy(`https://www.${d}`).isOfficialDomain) continue;
  try {
    await dns.lookup(`www.${d}`);
  } catch {
    continue;
  }
  legitimos.push(`https://www.${d}${rutas[legitimos.length % rutas.length]}`);
}

const neutralizar = (u: string) => u.replace(/^http/i, "hxxp").replace(/\./g, "[.]");
writeFileSync(new URL("phishing.txt", import.meta.url), phishing.map(neutralizar).join("\n") + "\n");
writeFileSync(new URL("legitimos.txt", import.meta.url), legitimos.join("\n") + "\n");
console.log(`semilla ${SEMILLA} | feed ${feed.length} enlaces | phishing ${phishing.length} | legítimos ${legitimos.length}`);
const libres = phishing.filter((u) => /\.(dev|app|io)$|github\.io|vercel\.app|netlify|web\.app/.test(new URL(u).hostname)).length;
console.log(`phishing en dominios de alojamiento (.dev/.app/.io y similares): ${libres}`);
