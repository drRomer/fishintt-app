"""Métricas de la muestra chilena del CSIRT (ver PROTOCOLO.md), con intervalos de Wilson al 95 %.

Lee resultados-sin.jsonl (capas 1 y 2) y, si existe, resultados-con.jsonl (capa 3).
"""
import collections
import json
import math
import pathlib
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")

DIR = pathlib.Path(__file__).parent


def leer(nombre):
    p = DIR / nombre
    if not p.exists():
        return {}
    filas = [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines() if l.strip()]
    return {f["n"]: f for f in filas if "error" not in f}


MUESTRA = {m["n"]: m for m in map(json.loads, (DIR / "muestra.jsonl").read_text(encoding="utf-8").splitlines())}
SIN = leer("resultados-sin.jsonl")
CON = leer("resultados-con.jsonl")


def wilson(k, n, z=1.96):
    if n == 0:
        return float("nan"), float("nan")
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0, c - h), min(1, c + h)


def tasa(nombre, k, n, meta=""):
    if n == 0:
        print(f"  {nombre:34} sin casos")
        return
    lo, hi = wilson(k, n)
    print(f"  {nombre:34} {100*k/n:5.1f} %  ({k}/{n})  IC95 [{100*lo:.1f} – {100*hi:.1f}]  {meta}")


def host(url):
    u = url.replace("[.]", ".").replace("hxxp", "http")
    m = re.match(r"^[a-zA-Z]+://([^/?#:]+)", u)
    return (m.group(1) if m else "").lower()


def alojamiento(url):
    partes = host(url).split(".")
    # «algo.cl» o «algo.com» = dominio propio; más niveles = subdominio de otro (plataforma, hosting).
    segundo_nivel = {"com.br", "com.ar", "com.mx", "co.uk", "com.co", "com.pe", "gob.cl"}
    base = ".".join(partes[-3:]) if ".".join(partes[-2:]) in segundo_nivel else ".".join(partes[-2:])
    return "dominio propio" if host(url) in (base, "www." + base) else "subdominio de otro"


print(f"Muestra: {len(MUESTRA)} enlaces de alertas del CSIRT")
print(f"Fase sin listas: {len(SIN)} analizados | fase con listas: {len(CON)} analizados")

# --- Capa 1: reglas locales, sobre TODOS (solo miran el texto del enlace) ---
todos = [n for n in MUESTRA if n in SIN]
print("\n1. Reglas locales (sin red), sobre todos los enlaces, vivos o caídos")
tasa("Exhaustividad", sum(SIN[n]["local"] != "safe" for n in todos), len(todos), "meta ≥ 85 %")
tasa("  …en rojo", sum(SIN[n]["local"] == "dangerous" for n in todos), len(todos))

# --- Capa 2: motor propio, sobre los vivos al analizarlos ---
vivos2 = [n for n in todos if SIN[n].get("resuelve") is not False]
print(f"\nVivos al analizarlos (fase sin listas): {len(vivos2)} de {len(todos)}")
print("\n2. Motor propio completo (sin Safe Browsing ni VirusTotal), sobre los vivos")
tasa("Exhaustividad", sum(SIN[n]["sinListas"] != "safe" for n in vivos2), len(vivos2), "meta ≥ 85 %")
tasa("  …en rojo", sum(SIN[n]["sinListas"] == "dangerous" for n in vivos2), len(vivos2))
tasa("Reglas locales, mismos vivos", sum(SIN[n]["local"] != "safe" for n in vivos2), len(vivos2))

# Dependencia de las señales que se volvieron corroborantes el 17-dic.
solo_debiles = [
    n for n in vivos2
    if SIN[n]["local"] == "safe" and SIN[n]["sinListas"] != "safe"
    and all("certificado" in r for r in SIN[n]["razones"] if not r.startswith("Sin señales"))
]
print(f"  Detecciones que dependían solo del certificado: {len(solo_debiles)}")

