# Evaluación prospectiva del analizador — protocolo

Escrito el 17-dic-2026, **antes de descargar los datos**. Lo que dice este archivo no se cambia después de ver resultados; si algo se cambia, se anota abajo con fecha y motivo.

## Por qué hace falta

Las tres mediciones anteriores no sirven como cifra de desempeño:

| Medición | Problema |
|---|---|
| 77 enlaces, 94,7 % | Es el conjunto con el que se afinaron las reglas. |
| 45 enlaces, 86,4 % | Subió de 72,7 % al corregir las reglas mirando esos mismos fallos. |
| 100 enlaces del 8-dic | VirusTotal detectó las 50 estafas y VirusTotal incluye a OpenPhish, de donde salió la muestra. Los 50 legítimos eran instituciones grandes y antiguas. |

Además, el 17-dic se corrigieron reglas mirando una sonda de 16 sitios y la muestra del 8-dic, que por eso ya tampoco son independientes.

## Qué se mide

Tres capas, por separado, sobre la misma muestra:

1. **Reglas locales**: `analyzeLocally()`, sin red.
2. **Motor propio completo**: el pipeline de `/api/analyze` con antigüedad del dominio, certificado, DNS e imitación, **sin** Safe Browsing ni VirusTotal.
3. **Sistema completo**: lo anterior **con** Safe Browsing y VirusTotal, como en producción.

Y una cuarta cifra, la que dice cuánto aporta Fishin't: **exhaustividad de la capa 2 sobre las estafas que, en el momento del análisis, ni Safe Browsing ni VirusTotal conocían** (ningún motor de VirusTotal las marca como maliciosas y Safe Browsing no las tiene).

La base comunitaria no se mide: el servidor de prueba corre sin Supabase.

## Muestra

- **Estafas**: el feed público de OpenPhish (`feed.txt`) del día del análisis. Una URL por dominio, para que una campaña con 40 direcciones no pese 40 veces. Hasta 200, al azar con semilla fija.
- **Legítimos**: 300 dominios `.cl` al azar (semilla fija) de la lista Tranco del día (Le Pochat et al., NDSS 2019), que incluye sitios pequeños, no solo instituciones grandes. Se registra el rango para separar por tamaño: ≤10 000, 10 001–100 000, >100 000.
- **Semilla**: 20261218.

## Procedimiento

1. **Motor congelado.** Antes de empezar, `evaluar.ts` guarda la huella SHA-256 de los archivos del motor y se detiene si cambian a mitad de camino. Nada se corrige mirando esta muestra.
2. Cada enlace se analiza **el mismo día** en que se descargó el feed, con las capas 2 y 3 en dos servidores locales de prueba (sin Supabase, sin Gemini).
3. Pausa de 16 s entre enlaces para respetar el límite gratuito de VirusTotal (4 por minuto).
4. Las estafas cuyo dominio ya no existe al momento del análisis se informan aparte: detectarlas porque "no existen" no dice nada del motor.

## Cómo se informa

Para cada capa: exhaustividad, tasa de falsos positivos y precisión, con intervalo de confianza de Wilson al 95 %. Además:

- falsos positivos por estrato de tamaño;
- exhaustividad sobre estafas chilenas (`.cl` o marca chilena), si hay suficientes;
- la lista completa de falsos positivos y falsos negativos.

**Metas de §3.2.4**: exhaustividad ≥ 85 % y falsos positivos ≤ 10 %. Se informa si se cumplen o no, sin reinterpretarlas.

## Limitaciones declaradas de antemano

- OpenPhish es mayormente internacional: la cifra sobre estafas chilenas, si sale, tendrá un intervalo ancho.
- Las etiquetas no son perfectas: un dominio de Tranco puede estar comprometido y una entrada de OpenPhish puede ser un error. Cada falso positivo se revisa a mano y lo que se encuentre se informa, sin quitarlo de la cifra principal.
- "El mismo día" no es "minuto cero": OpenPhish publica estafas que ya detectó, así que Safe Browsing y VirusTotal parten con ventaja. La cuarta cifra es la más cercana a lo que pasa con una estafa nueva.

## Cambios a este protocolo

- **17-dic-2026, de procedimiento, no de motor ni de muestra.** La cuota gratuita de VirusTotal es de 500 consultas por día (se renueva a las 00:00 UTC, 21:00 de Chile) y la muestra completa necesita 500 sin dejar nada para la app en producción. Por eso se corrieron las 200 estafas y 278 legítimos el 17-dic (madrugada) y los 22 legítimos restantes tras la renovación de la cuota. Se agregaron a `evaluar.ts` las opciones `--solo` y `--maximo` para eso.
- **17-dic-2026, de procedimiento.** Para poder seguir trabajando en el proyecto sin tocar la medición, los servidores de prueba se pasaron a una copia del repositorio con el mismo código y la misma compilación (`congelado/`). Antes de cambiar se comprobó que la copia da resultados idénticos en 7 enlaces, y `evaluar.ts` verifica la misma huella del motor (427c403939a4…).
- **17-dic-2026, privacidad (después de analizar las 200 estafas).** 4 enlaces de estafa traían el correo de una posible víctima. En `muestra.jsonl` se reemplazó por `[CorreoElectronico]`. Los resultados ya estaban medidos sobre los originales y no cambian; con el marcador, el veredicto local de esos 4 casos es el mismo.
