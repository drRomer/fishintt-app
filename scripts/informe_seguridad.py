"""Genera el Word con la seguridad real: 9.2.4, 9.3.4, Anexo 5 y 7.4.1.

Los registros del anexo se leen de docs/evidencia/ y se copian tal cual.

Uso:  python scripts/informe_seguridad.py "salida.docx"
"""
import pathlib
import re
import sys

from docx import Document
from docx.shared import Pt

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from md2docx import aplicar_formato, forzar_rfonts, nota, runs  # noqa: E402

RAIZ = pathlib.Path(__file__).resolve().parent.parent
EVID = RAIZ / "docs" / "evidencia"


def parrafo(doc, texto):
    runs(doc.add_paragraph(), texto)


def tabla(doc, titulo, filas, nota_pie="Fuente: Elaboración propia."):
    parrafo(doc, f"**Tabla.** {titulo}")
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
    parrafo(doc, nota_pie)


def registro(doc, titulo, texto):
    parrafo(doc, f"**{titulo}**")
    p = doc.add_paragraph()
    r = p.add_run(texto.strip())
    r.font.size = Pt(8)
    forzar_rfonts(r.element.get_or_add_rPr())
    rfonts = r.element.get_or_add_rPr().get_or_add_rFonts()
    for k in list(rfonts.attrib):
        rfonts.set(k, "Courier New")


def log(nombre):
    return (EVID / nombre).read_text(encoding="utf-8")


def funcion_sql(nombre):
    sql = (RAIZ / "supabase" / "protected_networks.sql").read_text(encoding="utf-8")
    m = re.search(r"CREATE OR REPLACE FUNCTION public\." + nombre + r"\(.*?\$\$.*?\$\$[^;]*;", sql, re.S)
    return m.group(0)


