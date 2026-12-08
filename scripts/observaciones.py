"""Correcciones a las observaciones del profesor que no dependen de la encuesta.

Se escriben contra el PDF 081226. El Anexo 3 se arma desde el historial real.

Uso:  python scripts/observaciones.py "salida.docx"
"""
import pathlib
import subprocess
import sys

from docx import Document
from docx.shared import Pt

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from md2docx import aplicar_formato, nota, runs  # noqa: E402

doc = Document()


def p(texto):
    runs(doc.add_paragraph(), texto)


def tabla(titulo, filas, pie="Fuente: Elaboración propia."):
    if titulo:
        p(f"**Tabla.** {titulo}")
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
    if pie:
        p(pie)


def bloque(titulo, donde, *textos):
    doc.add_heading(titulo, level=3)
    nota(doc, "DÓNDE VA — " + donde)
    for t in textos:
        p(t)


def capitulo(nombre):
    doc.add_heading(nombre, level=2)


def registros():
    """(fecha, mensaje) de los registros que tocan el producto, del más antiguo al más nuevo."""
    crudo = subprocess.run(
        ["git", "log", "--reverse", "--date=short", "--pretty=format:@@@%ad|%s", "--name-only"],
        capture_output=True, text=True, encoding="utf-8", check=True).stdout
    prod = ("src/", "supabase/", "public/", "benchmark/", "package.json", "next.config", "tailwind")
    todos, de_producto = 0, []
    for b in filter(str.strip, crudo.split("@@@")):
        lineas = b.strip().split("\n")
        todos += 1
        if any(f.startswith(prod) for f in lineas[1:]):
            de_producto.append(tuple(lineas[0].split("|", 1)))
    return todos, de_producto


def anexo3():
    todos, reg = registros()
    incrementos = [
        ("I0", ["2026-06-21"], "Configuración y estructura de la aplicación"),
        ("I1", ["2026-06-23", "2026-06-24"], "Analizador, base comunitaria, autenticación e insignias"),
        ("I2", ["2026-07-07"], "Entrada sin cuenta e inteligencia de amenazas externa"),
        ("I3", ["2026-08-12"], "Red Protegida"),
        ("I4", ["2026-10-07"], "Banco de pruebas, refinamiento del motor, Cyber-Academy e instrumento"),
        ("I5", ["2026-10-14"], "Identidad visual y correcciones de uso"),
        ("I6", ["2026-11-08"], "Correcciones de la primera revisión académica"),
        ("I7", ["2026-12-08"], "Pruebas de seguridad, correcciones y evaluación independiente"),
    ]
    p("El desarrollo se organizó en incrementos sucesivos, cada uno ejecutable y publicado. El "
      "control de versiones es la evidencia de esos incrementos. No se conservan registros formales "
      "de planificación de sprint, lista de pendientes priorizada ni actas de revisión, por lo que "
      "el proceso se describe como iterativo inspirado en SCRUM y no como una aplicación completa "
      "del marco. En las etapas iniciales no hubo talleres de co-diseño con usuarios.")
    p(f"Al 8 de diciembre de 2026 el repositorio contiene {todos} registros, de los cuales "
      f"**{len(reg)} modifican el producto** (aplicación, esquemas de datos, banco de pruebas y "
      "recursos). Los restantes corresponden a la elaboración del informe.")
    filas = [["Incremento", "Fechas", "Alcance", "Registros"]]
    for cod, fechas, alcance in incrementos:
        n = sum(f in fechas for f, _ in reg)
        filas.append([cod, " y ".join(f[8:] + "-" + f[5:7] for f in fechas), alcance, str(n)])
    filas.append(["**Total**", "", "", f"**{sum(int(f[3]) for f in filas[1:])}**"])
    tabla("Incrementos del desarrollo", filas, "Fuente: Elaboración propia a partir del repositorio.")
    detalle = [["Fecha", "Cambio registrado"]]
    for f, m in reg:
        if "descripción del cambio" in m:
            m = "Configuración inicial (registro con mensaje genérico)"
        elif ":" in m[:30]:
            m = m.split(":", 1)[1].strip()
        detalle.append([f, m[0].upper() + m[1:]])
    tabla("Detalle de los registros de producto", detalle)
    return todos, len(reg)


