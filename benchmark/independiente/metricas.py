"""Métricas e intervalos de Wilson de la evaluación independiente."""
import collections
import json
import math
import pathlib

F = [json.loads(l) for l in (pathlib.Path(__file__).parent / "resultados.jsonl").read_text(encoding="utf-8").splitlines()]


def wilson(k, n, z=1.96):
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0, c - h), min(1, c + h)


def linea(nombre, k, n):
    lo, hi = wilson(k, n)
    print(f"  {nombre:24} {100*k/n:5.1f} %  ({k}/{n})  IC95 [{100*lo:.1f} – {100*hi:.1f}]")


def informe(titulo, campo):
    vp = sum(f["fraude"] and f[campo] != "safe" for f in F)
    fn = sum(f["fraude"] and f[campo] == "safe" for f in F)
    fp = sum(not f["fraude"] and f[campo] != "safe" for f in F)
    vn = sum(not f["fraude"] and f[campo] == "safe" for f in F)
    print(f"\n{titulo}: VP {vp}  FN {fn}  FP {fp}  VN {vn}")
    linea("Exhaustividad", vp, vp + fn)
    linea("Tasa de falsos positivos", fp, fp + vn)
    linea("Precisión", vp, vp + fp)
    linea("Especificidad", vn, vn + fp)
    linea("Exactitud", vp + vn, len(F))
    print(f"  {'F1':24} {100*2*vp/(2*vp+fp+fn):5.1f} %")


print("casos:", len(F), "| con error:", sum("veredicto" not in f for f in F))
informe("SISTEMA DESPLEGADO", "veredicto")
informe("SOLO REGLAS LOCALES (sin red)", "local")

fraudes = [f for f in F if f["fraude"]]
print("\nfraudes por veredicto:", dict(collections.Counter(f["veredicto"] for f in fraudes)))
for nombre, patron in [("VirusTotal", "VirusTotal"), ("Safe Browsing", "Safe Browsing"), ("no existe", "no existe"),
                       ("antigüedad", "registrado"), ("comunidad", "comunidad"), ("alojamiento gratuito", "plataforma gratuita")]:
    a = sum(any(patron.lower() in r.lower() for r in f["razones"]) for f in fraudes)
    b = sum(any(patron.lower() in r.lower() for r in f["razones"]) for f in F if not f["fraude"])
    print(f"  señal «{nombre}»: {a} fraudes, {b} legítimos")
print("fraudes cuyo dominio no resolvía:", sum(f.get("resuelve") is False for f in fraudes))
print("\nFALSOS NEGATIVOS:")
for f in fraudes:
    if f["veredicto"] == "safe":
        print("  ", f["url"][:95])
print("FALSOS POSITIVOS:")
for f in F:
    if not f["fraude"] and f["veredicto"] != "safe":
        print("  ", f["url"], "|", f["veredicto"], "|", "; ".join(f["razones"])[:200])
