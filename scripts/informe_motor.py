"""9.3.1 con la evaluación independiente real y las pruebas PF.

Uso:  python scripts/informe_motor.py "salida.docx"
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


def main():
    doc = Document()
    aplicar_formato(doc)
    doc.add_heading("9.3.1 Evaluación independiente del motor", level=3)
    nota(doc, "En 9.3.1, conserva lo relativo al conjunto de afinamiento y al de validación previa "
              "(94,7 %, 72,7 %, 86,4 %). Borra desde «para superar la limitación estadística…» en "
              "adelante: las dos Tablas 41-B, la 41-C, la 41-D y el texto de PF, y el bloque "
              "repetido «Evaluación en conjunto de validación independiente» que está después de "
              "9.3.4. Pega esto en su lugar.")
    p(doc, "Como el 86,4 % se obtuvo sobre un conjunto usado para reajustar el motor, se realizó una "
           "evaluación independiente el 8 de diciembre de 2026 sobre 100 enlaces nuevos, con las "
           "reglas congeladas (versión 48c329a) y la lista registrada en el repositorio antes de "
           "ejecutarla. Se evaluó una sola vez.")
    p(doc, "Los 50 enlaces fraudulentos son una muestra al azar, con semilla fija y un enlace por "
           "dominio, de los 300 publicados ese día por la lista pública de OpenPhish. Los 50 "
           "legítimos son sitios chilenos elegidos por el equipo, ausentes de los conjuntos "
           "anteriores y de la lista oficial del motor. Se midió el sistema desplegado y, por "
           "separado, las reglas propias sin acceso a la red.")
    tabla(doc, "Matriz de confusión sobre el conjunto independiente (N = 100)", [
        ["Configuración", "Verdaderos positivos", "Falsos negativos", "Falsos positivos", "Verdaderos negativos"],
        ["Sistema desplegado", "50", "0", "0", "50"],
        ["Solo reglas propias", "35", "15", "0", "50"],
    ])
    tabla(doc, "Métricas con intervalos de confianza al 95 % (Wilson)", [
        ["Métrica", "Sistema desplegado", "Solo reglas propias", "Criterio 3.2.4"],
        ["Exhaustividad", "100,0 % (92,9 – 100,0)", "70,0 % (56,2 – 80,9)", "≥ 85 %"],
        ["Falsos positivos", "0,0 % (0,0 – 7,1)", "0,0 % (0,0 – 7,1)", "≤ 10 %"],
        ["Precisión", "100,0 % (92,9 – 100,0)", "100,0 % (90,1 – 100,0)", "—"],
        ["Exactitud", "100,0 % (96,3 – 100,0)", "85,0 % (76,7 – 90,7)", "—"],
    ])
    p(doc, "**Interpretación.** El 100 % del sistema desplegado no mide la capacidad de detectar "
           "fraudes desconocidos. VirusTotal marcó los 50 enlaces fraudulentos, y la fuente de la "
           "muestra, OpenPhish, es uno de los motores que VirusTotal agrega: se evaluó la detección "
           "de amenazas que ya estaban listadas. Para una amenaza todavía no reportada, la "
           "referencia más cercana es el desempeño de las reglas propias, 70,0 %, que no alcanza el "
           "criterio. La diferencia de 30 puntos muestra el aporte de los servicios externos.")
    p(doc, "El criterio de falsos positivos se cumple en ambas configuraciones, incluida la cota "
           "superior del intervalo. El de exhaustividad se cumple en el sistema desplegado para "
           "amenazas ya listadas y no queda demostrado para amenazas nuevas.")
    p(doc, "**Limitaciones de esta evaluación.** Los fraudes son mayoritariamente internacionales y "
           "no campañas chilenas, y 34 de los 50 usan plataformas de alojamiento gratuito. Los "
           "legítimos fueron elegidos por el equipo y corresponden a portadas y rutas simples de "
           "instituciones conocidas, un caso favorable para los falsos positivos.")
    tabla(doc, "Resultados de las pruebas funcionales", [
        ["Prueba", "Resultado obtenido", "Estado"],
        ["PF-01 Exhaustividad", "100 % sistema desplegado; 70 % reglas propias", "Cumple solo con servicios externos"],
        ["PF-02 Falsos positivos", "0 de 50", "Cumple"],
        ["PF-03 Origen de los fallos", "15 fraudes no los detectan las reglas propias; todos los marca VirusTotal", "Registrado"],
        ["PF-04 Atribución del indicador", "50 de 50 veredictos de riesgo explicitan un indicador", "Cumple"],
        ["PF-05 Primer intento", "El segundo intento no modifica el componente C", "Cumple"],
        ["PF-06 Cálculo del CRD", "5 de 5 casos coinciden con la fórmula", "Cumple"],
    ])

    doc.add_page_break()
    doc.add_heading("Texto que cambia en otras partes", level=3)
    nota(doc, "3.2.5, punto «Evaluación del motor»: reemplaza desde «se ejecutó una evaluación "
              "final…» hasta el final del punto.")
    p(doc, "se ejecutó una evaluación final sobre 100 enlaces (50 fraudulentos tomados al azar de la "
           "lista pública de OpenPhish y 50 legítimos chilenos), fijados antes de evaluar y con las "
           "reglas congeladas. Las métricas, con intervalos de Wilson al 95 %, se presentan en 9.3.1.")
    nota(doc, "12.3, Tabla de criterios:")
    tabla(doc, "Criterios técnicos", [
        ["Criterio", "Estado"],
        ["Exhaustividad ≥ 85 %", "Cumple para amenazas listadas: 100 % (IC 92,9 – 100). Reglas propias: 70 % (IC 56,2 – 80,9)"],
        ["Falsos positivos ≤ 10 %", "Cumple: 0 % (IC 0 – 7,1)"],
    ])
    nota(doc, "Resumen, Conclusiones y Abstract: reemplaza la frase sobre el desempeño del motor.")
    p(doc, "En una evaluación independiente sobre 100 enlaces, el sistema desplegado detectó los 50 "
           "fraudulentos sin falsos positivos, resultado que depende de que ya estuvieran listados "
           "por servicios de reputación; las reglas propias, por sí solas, detectaron 35 (70 %).")
    doc.save(sys.argv[1])
    print("escrito:", sys.argv[1])


if __name__ == "__main__":
    main()