def main():
    aplicar_formato(doc)
    doc.add_heading("Observaciones pendientes del profesor", level=1)
    nota(doc, "Ordenado por capítulo, contra el PDF 081226. Los textos en rojo dicen dónde va cada "
              "bloque y no se pegan. Entre paréntesis, el número del comentario de la revisión. "
              "Resumen, Abstract y todo lo del piloto llegan después de cerrar la encuesta.")

    capitulo("Capítulos 1 y 2")
    bloque("1.3 «¿Cuándo sucede?» (#23)",
           "Reemplaza desde «en artículos tales como “Advierten aumento…» hasta «(Publimetro Chile, 2026).». Elimina la cita textual.",
           "en las cifras disponibles. Visa informó que sus sistemas identificaron y bloquearon alrededor de un 185 % más de transacciones sospechosas de fraude en América Latina y el Caribe durante el Black Friday y el Cyber Monday de 2025 que en las mismas fechas de 2024 (Visa, s.f.). En Chile, según una nota de prensa que cita estadísticas del Ministerio Público, junio, noviembre y diciembre concentran algunos de los mayores volúmenes de denuncias por uso fraudulento de medios de pago (Publimetro Chile, 2026).")
    bloque("2.2.1 Personas mayores (#54)",
           "Reemplaza desde «Esta brecha es aprovechada por los ciberdelincuentes…» hasta «…bloqueos de cuentas.».",
           "Este proyecto parte del supuesto de que esa brecha aumenta la exposición de este grupo a mensajes fraudulentos sobre pensiones, subsidios o bloqueos de cuentas. Las fuentes citadas describen la brecha de acceso y de uso, no la tasa de victimización por tramo de edad, de modo que se trata de una hipótesis de diseño y no de un hecho establecido.")
    bloque("2.2.1 Usuarios emergentes (#54)",
           "Reemplaza desde «Sin embargo, este grupo peca de exceso de confianza…» hasta «…alertas de fraude ficticias.».",
           "El proyecto supone, sin haberlo medido, que en este grupo el riesgo se relaciona más con la rapidez y la confianza al operar que con la falta de acceso, especialmente frente a mensajes sobre compras en línea o alertas de fraude.")
    bloque("2.4.2 Estándares (#203)",
           "Reemplaza el punto «Alineación con Estándares Internacionales» completo.",
           "**Referencia a estándares:** el diseño toma como referencia las funciones del NIST Cybersecurity Framework 2.0 (Gobernar, Identificar, Proteger, Detectar, Responder y Recuperar) (Pascoe et al., 2024) y la normativa chilena de protección de datos personales. Es una orientación de diseño y no constituye cumplimiento ni certificación.")
    bloque("2.6 Propagación comunitaria (#304)",
           "Reemplaza la frase «La red colaborativa de Fishin't propaga la amenaza de manera instantánea… (Alzahrani, 2023).». Revisa también la tabla comparativa de 2.5 si dice «propagación inmediata».",
           "La red colaborativa de Fishin't incorpora cada reporte a la base comunitaria: desde el primero, el mismo enlace se muestra como sospechoso a otros usuarios, y se requieren tres reportes para marcarlo como peligroso. Los reportes no modifican el veredicto de los dominios oficiales verificados.")

    capitulo("Capítulo 3")
    bloque("3.1.1 Objetivo general (#133) — requiere acuerdo del profesor guía",
           "Alternativa para que los objetivos de implementación se desprendan del general. No lo cambies sin consultarlo.",
           "Desarrollar un prototipo funcional de Fishin't que asista a personas adultas en Chile en la detección de enlaces fraudulentos, evaluado de forma exploratoria en su usabilidad, en la variación inmediata del acierto de clasificación y en el desempeño técnico de su motor de detección.")

    capitulo("Capítulo 4")
    bloque("4.2.1 Tratamiento de datos (#252)",
           "Reemplaza los puntos (i) y (ii) de la lista de decisiones, desde «(i) la minimización en el uso general…» hasta «…la alerta al administrador;».",
           "(i) la minimización en el uso general, ya que los análisis individuales no se guardan; (ii) los dos registros que sí conservan enlaces: la tabla reports y la base comunitaria guardan el enlace que alguien decide reportar, sin asociarlo a su identidad desde la aplicación, y member_alerts guarda el enlace junto con la identificación de la persona vinculada a Red Protegida cuando el resultado es sospechoso o peligroso, para habilitar la alerta al administrador; además, el enlace analizado se envía completo a Google Safe Browsing y VirusTotal, lo que se advierte en la pantalla de análisis;")
    bloque("4.2.3 Alcance del motor (#193)",
           "Reemplaza desde «El procesamiento correlacionado de estas reglas de negocio…» hasta «…(Liaqat et al., 2024).».",
           "El procesamiento conjunto de estas reglas permite advertir sobre enlaces que todavía no figuran en listas de reputación, pero con alcance limitado: en la evaluación independiente, las reglas propias sin servicios externos detectaron 35 de 50 enlaces fraudulentos (70 %), como se reporta en 9.3.1.")
    bloque("4.2.3 D) Marcos de referencia (#203, #204)",
           "Reemplaza el apartado D) completo, desde «La gobernanza y el diseño…» hasta antes de «E) Estrategia de Desarrollo».",
           "El diseño toma dos marcos como referencia, sin que ello constituya cumplimiento ni certificación.",
           "**NIST Cybersecurity Framework 2.0** (Pascoe et al., 2024). Correspondencia referencial: la Cyber-Academy y el Coeficiente de Resiliencia Digital, que mide su efecto, con Proteger, categoría PR.AT (concienciación y formación); el control de acceso de Red Protegida con PR.AA (gestión de identidades, autenticación y control de acceso); el analizador de enlaces con Detectar, DE.AE (análisis de eventos adversos); y el reporte comunitario con Responder, RS.CO (reporte y comunicación de la respuesta). No se declara correspondencia con Gobernar, Identificar ni Recuperar.",
           "**ISO/IEC 27001:2022.** La norma fija requisitos para el sistema de gestión de seguridad de una organización, por lo que una aplicación no puede cumplirla por sí sola. Se tomaron como referencia algunos controles de su Anexo A (International Organization for Standardization, 2022):")
    tabla("Controles de referencia y su evidencia", [
        ["Control del Anexo A", "Cómo se aborda", "Evidencia"],
        ["5.15 Control de acceso y 8.3 Restricción de acceso a la información", "Control por fila y funciones que verifican la identidad", "PS-01 a PS-08"],
        ["5.34 Privacidad y protección de datos personales", "Minimización y aviso de envío a terceros", "4.2.1"],
        ["8.24 Uso de criptografía", "Tráfico cifrado y contraseñas gestionadas por el proveedor", "7.7"],
        ["8.28 Codificación segura", "Validación de entradas, protección contra SSRF y cabeceras", "PS-09, PS-11, PS-12"],
        ["8.29 Pruebas de seguridad en el desarrollo", "Pruebas repetibles incluidas en el repositorio", "Anexo N° 5"],
    ])

    capitulo("Capítulo 5")
    bloque("5.2.2 Limitación de la alternativa nativa (#220)",
           "En la «Limitación estructural» de 5.2.2, borra «y excluye por completo a la fracción del segmento prioritario que no dispone de teléfono inteligente». La frase queda así:",
           "**Limitación estructural.** Exige instalación desde una tienda de aplicaciones, trámite que 1.4.1 identifica como obstáculo para usuarios de competencias digitales básicas. La publicación en tiendas, además, está expresamente fuera del alcance declarado en 3.3.1.2.")
    bloque("5.3 Supuesto económico (#216)",
           "Reemplaza la frase que dice que «la solución es gratuita y de carácter no comercial, de modo que la dimensión económica…».",
           "El segundo es que el prototipo académico es gratuito y de carácter no comercial, de modo que la dimensión económica no evalúa retorno sino sostenibilidad del costo. El modelo freemium descrito en 2.8 es una proyección posterior, que no forma parte del prototipo y que requeriría licencias comerciales de los servicios externos.")
    bloque("5.3.3, 5.3.4 y 5.8 Puntaje de la extensión (#220)",
           "Corrige números. Una extensión se descarga desde una tienda, así que en el criterio O2 no puede tener 100.",
           "Tabla 11, criterio O2, Alternativa 1: **0**. Promedio de la Alternativa 1: **37,5**.",
           "Tabla 12, Alternativa 1: factibilidad operativa **37,5** y puntaje ponderado **50,6**.",
           "5.8: «…frente a **50,6** de la extensión de navegador y 45,9 de las aplicaciones nativas.»")
    bloque("5.5 Última frase (#220)",
           "Reemplaza «Ambas se consideran menores frente a la exclusión del segmento sin teléfono inteligente que habría implicado la alternativa 2.».",
           "Ambas se consideran menores frente a la barrera de instalación desde tiendas que implicaría la alternativa 2 y al costo de mantener dos bases de código.")
    bloque("5.5 Planificación (#46)",
           "Reemplaza la Tabla 14. El código comenzó en junio, antes de lo que muestra la tabla actual. Las filas de código salen del repositorio; ajusten a sus fechas reales las de diagnóstico, diseño, piloto y documentación.")
    tabla("Planificación del proyecto, según lo ejecutado", [
        ["Fase o actividad", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"],
        ["Diagnóstico documental y definición", "X", "X", "X", "", "", "", ""],
        ["Diseño de arquitectura y datos", "X", "X", "X", "X", "", "", ""],
        ["Analizador y base comunitaria", "X", "X", "", "", "X", "X", "X"],
        ["Red Protegida", "", "", "X", "", "X", "", ""],
        ["Núcleo formativo y CRD", "", "X", "", "", "X", "X", ""],
        ["Pruebas, seguridad y evaluación", "", "", "", "", "X", "X", "X"],
        ["Piloto con usuarios", "", "", "", "", "", "", "X"],
        ["Documentación del informe", "", "", "X", "X", "X", "X", "X"],
        ["Gestión del cambio y de riesgos", "X", "X", "X", "X", "X", "X", "X"],
    ])

    capitulo("Capítulo 6")
    bloque("Tablas 21 y 22 Requerimientos asociados (#243)",
           "Cambia la fila «Requerimientos asociados» de cada tabla.",
           "Tabla 21 (CU01): **RF01 a RF06 y RF08**.",
           "Tabla 22 (CU08): **RF15 y RF16**.")
    bloque("Tabla 20 Matriz de trazabilidad (#243)",
           "Reemplaza las filas a), b), c), d), f) y g). La fila e) llega con los datos de la encuesta. Quita «(según registro previo)» del encabezado.")
    tabla("", [
        ["Objetivo", "Requerimientos", "Casos de uso", "Pruebas", "Resultado y evidencia"],
        ["a) Taxonomía de patrones", "RF12", "CU09", "Revisión documental", "Taxonomía preliminar de 6 patrones (1.5)"],
        ["b) Motor de detección", "RF01 a RF07, RNF06, RNF08, CA01, CA03", "CU01, CU02", "PF-04, PI-01 a PI-09, PT-01 a PT-04", "13 señales; 50 de 50 veredictos de riesgo explicitan su indicador"],
        ["c) Núcleo formativo y CRD", "RF08 a RF11, CA04, CA05", "CU03, CU04, CU05, CU11", "PF-05, PF-06, PS-15", "Primer intento y fórmula verificados; el CRD puede alterarse en el navegador"],
        ["d) Red Protegida", "RF13 a RF16, RNF04, RNF05, CA06", "CU06, CU07, CU08", "PS-01 a PS-08", "8 de 8 pasan; códigos sin expiración ni límite de intentos"],
        ["f) Modelo de amenazas", "RNF02 a RNF05", "CU01, CU02", "PS-09 a PS-14", "Fallaron SSRF, envenenamiento, entradas, cabeceras y límite; corregidas y repetidas"],
        ["g) Desempeño del motor", "RNF06, CA02", "CU01", "PF-01 a PF-03", "Sistema: 100 % y 0 % FP sobre amenazas listadas; reglas propias: 70 % (9.3.1)"],
    ], pie="")

    capitulo("Capítulos 9, 11, 12 y 13")
    bloque("9.4 Conclusión del capítulo", "Reemplaza el párrafo completo.",
           "El capítulo especificó y ejecutó el plan de pruebas. En la evaluación independiente, el sistema desplegado cumplió ambos criterios técnicos para amenazas ya listadas, mientras que las reglas propias alcanzaron un 70 % de exhaustividad. Las pruebas de seguridad detectaron cinco fallos, que se corrigieron y se volvieron a probar; permanecen la posibilidad de alterar el CRD en el navegador y los riesgos residuales descritos en 9.3.4. El aporte del capítulo es mostrar la diferencia entre especificar un control y verificarlo.")
    bloque("Tabla 47, riesgos (#304)",
           "Cambia las filas RP03 y RP05 y agrega RP12. En todo el documento, donde «RY02» se use para el CRD alterable, escribe «RP12»: RY02 es «no ejecutar la validación con usuarios».")
    tabla("", [
        ["ID", "Riesgo", "Prob.", "Impacto", "Severidad", "Tratamiento"],
        ["RP03", "Envenenamiento de la base comunitaria", "Media", "Alto", "Alta", "Mitigar: los reportes no modifican dominios oficiales y se requieren tres para marcar en rojo. Residual: son anónimos"],
        ["RP05", "Falsificación de peticiones del lado del servidor", "Baja", "Alto", "Media", "Mitigar: se valida la dirección IP en cada conexión. Probado en PS-09"],
        ["RP12", "Alteración del puntaje CRD en el navegador", "Media", "Medio", "Media", "Aceptar y declarar: no usar el puntaje como medición fuera de una sesión supervisada"],
    ], pie="")
    bloque("12.1 Cifras (#3)", "Reemplaza dos frases.",
           "«El repositorio registra 50 incrementos versionados» → «El desarrollo se organizó en ocho incrementos, registrados en el Anexo N° 3».",
           "«15 funciones almacenadas con privilegios de definidor» → «15 funciones almacenadas, 13 de ellas con privilegios de definidor».")
    bloque("Tabla 50, objetivos (#311)",
           "Reemplaza las filas b), c), d), f) y g). La fila e) llega con la encuesta.")
    tabla("", [
        ["Objetivo", "Estado", "Resultado y evidencia"],
        ["b) Motor de detección", "Cumplido", "13 señales e integraciones activas (9.3.1 a 9.3.3)"],
        ["c) Núcleo formativo y CRD", "Cumplido con observación", "13 microcápsulas, 13 ejercicios y 24 ítems; PF-05 y PF-06 pasan; el CRD puede alterarse en el navegador (RP12)"],
        ["d) Red Protegida", "Cumplido con observación", "Aislamiento verificado en PS-01 a PS-08; códigos sin expiración ni límite de intentos"],
        ["f) Modelo de amenazas", "Cumplido con observación", "Amenazas modeladas y probadas; cinco fallos corregidos; quedan riesgos residuales (9.3.4)"],
        ["g) Desempeño del motor", "Cumplido", "Evaluación independiente de 100 enlaces; criterio de exhaustividad demostrado solo para amenazas listadas (9.3.1)"],
    ], pie="")
    bloque("12.4 Limitaciones",
           "Reemplaza las viñetas «Precisión estadística del motor…», «Integridad del puntaje CRD…», «Códigos de invitación…» y «Pruebas de seguridad propuestas no ejecutadas…» por estas cuatro.",
           "• **Detección de amenazas nuevas.** Las reglas propias detectaron el 70 % (IC 95 %: 56,2 a 80,9) de la muestra independiente; el 100 % del sistema desplegado depende de que los enlaces ya estén listados. La muestra fraudulenta fue mayoritariamente internacional.",
           "• **Integridad del CRD (RP12).** El puntaje se calcula y guarda en el navegador y puede alterarse.",
           "• **Códigos de invitación.** Son de seis caracteres, no expiran y no limitan los intentos.",
           "• **Alcance de las pruebas de seguridad.** El acceso cruzado se probó sobre una base local con los mismos archivos SQL; el límite de solicitudes opera por instancia; los reportes anónimos permiten envenenar sitios fuera de la lista oficial.")
    bloque("13 Conclusiones, párrafo técnico (#315)",
           "Reemplaza el párrafo que empieza «En la dimensión técnica…» completo.",
           "En la dimensión técnica, una evaluación independiente sobre 100 enlaces mostró que el sistema desplegado detectó los 50 fraudulentos sin falsos positivos, resultado que depende de que ya estuvieran listados por servicios de reputación; las reglas propias detectaron 35 (70 %), bajo el criterio de 85 %. Las pruebas de seguridad confirmaron el aislamiento entre grupos en una base local y detectaron cinco fallos —falsificación de peticiones del lado del servidor, envenenamiento de la base comunitaria, entradas no validadas, ausencia de cabeceras y de límite de solicitudes—, que se corrigieron. Permanecen la posibilidad de alterar el CRD en el navegador y la falta de expiración de los códigos de invitación.")
    bloque("13 Conclusiones, líneas futuras",
           "En el párrafo «En síntesis…», borra «la ejecución de las pruebas de seguridad pendientes,».")

    capitulo("Anexo N° 3")
    nota(doc, "Reemplaza el Anexo 3 completo. El actual tiene un campo sin rellenar y describe una "
              "corrección de políticas (I7) que no existe en el repositorio. Si tienen un tablero o "
              "actas de reunión, mándenlos y los incorporo.")
    todos, prod = anexo3()

    capitulo("Referencias y citas (#319)")
    nota(doc, "Lista de trabajo, no se pega salvo las entradas nuevas.")
    tabla("", [
        ["Acción", "Detalle"],
        ["Borrar de la lista", "Álvarez et al. (2024); The React Team (2024); NIST (2018); Senado de la República (2026). No quedan citadas"],
        ["Corregir en el texto", "«WebSocket (MDN contributors, 2026d)» → 2026c. «server-sent events (MDN contributors, 2026c)» → 2026b"],
        ["Corregir en el texto", "«n.d.» → «s.f.» (3 casos, en Supabase y OpenJS)"],
        ["Corregir en el texto", "Dentro de paréntesis usar «&»: «Bada & Nurse, 2019», «INE & Subsecretaría…, 2026»"],
        ["Corregir en el texto", "«(W3C, 2023)» → «(World Wide Web Consortium [W3C], 2023)»"],
        ["Agregar cita", "Donde se menciona OWASP en 5.4: «(OWASP Foundation, 2021)». Donde se usan intervalos de Wilson en 9.3.1: «(Wilson, 1927)»"],
        ["Verificar", "Liaqat et al. (2024): no lo encontré en la búsqueda. Si no tienen el enlace o el PDF, quiten la entrada y sus citas"],
    ], pie="")
    nota(doc, "Entradas nuevas o corregidas (sí se pegan, en orden alfabético):")
    p("Benavides, E., Fuertes, W., Sánchez, S., & Nuñez-Agurto, D. (2020). Caracterización de los ataques de phishing y técnicas para mitigarlos: Una revisión sistemática de la literatura. Ciencia y Tecnología, 13(1), 97–104. https://doi.org/10.18779/cyt.v13i1.357")
    p("Ley N.º 21.855. (2026, 23 de noviembre). Modifica la Ley N.º 21.719, sobre protección y tratamiento de datos personales. Diario Oficial de la República de Chile.")
    p("PostgreSQL Global Development Group. (2026). Row security policies. PostgreSQL Documentation. https://www.postgresql.org/docs/current/ddl-rowsecurity.html")
    p("Visa. (s.f.). Datos de Visa muestran crecimiento en el gasto durante Black Friday y Cyber Monday 2025 en América Latina y el Caribe. https://www.visa.com.mx/acerca-de-visa/sala-de-noticias/notas-de-prensa/visa-datos-crecimiento-gasto-black-friday-cyber-monday-2025-america-latina-caribe.html")
    nota(doc, "Antes de entregar, abran los cuatro enlaces y copien el título oficial de la Ley 21.855 desde bcn.cl.")

    doc.save(sys.argv[1])
    print("escrito:", sys.argv[1], "| registros", todos, "| de producto", prod)


if __name__ == "__main__":
    main()