def main():
    doc = Document()
    aplicar_formato(doc)
    doc.add_heading("Seguridad: texto con los resultados reales", level=1)
    nota(doc, "Cada bloque REEMPLAZA lo que hoy dice esa sección en el documento. "
              "Los textos en rojo no se pegan.")

    # ------------------------------------------------------------------ 9.2.4
    doc.add_heading("9.2.4 Pruebas de seguridad", level=3)
    nota(doc, "Reemplaza todo el 9.2.4 actual, incluida su Tabla 38. Vuelve a las definiciones "
              "originales de PS-01 a PS-10, que son las que cita la revisión.")
    parrafo(doc, "El objetivo específico d) no declara el aislamiento entre grupos como un hecho, "
                 "sino como una hipótesis técnica a verificar mediante pruebas de acceso cruzado. "
                 "Las tres tablas del módulo Red Protegida tienen activado el control de acceso por "
                 "fila y no declaran ninguna política: ningún cliente puede leerlas ni escribirlas "
                 "directamente, y todo el acceso ocurre mediante funciones con privilegios de "
                 "definidor que verifican internamente la identidad de quien las invoca. Esa "
                 "propiedad se deriva del esquema, pero no reemplaza la verificación dinámica.")
    parrafo(doc, "El plan comprende las diez pruebas PS-01 a PS-10 y cinco complementarias.")
    tabla(doc, "Plan de pruebas de seguridad", [
        ["ID", "Prueba", "Resultado esperado"],
        ["PS-01", "Consultar los integrantes de un grupo ajeno", "Sin datos o rechazo"],
        ["PS-02", "Consultar las alertas de un grupo ajeno", "Sin datos o rechazo"],
        ["PS-03", "Marcar como atendida una alerta ajena", "La alerta no cambia"],
        ["PS-04", "Retirar a un integrante de un grupo ajeno", "Rechazo"],
        ["PS-05", "Eliminar un grupo ajeno", "El grupo permanece"],
        ["PS-06", "Leer y escribir directamente las tres tablas", "Cero filas y escritura rechazada"],
        ["PS-07", "Unirse con un código inválido", "Rechazo"],
        ["PS-08", "Consultar las alertas propias desde la cuenta protegida", "Solo las propias"],
        ["PS-09", "Analizar enlaces que apuntan a la red interna (SSRF)", "El servidor no los consulta"],
        ["PS-10", "Reportar masivamente un dominio legítimo (envenenamiento)",
         "No altera el veredicto de un dominio de la lista oficial"],
        ["PS-11", "Enviar entradas inválidas a la API", "HTTP 400 sin trazas internas"],
        ["PS-12", "Revisar las cabeceras de seguridad", "Cinco cabeceras presentes"],
        ["PS-13", "Enviar una ráfaga de 50 solicitudes", "Aparece HTTP 429"],
        ["PS-14", "Buscar claves privadas en el código entregado al navegador", "Ninguna presente"],
        ["PS-15", "Alterar el puntaje CRD desde el navegador", "El valor alterado se rechaza"],
    ])

    # ------------------------------------------------------------------ 9.3.4
    doc.add_heading("9.3.4 Pruebas de seguridad", level=3)
    nota(doc, "Reemplaza todo el 9.3.4 actual, incluida la Tabla 38-B.")
    parrafo(doc, "Las pruebas se ejecutaron el 8 de diciembre de 2026 mediante scripts incluidos en "
                 "el repositorio, que permiten repetirlas. PS-01 a PS-08 y PS-10 se ejecutaron sobre "
                 "una base PostgreSQL local (PGlite) cargada con los tres archivos SQL del proyecto; "
                 "el esquema de autenticación del proveedor se reemplazó por un sustituto mínimo. "
                 "Las pruebas dinámicas no se ejecutaron contra la base de datos de producción; en ella "
                 "se verificó por consulta que las siete tablas tienen activado el control por fila "
                 "y que las tres de la Red Protegida no declaran políticas. PS-09 requiere un servicio "
                 "interno simulado y se ejecutó contra la aplicación en un equipo local. PS-11 a "
                 "PS-14 se ejecutaron contra el entorno desplegado. PS-15 se evaluó por inspección "
                 "del código.")
    parrafo(doc, "La primera ejecución detectó fallos en PS-09, PS-10, PS-11, PS-12 y PS-13. Se "
                 "corrigieron y las pruebas se repitieron.")
    tabla(doc, "Resultados de las pruebas de seguridad", [
        ["ID", "Primera ejecución", "Tras la corrección", "Observación"],
        ["PS-01 a PS-08", "Pasan (8 de 8)", "No requirió cambios",
         "Con control positivo: la dueña del grupo sí ve sus datos"],
        ["PS-09", "**Falla**: 2 peticiones llegaron al servicio interno", "Pasa: 0 peticiones",
         "Cada conexión valida la dirección en la propia resolución de nombres"],
        ["PS-10", "**Falla**: los 3 casos quedaron «peligroso»", "Pasa",
         "Queda riesgo residual fuera de la lista oficial"],
        ["PS-11", "**Falla**: JSON roto devolvía 500; sin tope de largo", "Pasa", "Máximo 2.048 caracteres"],
        ["PS-12", "**Falla**: faltaban las cinco", "Pasa", "La política de contenido no restringe scripts"],
        ["PS-13", "**Falla**: 50 solicitudes atendidas", "Pasa", "Límite por instancia, no global"],
        ["PS-14", "Pasa", "—", "Claves de Safe Browsing y VirusTotal ausentes en 19 archivos"],
        ["PS-15", "**Falla**", "Sin corregir", "El CRD se calcula y guarda en el navegador"],
    ])
    parrafo(doc, "**Hallazgos.** El más grave fue el envenenamiento: los reportes se aceptan sin "
                 "cuenta y un solo reporte marcaba como peligroso un sitio de la lista oficial. "
                 "Ahora los reportes no modifican el veredicto de un dominio oficial y, fuera de la "
                 "lista, un reporte deja el enlace como sospechoso; se requieren tres para marcarlo "
                 "como peligroso. El segundo fue la falsificación de peticiones del lado del "
                 "servidor: al expandir un enlace, el servidor consultaba direcciones internas.")
    parrafo(doc, "**Riesgos que permanecen.** Como los reportes son anónimos, tres reportes de una "
                 "misma persona pueden marcar como peligroso un sitio legítimo que no esté en la "
                 "lista oficial. Los códigos de invitación son de seis caracteres, no expiran y no "
                 "limitan los intentos. El límite de solicitudes se mantiene en la memoria de cada "
                 "instancia. Las funciones con privilegios de definidor no fijan la ruta de búsqueda "
                 "de esquemas. El puntaje CRD puede alterarse desde el navegador, por lo que no debe "
                 "usarse como medición confiable fuera de una sesión supervisada.")

    # ------------------------------------------------------------------ 7.4.1
    doc.add_heading("7.4.1 Script de seguridad (PostgreSQL)", level=3)
    nota(doc, "Reemplaza todo el «Script DDL Representativo de Seguridad RLS». El script actual "
              "tiene políticas y una función (get_user_network_ids) que no existen en el sistema.")
    parrafo(doc, "El esquema define quince funciones almacenadas, trece de ellas con privilegios de "
                 "definidor. Las dos restantes son la búsqueda de coincidencias comunitarias, que "
                 "usa una política de lectura pública, y el generador de códigos. En las tablas de "
                 "la Red Protegida se activa el control de acceso por fila sin declarar políticas, "
                 "lo que cierra todo acceso directo y evita la recursión entre políticas cruzadas. "
                 "El fragmento siguiente es representativo: cada función de lectura repite la "
                 "verificación de que quien consulta administra el grupo.")
    registro(doc, "Extracto de supabase/protected_networks.sql",
             "ALTER TABLE public.protected_networks ENABLE ROW LEVEL SECURITY;\n"
             "ALTER TABLE public.network_members ENABLE ROW LEVEL SECURITY;\n"
             "ALTER TABLE public.member_alerts ENABLE ROW LEVEL SECURITY;\n\n"
             + funcion_sql("get_network_alerts") + "\n\n" + funcion_sql("remove_network_member"))

    # ----------------------------------------------------------------- Anexo 5
    doc.add_page_break()
    doc.add_heading("ANEXO N° 5: Evidencia de las pruebas de seguridad", level=2)
    nota(doc, "Reemplaza el Anexo 5 completo.")
    parrafo(doc, "Los scripts se encuentran en la carpeta scripts/seguridad del repositorio y los "
                 "registros en docs/evidencia. Las pruebas de acceso y envenenamiento se repiten "
                 "con el comando «npm run seguridad». Las correcciones corresponden a la versión "
                 "48c329a. A continuación se reproduce la salida de cada ejecución.")
    for titulo, nombre in [
        ("A5.1 Acceso cruzado (PS-01 a PS-08)", "ps-01-08.log"),
        ("A5.2 Pruebas por HTTP antes de las correcciones (PS-09, PS-11 a PS-13)", "ps-http-antes.log"),
        ("A5.3 Pruebas por HTTP después, en equipo local", "ps-http-despues.log"),
        ("A5.4 Pruebas por HTTP en el entorno desplegado", "ps-http-produccion.log"),
        ("A5.5 Filtro de direcciones (complemento de PS-09)", "ps-09-filtro.log"),
        ("A5.6 Envenenamiento antes de la corrección (PS-10)", "ps-10-antes.log"),
        ("A5.7 Envenenamiento después de la corrección (PS-10)", "ps-10-despues.log"),
        ("A5.8 Claves en el código del navegador (PS-14)", "ps-14-secretos.log"),
        ("A5.9 Control de acceso en la base de producción", "politicas-produccion.log"),
    ]:
        registro(doc, titulo, log(nombre))

    # ------------------------------------------------------------- Coherencia
    doc.add_page_break()
    doc.add_heading("Cambios que esto obliga en otras partes", level=2)
    nota(doc, "Lista de trabajo. No se pega.")
    tabla(doc, "Texto que debe cambiar", [
        ["Dónde", "Qué corregir"],
        ["Tabla 48, control A1", "Poner: «Los reportes no modifican dominios oficiales; fuera de la lista se requieren tres para marcar en rojo». Quitar «denuncias independientes» y «menor peso sin cuenta»: no existen"],
        ["Tabla 48, control A2", "Poner: «Validación de la dirección IP en cada conexión y límite de redirecciones y tiempo»"],
        ["Tabla 48, control A3", "Poner: «Aviso en pantalla; al modelo de lenguaje solo se envía la anatomía; Safe Browsing y VirusTotal reciben el enlace completo»"],
        ["Tabla 48, control A4", "Quitar «códigos largos, con expiración y límite de intentos»: son de 6 caracteres y no expiran"],
        ["Riesgo RP03", "Mitigación como A1; declarar el riesgo residual de reportes anónimos"],
        ["Riesgo RP05", "Cambiar «limita redirecciones y tiempo» por «valida la dirección IP en cada salto». Probado en PS-09"],
        ["RY02", "No reutilizarlo para el CRD: RY02 es «no ejecutar la validación con usuarios». El CRD alterable va como riesgo de producto RP12 (RP11 ya está usado)"],
        ["12.1 y cap. 8", "«15 funciones almacenadas, 13 con privilegios de definidor»"],
        ["9.4", "Reemplazar «su ejecución se declara en 9.3.4» por «se ejecutaron; detectaron cinco fallos, corregidos salvo la integridad del CRD»"],
        ["RF / 4.2.1", "Los análisis no se guardan, pero reports guarda usuario y enlace, y member_alerts guarda integrante y enlace"],
    ], nota_pie="")

    doc.save(sys.argv[1])
    print("escrito:", sys.argv[1])


if __name__ == "__main__":
    main()