# --- Capa 3: sistema completo ---
if CON:
    vivos3 = [n for n in MUESTRA if n in CON and CON[n].get("resuelve") is not False]
    print("\n3. Sistema completo (como en producción), sobre los vivos")
    tasa("Exhaustividad", sum(CON[n]["conListas"] != "safe" for n in vivos3), len(vivos3), "meta ≥ 85 %")
    desconocidas = [n for n in vivos3 if not CON[n]["safeBrowsing"] and CON[n]["vtMaliciosos"] == 0]
    print("\nAPORTE SOBRE LAS LISTAS: vivas que ni Safe Browsing ni VirusTotal marcaban")
    print(f"  {len(desconocidas)} de {len(vivos3)}")
    tasa("Detectadas por el motor propio", sum(n in SIN and SIN[n]["sinListas"] != "safe" for n in desconocidas), len(desconocidas))
    tasa("Detectadas por reglas locales", sum(n in SIN and SIN[n]["local"] != "safe" for n in desconocidas), len(desconocidas))
else:
    print("\n3. Sistema completo: pendiente (necesita la cuota de VirusTotal)")

# --- Desgloses de la capa 1 (todos) y 2 (vivos) ---
def desglose(titulo, clave):
    print(f"\n{titulo}")
    grupos = collections.defaultdict(list)
    for n in todos:
        grupos[clave(n)].append(n)
    for g, ns in sorted(grupos.items(), key=lambda x: -len(x[1])):
        k1 = sum(SIN[n]["local"] != "safe" for n in ns)
        vs = [n for n in ns if n in vivos2]
        k2 = sum(SIN[n]["sinListas"] != "safe" for n in vs)
        print(f"  {g[:34]:34} reglas {k1:3}/{len(ns):<3}   motor (vivos) {k2:3}/{len(vs):<3}")

desglose("POR INSTITUCIÓN SUPLANTADA", lambda n: MUESTRA[n]["institucion"])
desglose("POR TIPO DE INDICADOR", lambda n: MUESTRA[n]["comentario"] or "(sin comentario)")
desglose("POR ALOJAMIENTO", lambda n: alojamiento(MUESTRA[n]["url"]))

print("\nNO DETECTADAS POR LAS REGLAS LOCALES (revisar a mano cada una):")
for n in todos:
    if SIN[n]["local"] == "safe":
        vivo = "vivo " if n in vivos2 else "caído"
        motor = SIN[n]["sinListas"] if n in vivos2 else "-"
        print(f"  {n:3} {vivo} motor={motor:10} {MUESTRA[n]['institucion'][:22]:22} {MUESTRA[n]['url']}")

# --- Muestra histórica (aporte del usuario; solo capa 1) ---
HM = DIR / "muestra-historica.jsonl"
HR = leer("resultados-historica.jsonl")
if HM.exists() and HR:
    H = {m["n"]: m for m in map(json.loads, HM.read_text(encoding="utf-8").splitlines())}
    ns = [n for n in H if n in HR]
    print("\n" + "=" * 78)
    print(f"MUESTRA HISTÓRICA (listado del usuario, 2019–2026; capa 1, reglas locales): {len(ns)} enlaces")
    tasa("Exhaustividad, todas", sum(HR[n]["local"] != "safe" for n in ns), len(ns), "meta ≥ 85 %")
    tasa("  …en rojo", sum(HR[n]["local"] == "dangerous" for n in ns), len(ns))

    def grupo(titulo, clave, minimo=1):
        print(f"\n  {titulo}")
        g = collections.defaultdict(list)
        for n in ns:
            g[clave(H[n])].append(n)
        for k, v in sorted(g.items(), key=lambda x: -len(x[1])):
            if len(v) >= minimo:
                tasa("  " + (k or "(vacío)")[:30], sum(HR[n]["local"] != "safe" for n in v), len(v))

    grupo("Por categoría", lambda m: m["categoria"])
    grupo("Por año", lambda m: m["anio"] or "?")
    grupo("Por fuente", lambda m: m["fuente"])
    grupo("Plataforma legítima (acortador, hosting) vs dominio propio", lambda m: "plataforma legítima" if m["servicioLegitimo"] else "dominio propio")
    grupo("Por entidad suplantada (≥ 8 casos)", lambda m: m["entidad"], minimo=8)
