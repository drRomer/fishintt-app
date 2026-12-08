// Conexiones salientes hacia direcciones que eligió el usuario.
//
// El analizador sigue redirecciones y abre handshakes TLS contra el enlace que
// le pegan. Sin filtro, un enlace a 127.0.0.1 o a la red interna del proveedor
// hacía que nuestro propio servidor lo consultara (SSRF). Usa node:net, así que
// solo puede importarse desde la API route.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const BLOQUEADAS = new net.BlockList();
const V4: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];
const V6: [string, number][] = [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["2001:db8::", 32],
  ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
];
for (const [ip, bits] of V4) BLOQUEADAS.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of V6) BLOQUEADAS.addSubnet(ip, bits, "ipv6");

export function esIpPublica(ip: string): boolean {
  const familia = net.isIP(ip);
  if (!familia) return false;
  return !BLOQUEADAS.check(ip, familia === 4 ? "ipv4" : "ipv6");
}

// Resolución que rechaza el nombre si CUALQUIERA de sus direcciones es privada.
// Se pasa como `lookup` a la conexión misma, de modo que la dirección validada
// es la que se usa: no queda ventana para cambiar el DNS entre ambas cosas.
export const lookupPublico: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, direcciones) => {
    if (err) return callback(err, "", 0);
    if (!direcciones.length || direcciones.some((d) => !esIpPublica(d.address))) {
      return callback(new Error("Destino no público"), "", 0);
    }
    if (options.all) return (callback as any)(null, direcciones);
    callback(null, direcciones[0].address, direcciones[0].family);
  });
};

/** Petición HEAD sin seguir redirecciones, solo hacia direcciones públicas. */
export function headSeguro(
  url: string,
  timeoutMs: number
): Promise<{ status: number; location: string | null }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return reject(new Error("Protocolo no permitido"));
    }
    const host = u.hostname.replace(/^\[|\]$/g, "");
    // Con una IP literal no se llama a `lookup`: hay que revisarla aquí.
    if (net.isIP(host) && !esIpPublica(host)) return reject(new Error("Destino no público"));

    const cliente = u.protocol === "https:" ? https : http;
    const req = cliente.request(
      u,
      {
        method: "HEAD",
        agent: false,
        lookup: lookupPublico,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; FishintBot/1.0)" },
      },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, location: res.headers.location ?? null });
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error("Tiempo agotado")));
    req.on("error", reject);
    req.end();
  });
}
