# Muestra chilena del CSIRT — protocolo

Escrito el 17-dic-2026, **antes de recolectar las alertas**. Hasta ese momento solo se había revisado el formato de una alerta (ACF26-01241) y cada cuánto se publican, para elegir la ventana de tiempo. Lo que dice este archivo no se cambia después de ver resultados; si algo se cambia, se anota abajo con fecha y motivo.

## Por qué hace falta

La evaluación prospectiva (`benchmark/prospectiva/`) no tuvo **ninguna** estafa chilena: OpenPhish es internacional. Fishin't es una app para Chile, así que la pregunta más importante quedó sin respuesta. Esta muestra da un **indicio**, no una cifra definitiva (ver limitaciones).

## Fuente

Alertas «Campaña Fraudulenta» (código `ACF26-`) del CSIRT Nacional (csirt.gob.cl, ANCI), publicadas entre el **17-jun-2026 y el 17-dic-2026**. Se recorren por código correlativo, desde la más reciente hacia atrás hasta salir de la ventana. Una alerta que redirige a otra se cuenta una sola vez.

De cada alerta se toman la fecha, la institución suplantada (el título) y **todos los indicadores de tipo URL**, con su comentario («URL sitio falso», «URL redirección», etc.). Los datos crudos no se guardan en el repositorio; `muestra.jsonl` lleva las direcciones desactivadas («hxxps», «[.]»).

## Muestra

- **Una dirección por host**, en orden aleatorio con semilla **20261218**, hasta **150**.
- **Se excluyen** los hosts que ya aparecen en el repositorio (`benchmark/*.ts`, `src/lib/data/*.ts`): si están ahí, las reglas pudieron afinarse con ellos.

## Qué se mide

Con el **mismo motor congelado de la evaluación prospectiva** (huella 427c403939a4…, servidores de la copia `congelado/`), para que las cifras sean comparables:

1. **Reglas locales** sobre **todas** las direcciones, vivas o caídas: solo miran el texto del enlace, que es lo que recibe la víctima.
2. **Motor propio sin listas** y 3. **Sistema completo**: solo sobre las direcciones cuyo dominio todavía existe al analizarlas.

Las capas 1 y 2 se corren el 17-dic. La 3 necesita la cuota de VirusTotal y se corre después de su renovación (21:00 de Chile). A diferencia de la prospectiva, los dos servidores **no** se consultan al mismo tiempo: hacerlo provocó dos resultados distintos por consultas simultáneas al WHOIS de NIC Chile.

Las correcciones del 17-dic (certificado y «1 motor de VirusTotal» como señales corroborantes) se informan aparte: se indica cuántas detecciones dependían solo de esas señales.

## Cómo se informa

Exhaustividad por capa con intervalo de Wilson al 95 %, y además:

- cuántas direcciones siguen vivas;
- desglose por institución suplantada, por tipo de indicador (sitio falso / redirección) y por alojamiento (dominio propio / plataforma o subdominio);
- aporte sobre las listas: vivas que ni Safe Browsing ni VirusTotal marcaban;
- la lista completa de direcciones no detectadas.

## Limitaciones declaradas de antemano

- **Sesgo a favor del motor.** Las reglas chilenas (marcas, palabras de captura) se diseñaron conociendo el estilo de las campañas locales, muchas documentadas por el propio CSIRT. Se excluyen los hosts repetidos, pero el estilo no se puede excluir. La cifra es un **techo optimista**, no una medición independiente.
- **Antigüedad.** Alertas de hasta 6 meses: muchas estarán caídas, y las listas ya las conocen (el CSIRT comparte sus indicadores). La capa 3 es circular y el aporte sobre las listas casi no se podrá medir.
- **Solo estafas.** No mide falsos positivos; para eso está la prospectiva, con 300 sitios `.cl`.
- **No es una muestra aleatoria de las estafas chilenas:** el CSIRT publica las campañas que le reportan o que detecta.
- El «sitio falso» es la página final. Lo que llega por SMS o correo puede ser otra dirección (redirección o acortador); por eso se informa por tipo de indicador.

## Cambios a este protocolo

Ambos se anotaron **antes de armar las muestras y de analizar ningún enlace**.

- **17-dic-2026, de procedimiento.** La primera recolección se detuvo a mano en ACF26-01005: la regla de parada no contaba las alertas que redirigen a otra (hubo 211 seguidas) y seguía bajando. Se retomó desde ACF26-01004 hacia atrás con la misma ventana y las mismas reglas (`--solo-atras`), hasta encontrar alertas anteriores al 17-jun. No cambia qué alertas entran. Resultado: 138 alertas, 205 indicadores de tipo URL.
- **17-dic-2026, muestra adicional.** El usuario aportó un listado recolectado en otra conversación (1.458 URLs y dominios de 872 alertas chilenas, 2019–2026). El 89 % sale del repositorio público del CSIRT en GitHub (`csirtcl/Fraude`, informes de 2022 a 2024). Se verificaron 15 entradas al azar contra los archivos originales: **15 de 15 coinciden**. Se usa como **muestra histórica separada**, sin mezclarla con la principal:
  - solo se mide la **capa 1** (reglas locales): casi todos esos sitios ya no existen, y las capas 2 y 3 dirían «no existe» o repetirían lo que las listas ya saben;
  - mismas reglas: una dirección por host, sin los hosts que aparecen en el repositorio y sin tope (es offline y no gasta cuota);
  - se desglosa por categoría (phishing / sitio fraudulento / fraude de crédito), por año y por entidad;
  - no se usan las IP, los remitentes ni los asuntos del listado: no los necesita el motor y los remitentes pueden ser cuentas de víctimas;
  - limitación propia: es aún más probable que las reglas se hayan diseñado conociendo estas campañas, así que la cifra es todavía más optimista que la de la muestra principal.
- **17-dic-2026, privacidad (después de las capas 1 y 2).** Algunos enlaces traían el correo de una posible víctima, en texto o en base64: 2 en la muestra principal, 16 en la histórica y 4 en la de OpenPhish (`benchmark/prospectiva/`). Se reemplazaron en los archivos por `[CorreoElectronico]` o `[CorreoBase64]`, como hace el propio CSIRT. Las capas 1 y 2 ya se habían medido sobre los enlaces originales y esas cifras no cambian. El marcador sí altera lo que miran las reglas (cambia el veredicto local en 2 casos de la principal y 1 de la histórica), así que no se vuelve a analizar el texto redactado. En la capa 3 esos 2 casos se **omiten**, para no enviar el correo de una víctima a VirusTotal ni a Google.
