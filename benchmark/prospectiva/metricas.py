"""Métricas de la evaluación prospectiva (ver PROTOCOLO.md), con intervalos de Wilson al 95 %."""
import json
import math
import pathlib
import sys

# La consola de Windows no es UTF-8 por omisión.
sys.stdout.reconfigure(encoding="utf-8")

DIR = pathlib.Path(__file__).parent
MUESTRA = {m["n"]: m for m in map(json.loads, (DIR / "muestra.jsonl").read_text(encoding="utf-8").splitlines())}
R = [json.loads(l) for l in (DIR / "resultados.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
OK = [r for r in R if "error" not in r]

CAPAS = [("local", "1. Reglas locales (sin red)"),
         ("sinListas", "2. Motor propio completo (sin Safe Browsing ni VirusTotal)"),
         ("conListas", "3. Sistema completo (como en producción)")]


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
        print(f"  {nombre:28} sin casos")
        return
    lo, hi = wilson(k, n)
    print(f"  {nombre:28} {100*k/n:5.1f} %  ({k}/{n})  IC95 [{100*lo:.1f} – {100*hi:.1f}]  {meta}")


def marcado(r, capa):
    return r[capa] != "safe"


fraudes = [r for r in OK if r["fraude"]]
vivos = [r for r in fraudes if r.get("resuelve") is not False]
muertos = [r for r in fraudes if r.get("resuelve") is False]
legitimos = [r for r in OK if not r["fraude"]]

print(f"Casos: {len(R)} | con error: {len(R) - len(OK)}")
print(f"Estafas: {len(fraudes)} ({len(vivos)} con dominio vivo, {len(muertos)} ya caídas: se informan aparte)")
print(f"Legítimos: {len(legitimos)}")

for capa, titulo in CAPAS:
    vp = sum(marcado(r, capa) for r in vivos)
    fp = sum(marcado(r, capa) for r in legitimos)
    print(f"\n{titulo}")
    tasa("Exhaustividad (vivas)", vp, len(vivos), "meta ≥ 85 %")
    tasa("Falsos positivos", fp, len(legitimos), "meta ≤ 10 %")
    if vp + fp:
        tasa("Precisión", vp, vp + fp)
    tasa("Exhaustividad (todas)", sum(marcado(r, capa) for r in fraudes), len(fraudes))

desconocidas = [r for r in vivos if r.get("vtMaliciosos", 0) == 0 and not r.get("safeBrowsing")]
print("\nAPORTE SOBRE LAS LISTAS: estafas vivas que ni Safe Browsing ni VirusTotal marcaban al analizarlas")
print(f"  {len(desconocidas)} de {len(vivos)} estafas vivas")
tasa("Detectadas por el motor propio", sum(marcado(r, "sinListas") for r in desconocidas), len(desconocidas))
tasa("Detectadas por reglas locales", sum(marcado(r, "local") for r in desconocidas), len(desconocidas))

chilenas = [r for r in vivos if MUESTRA[r["n"]].get("chile")]
print("\nESTAFAS CHILENAS (.cl o marca chilena)")
for capa, titulo in CAPAS:
    tasa(titulo.split(" (")[0], sum(marcado(r, capa) for r in chilenas), len(chilenas))

print("\nFALSOS POSITIVOS POR TAMAÑO DEL SITIO (rango Tranco), sistema completo")
for nombre, lo, hi in [("≤ 10 000", 0, 10_000), ("10 001 – 100 000", 10_001, 100_000), ("> 100 000", 100_001, 10**9)]:
    grupo = [r for r in legitimos if lo <= MUESTRA[r["n"]].get("rango", 0) <= hi]
    tasa(nombre, sum(marcado(r, "conListas") for r in grupo), len(grupo))

print("\nFALSOS POSITIVOS (revisar a mano cada uno):")
for r in legitimos:
    if marcado(r, "conListas") or marcado(r, "sinListas"):
        print(f"  {MUESTRA[r['n']]['url']} | {r['local']}/{r['sinListas']}/{r['conListas']} | {'; '.join(r['razones'])[:160]}")
print("\nFALSOS NEGATIVOS del sistema completo (estafas vivas que quedaron sin señales):")
for r in vivos:
    if not marcado(r, "conListas"):
        print(f"  {MUESTRA[r['n']]['url'][:100]}")
