"""9.3.7 recalculado desde las respuestas del formulario (N = 8).

Las respuestas en crudo no se guardan en el repositorio.

Uso:  python scripts/piloto_resultados.py "salida.docx"
"""
import pathlib
import sys

from docx import Document
from docx.shared import Pt

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from md2docx import aplicar_formato, nota, runs  # noqa: E402


def p(doc, texto):
    runs(doc.add_paragraph(), texto)


def tabla(doc, titulo, filas, pie="Fuente: Elaboración propia."):
    p(doc, f"**Tabla.** {titulo}")
    t = doc.add_table(rows=len(filas), cols=len(filas[0]))
    t.style = "Table Grid"
    for i, fila in enumerate(filas):
        for j, celda in enumerate(fila):
            par = t.cell(i, j).paragraphs[0]
            runs(par, celda)
            for r in par.runs:
                r.font.size = Pt(10)
                if i == 0:
                    r.bold = True
    p(doc, pie)


ITEMS = [
    ("URL claveunica-gob-cl.vercel.app/login", "Sospechoso", 5, 6),
    ("Correo de boleta Enel (enel.cl)", "Seguro", 4, 4),
    ("SMS «Bono Invierno» con bit.ly", "Sospechoso", 8, 8),
    ("URL chileatiende.gob.cl/fichas/…", "Seguro", 6, 6),
    ("Correo falso de Netflix (netflx-pagos.com)", "Sospechoso", 6, 8),
    ("SMS de Banco de Chile (bancochile.cl)", "Seguro", 3, 3),
    ("URL www.sii.cl.devolucion-renta.com", "Sospechoso", 6, 7),
    ("URL sii.cl/destacados/renta/…", "Seguro", 8, 7),
    ("SMS falso de CorreosChile (correos-entrega-cl.info)", "Sospechoso", 5, 8),
    ("URL fonasa.cl/sites/…", "Seguro", 7, 7),
    ("SMS falso de BancoEstado (bancoestado-seguridad-cl.com)", "Sospechoso", 6, 8),
    ("SMS de Servel (servel.cl)", "Seguro", 5, 6),
]


