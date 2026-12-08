"""Reemplazos para describir el piloto tal como ocurrió (sin consentimiento).

Uso:  python scripts/reemplazos_piloto.py "salida.docx"
"""
import pathlib
import sys

from docx import Document

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from md2docx import aplicar_formato, nota, runs  # noqa: E402

BLOQUES = [
    ("1. Sección 3.2.5, punto 1", "Reemplaza el punto «Muestra y selección» completo.",
     "**Muestra y selección.** Se definió un muestreo no probabilístico, por conveniencia, de personas mayores de edad. El diseño inicial contemplaba dos perfiles etarios (60 años o más y 18 a 35 años). En el piloto ejecutado (N = 20) participaron trabajadores del entorno laboral de un integrante del equipo; no se registraron sus edades ni se midieron sus competencias digitales previas, por lo que no se reportan resultados por tramo ni puede afirmarse que la muestra represente al segmento objetivo."),
    ("2. Sección 3.2.5, punto 2", "Reemplaza el punto «Uso de la plataforma».",
     "**Uso de la plataforma.** Cada participante usó la plataforma siguiendo las indicaciones del evaluador, entre la primera y la segunda clasificación. El formulario no solicitaba nombre ni código de participante."),
    ("3. Sección 3.2.5, punto 3", "NO reemplaza: agrega esta frase al final del punto «Contrabalanceo de las formas».",
     "En el piloto ejecutado no se aplicó el contrabalanceo: se usaron las mismas doce comunicaciones antes y después (Anexo N° 4)."),
    ("4. Sección 3.2.5, puntos 6 y 7", "Borra los puntos 6 y 7 (el 7 repite al 6) y pega solo este.",
     "**Usabilidad y resguardos éticos.** La usabilidad se midió con la escala SUS incluida en el mismo formulario. La participación fue voluntaria y el formulario informaba que se trataba de un estudio académico; no se solicitaron datos identificatorios, bancarios ni contraseñas. No se obtuvo consentimiento informado por escrito ni se sometió el protocolo a la revisión de una instancia de ética antes de aplicarlo, lo que constituye una limitación ética del estudio. Cualquier aplicación posterior requiere ambos requisitos."),
    ("5. Sección 9.3.7", "Reemplaza la frase «La condición de mayoría de edad se constató… (Anexo N.º 4).»",
     "Los participantes eran trabajadores del centro. No se obtuvo consentimiento informado por escrito (sección 3.2.5)."),
    ("6. Sección 9.3.7", "Reemplaza la frase «Los participantes fueron identificados con códigos anónimos.»",
     "Las respuestas no incluían datos identificatorios."),
    ("7. Sección 12.4", "Reemplaza la frase que empieza «La mayoría de edad se constató por declaración en el consentimiento informado…» hasta el punto.",
     "No se obtuvo consentimiento informado por escrito ni revisión ética previa, y no se registraron las edades de los participantes."),
    ("8. Anexo N° 2", "Agrega este párrafo al comienzo del anexo.",
     "Este anexo describe el protocolo de sesión previsto en el diseño. El piloto ejecutado no lo siguió en su totalidad: aplicó el formulario que se reproduce en el Anexo N° 4."),
    ("9. Tabla 48, control A4", "Reemplaza «consentimiento informado y transparencia sobre lo que ve el administrador».",
     "incorporación voluntaria mediante código y transparencia sobre lo que ve el administrador"),
]


def main():
    doc = Document()
    aplicar_formato(doc)
    doc.add_heading("El piloto, descrito como ocurrió", level=1)
    nota(doc, "Los textos en rojo indican dónde va cada bloque y no se pegan. Si en algún punto no "
              "fue así (por ejemplo, si hubo revisión de ética o la participación no fue "
              "voluntaria), no lo pegues y avísame.")
    for titulo, ancla, texto in BLOQUES:
        doc.add_heading(titulo, level=3)
        nota(doc, "DÓNDE VA — " + ancla)
        runs(doc.add_paragraph(), texto)
    doc.add_heading("Además", level=3)
    nota(doc, "El título «Anexo 4 Consentimiento informado…» se cambia por el Anexo 4 del "
              "cuestionario aplicado. Quita toda mención «(Anexo N.º 4)» asociada a consentimiento. "
              "Si el centro de salud no autorizó la actividad, reemplaza su nombre por «un centro "
              "de salud familiar».")
    doc.save(sys.argv[1])
    print("escrito:", sys.argv[1])


if __name__ == "__main__":
    main()
