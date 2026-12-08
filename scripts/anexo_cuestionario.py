"""Anexo 4: el cuestionario aplicado en el piloto, leído del propio formulario.

Uso:  python scripts/anexo_cuestionario.py <viewform.html> "salida.docx"
"""
import json
import pathlib
import re
import sys

from docx import Document
from docx.shared import Pt

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from md2docx import aplicar_formato, nota, runs  # noqa: E402

# Clasificación correcta de cada ítem, según la Tabla 42-C del informe.
CORRECTA = ["Sospechoso", "Seguro"] * 6


def tabla(doc, titulo, filas):
    runs(doc.add_paragraph(), f"**Tabla.** {titulo}")
    t = doc.add_table(rows=len(filas), cols=len(filas[0]))
    t.style = "Table Grid"
    for i, fila in enumerate(filas):
        for j, celda in enumerate(fila):
            p = t.cell(i, j).paragraphs[0]
            runs(p, celda)
            for r in p.runs:
                r.font.size = Pt(10)
                if i == 0:
                    r.bold = True
    runs(doc.add_paragraph(), "Fuente: Elaboración propia.")


def main():
    html = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
    datos = json.loads(re.search(r"FB_PUBLIC_LOAD_DATA_\s*=\s*(\[.*?\]);\s*</script>", html, re.S).group(1))
    cuadros = [it for it in datos[1][1] if it[3] == 7]
    items = [re.sub(r"^\d+\t", "", f[3][0]) for f in cuadros[0][4]]
    sus = [f[3][0].strip().rstrip(".") + "." for f in cuadros[2][4]]
    assert len(items) == 12 and len(sus) == 10

    doc = Document()
    aplicar_formato(doc)
    doc.add_heading("ANEXO N° 4: Cuestionario aplicado en el piloto", level=2)
    nota(doc, "Va en el lugar del Anexo 4. Reproduce el formulario tal como está publicado.")
    for p in [
        "El piloto se administró mediante un formulario en línea titulado «Evaluación de Seguridad "
        "Digital y Usabilidad de Plataforma», cuyo encabezado indicaba que se realizaba con fines de "
        "estudio de la carrera de Ingeniería en Informática. El formulario constaba de cuatro "
        "momentos en un único envío: clasificación de doce comunicaciones como «Seguro» o "
        "«Sospechoso»; una pausa para usar la plataforma siguiendo las indicaciones del evaluador; "
        "una nueva clasificación de las mismas doce comunicaciones; y la escala de usabilidad.",
        "Este instrumento es distinto del instrumento de dos formas incorporado en la aplicación "
        "(Anexo N° 1), que no se administró en el piloto. El formulario no solicitaba nombre, edad "
        "ni código de participante, y no incluía una pregunta de consentimiento. Al enviarse todo en "
        "una sola respuesta, era técnicamente posible volver atrás y modificar la primera "
        "clasificación después de usar la plataforma, limitación que debe considerarse al "
        "interpretar la variación observada. Los enlaces fraudulentos se escriben neutralizados "
        "(hxxp y [.]).",
    ]:
        runs(doc.add_paragraph(), p)
    tabla(doc, "Comunicaciones presentadas antes y después del uso",
          [["N°", "Comunicación presentada", "Clasificación correcta"]]
          + [[str(i), t, CORRECTA[i - 1]] for i, t in enumerate(items, 1)])
    runs(doc.add_paragraph(),
         "La escala de usabilidad se respondía de 1 (totalmente en desacuerdo) a 5 (totalmente de "
         "acuerdo).")
    tabla(doc, "Afirmaciones de la escala de usabilidad",
          [["N°", "Afirmación", "Polaridad"]]
          + [[f"S{i}", t, "Positiva" if i % 2 else "Negativa"] for i, t in enumerate(sus, 1)])
    doc.save(sys.argv[2])
    print("escrito:", sys.argv[2], "| ítems", len(items), "| SUS", len(sus))


if __name__ == "__main__":
    main()