def main():
    doc = Document()
    aplicar_formato(doc)
    doc.add_heading("9.3.7 Validación con usuarios (usabilidad y Coeficiente de Resiliencia Digital)", level=3)
    nota(doc, "Reemplaza TODO el 9.3.7 actual, incluidas las Tablas 42-B y 42-C. Calculado con las "
              "8 respuestas del formulario.")
    p(doc, "Se realizó un piloto exploratorio con N = 8 personas, mediante muestreo no probabilístico "
           "y por conveniencia, el 3 de diciembre de 2026 en un centro de salud familiar. Participaron "
           "trabajadores del entorno laboral de un integrante del equipo. Cada persona clasificó doce "
           "comunicaciones como «Seguro» o «Sospechoso», usó la plataforma, volvió a clasificar las "
           "mismas doce y respondió la escala de usabilidad, todo en un único formulario (Anexo N° 4). "
           "No se registraron edades ni se obtuvo consentimiento informado por escrito.")
    tabla(doc, "Acierto en la clasificación antes y después del uso (N = 8)", [
        ["Indicador", "Antes", "Después", "Variación (IC 95 %)"],
        ["Acierto global, media (DE)", "71,9 % (17,2)", "81,2 % (20,3)", "+9,4 pp (−11,5 a 30,3)"],
        ["Acierto global, mediana", "75,0 %", "87,5 %", "—"],
        ["Amenazas detectadas (6 ítems)", "75,0 % (33,3)", "93,8 % (12,4)", "+18,8 pp (−6,4 a 43,9)"],
        ["Legítimas reconocidas (6 ítems)", "68,8 % (16,5)", "68,8 % (36,1)", "0,0 pp (−22,3 a 22,3)"],
        ["Fraudes no detectados (de 48)", "12", "3", "−9"],
        ["Legítimas marcadas sospechosas (de 48)", "15", "15", "0"],
    ], "Fuente: Elaboración propia. pp = puntos porcentuales; DE = desviación estándar; intervalo t "
       "de Student sobre las diferencias pareadas.")
    p(doc, "La diferencia pareada del acierto global no fue estadísticamente distinguible de cero "
           "(t pareada, gl = 7, p = 0,32; Wilcoxon, p = 0,53; d = 0,38). Cuatro personas mejoraron, "
           "dos se mantuvieron y dos empeoraron. Los fraudes no detectados bajaron de 12 a 3, sin "
           "alcanzar significancia (p = 0,12), y no hubo cambio en el reconocimiento de las "
           "comunicaciones legítimas. Con esta muestra no es posible afirmar que la plataforma mejore "
           "la clasificación ni que no la mejore.")
    tabla(doc, "Aciertos por ítem (de 8 participantes)",
          [["N°", "Ítem", "Clasificación correcta", "Antes", "Después"]]
          + [[str(i), n, c, str(a), str(b)] for i, (n, c, a, b) in enumerate(ITEMS, 1)])
    p(doc, "El criterio de 3.2.4 para el componente de Conocimiento (ΔC ≥ 15 puntos porcentuales) no "
           "se cumple: la variación observada fue de 9,4 puntos. El ascenso de nivel del CRD no pudo "
           "evaluarse, porque no se registró el componente de Uso; como referencia, 4 de 8 personas "
           "(50 %; IC de Wilson 22 % a 78 %) mejoraron su acierto, bajo el 60 % comprometido.")
    p(doc, "**Usabilidad.** El puntaje SUS medio fue de 67,3 (mediana 67,5; DE 17,2; IC 95 %: 52,9 a "
           "81,7), 0,7 puntos bajo el umbral de 68. Dos participantes puntuaron 68 o más (ambos sobre "
           "80), cuatro entre 50 y 67,9 y dos bajo 50. Una persona marcó dos opciones (4 y 5) en la "
           "afirmación S9, que se consideró como 4,5. Las afirmaciones positivas mejor valoradas "
           "fueron la rapidez para aprender a usarla (S7: 4,0 de 5) y la sensación de seguridad (S9: "
           "3,9); la peor fue la facilidad de uso (S3: 2,5).")
    p(doc, "El diseño no tuvo grupo de comparación, repitió los mismos ítems y permitía volver atrás "
           "dentro del formulario, de modo que ninguna variación puede atribuirse causalmente a la "
           "plataforma.")

    doc.add_page_break()
    doc.add_heading("Frases que cambian en otras partes", level=3)
    nota(doc, "Tabla de criterios (12.3, Tabla 51):")
    tabla(doc, "Criterios relativos a usuarios", [
        ["Criterio", "Estado"],
        ["Variación del conocimiento ≥ 15 pp", "No se cumple: +9,4 pp (IC 95 %: −11,5 a 30,3)"],
        ["Al menos 60 % asciende de nivel", "Sin evidencia; 4 de 8 mejoraron su acierto"],
        ["Puntaje SUS ≥ 68", "No se cumple: 67,3 (IC 95 %: 52,9 a 81,7)"],
    ])
    nota(doc, "Para Resumen y Conclusiones (y su traducción en el Abstract):")
    p(doc, "Un piloto exploratorio con 8 personas no mostró una mejora estadísticamente distinguible "
           "en el reconocimiento de fraudes (+9,4 puntos porcentuales; IC 95 %: −11,5 a 30,3) y obtuvo "
           "un puntaje de usabilidad de 67,3, levemente bajo el umbral de 68; el tamaño de la muestra "
           "no permite conclusiones.")
    nota(doc, "En los reemplazos «piloto sin consentimiento»: donde dice N = 20 debe decir N = 8.")
    doc.save(sys.argv[1])
    print("escrito:", sys.argv[1])


if __name__ == "__main__":
    main()
