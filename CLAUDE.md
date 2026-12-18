# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> El código, comentarios y la UI de este proyecto están en **español (Chile)**. Mantén ese idioma al escribir código nuevo, mensajes de UI y comentarios.

## Comandos

```bash
npm install
npm run dev      # desarrollo en http://localhost:3000
npm run build    # verificar compilación ANTES de commitear (no hay tests)
npm run lint     # eslint-config-next
npm run benchmark # mide el motor de detección contra el banco etiquetado
```

No hay suite de tests. La verificación previa a un commit es `npm run build`. El deploy es automático en Vercel al hacer `git push origin main`.

## Qué es

**Fishin't** — app web SaaS anti-phishing enfocada en Chile (proyecto universitario). Analiza enlaces sospechosos, enseña a identificar estafas y reporta amenazas que alimentan una base de datos comunitaria. Mobile-first.

Stack: **Next.js 14 (App Router) + TypeScript + Tailwind + Supabase (Auth/Postgres/RLS)**, deploy en Vercel, IA opcional con Google Gemini.

## Arquitectura — lo que hay que entender

### El motor de análisis es el corazón del producto

`src/lib/analysis.ts` es código **determinista compartido entre cliente y servidor**. Filosofía clave: **un enlace desconocido NO se asume seguro**. El scoring parte de 100 y resta por señales de riesgo; solo dominios en `SAFE_DOMAINS` (whitelist oficial chilena/global) llegan a "seguro pleno" (95). Un dominio desconocido sin señales queda en 80 (safe pero no perfecto). Produce:
- `anatomy` (estructura del enlace), `signature` (para comparar "similares"), `rawScore` interno 0–100, y `riskLevel` cualitativo (`safe`/`suspicious`/`dangerous`).
- **La UI muestra SOLO el resultado cualitativo.** El número y la barra se ocultan a propósito — la lógica de puntaje sigue viva por dentro (no la borres).

Detalle no obvio: las marcas suplantadas cortas (`tag`, `bci`, `sii`, `bch`, `cmr`, `bono`) usan `matchesBrand()` con **límites de palabra** para evitar falsos positivos (p. ej. "instagram" contiene "tag"). Las needles ≥5 chars usan substring simple.

### La API route orquesta, el motor decide

`src/app/api/analyze/route.ts` (`POST {url}`, runtime `nodejs`) combina en paralelo (`Promise.all`):
1. Heurística determinista de `analysis.ts`.
2. **Expansión** best-effort del acortador — sigue redirects reales con `fetch` HEAD manual (5 hops, timeout 4s) y toma el **peor** puntaje entre origen y destino (`mergeWorst`).
3. **Base comunitaria** — RPC `match_threats` (coincidencia `exacto` o `similar`).
4. **Inteligencia de amenazas externa** — `checkSafeBrowsing` (Google Safe Browsing v4) y `checkVirusTotal` (VT v3), cada una detrás de su API key; sin keys, no-op. `applyThreatIntel` **consolida con umbral**, no con un simple "alguien lo marcó": VirusTotal necesita **≥2 motores `malicious`** para forzar `dangerous`; 1 solo `malicious` o ≥2 `suspicious` restan 30 **solo si el analizador ya encontró otra señal**; si el enlace venía limpio quedan como aviso y el color no cambia (resta 10: 80 → 70); 1 solo `suspicious` se ignora. Hasta el 17-dic-2026 restaban 30 siempre, y 80 − 30 = 50 ponía en amarillo cualquier sitio limpio: en la evaluación prospectiva fueron 6 falsos positivos y ninguna estafa dependía de esa señal. Safe Browsing **sí** es autoritativo con una coincidencia, y la diferencia es deliberada: no es una votación entre ~70 motores heterogéneos sino una lista curada por un proveedor que responde por ella. Antes bastaba 1 motor de 70 para condenar, lo que choca con el criterio de ≤10 % de falsos positivos de §3.2.4 (revisión del profesor, nov-2026).
5. **Antigüedad del dominio** — `getDomainAgeDays` penaliza proporcionalmente: ≤30d −45, ≤90d −30, ≤180d −15; si no hay dato, no penaliza. Dos vías según el TLD, ambas verificadas contra los registros reales:
   - **gTLD** → RDAP sobre `rdap.org`. **El User-Agent es obligatorio** (sin él, 403).
   - **`.cl`** → NO tiene RDAP (ni en el bootstrap de IANA ni en NIC Chile), pero `whois.nic.cl:43` sí entrega `Creation date`. Se consulta por TCP con `node:net`. De esa respuesta se extrae **solo la fecha**: incluye el nombre del titular y no se registra ni almacena (§5.1, Ley 19.628).
6. **Cadena de confianza TLS** — `validarCadenaTlsConReintento` abre un handshake con `rejectUnauthorized: true` y mira solo si falla la **validación** (vencido, autofirmado, emitido para otro dominio). Es señal **corroborante**, como la antigüedad: resta 40 si el motor ya encontró otras señales; si es lo único, queda como aviso sin cambiar el color (resta 10, para que un único motor de VirusTotal posterior sepa que no está solo). Razón medida (evaluación prospectiva del 17-dic-2026): causaba 10 de los 12 falsos positivos del motor propio y no aportó ninguna de las 194 detecciones; en 6 de esos 10 el certificado fallaba solo en el dominio sin `www.` (prochile.cl) y en 1 faltaba un intermedio que el navegador completa solo (Node no lo hace). Un host que no resuelve no dice nada → null. **Ojo:** `normalizeUrl` quita el `www.`, pero muchos dominios resuelven solo con él (`bancoestado.cl` da ENOTFOUND), por eso se usa el host original y se reintenta con `www.`. No se usa la antigüedad del certificado: Let's Encrypt renueva cada 90 días, sería ruido.
7. **IA opcional (Gemini)** — solo si existe `GEMINI_API_KEY`; enriquece categoría/resumen. Sin la key, la app funciona igual con pura heurística. **Gemini recibe solo la anatomía** (host, TLD, acortador, marca imitada, señales), nunca la URL completa: la ruta y la query pueden llevar tokens o datos personales (§5.1, Ley 19.628). Y ojo con el encuadre: Gemini **explica** el veredicto en lenguaje simple, **no clasifica** — la clasificación es determinista. No hay ningún modelo entrenado en el producto, y afirmar lo contrario es el error que el profesor marcó en la tesis.

**La respuesta dice qué fuentes respondieron y cuándo** (`fuentes` y `analizadoEn`), y `analizar/` lo muestra bajo el veredicto. Si Safe Browsing, VirusTotal o la comunidad fallan o agotan su cuota, el resultado sale con las demás y la pantalla lo dice («No respondió: …»): antes era una degradación silenciosa, que marcó el profesor. Un 404 de VirusTotal **no** es falla: es VirusTotal diciendo que no conoce el enlace. El veredicto lleva su hora porque un enlace puede cambiar después de revisado. A VirusTotal solo se le **consulta** (`GET /api/v3/urls/{id}`), nunca se le envía el enlace a escanear.

### El ciclo comunitario (reportar → detectar)

Al reportar en `src/app/(app)/reportar/page.tsx`, se llama la RPC `register_threat` (`SECURITY DEFINER`) guardando la **firma** del enlace en `threat_signatures`. **Solo cuentan los reportes de cuentas, y cada cuenta cuenta una vez por enlace** (`threat_reporters`); el dominio lo deduce la base desde el enlace normalizado (`host_de_url`), no lo acepta del cliente. Un invitado puede reportar, pero el reporte queda solo en su historial local. `match_threats` devuelve los votos vigentes del enlace exacto y de otras direcciones del mismo sitio, y **`aplicarComunidad()` (en `analysis.ts`) decide qué hacer con ellos al FINAL del pipeline**, después de todas las señales técnicas: ver la regla en la sección de seguridad. Con 3 buzones sobre el mismo sitio el caso entra además a la **revisión humana** (ruta `revision/`, ver abajo). Esquema en `supabase/threat_signatures.sql`; tablas base (profiles, url_scans, reports, trigger de perfil, RLS) en `supabase/schema.sql`. Los **tres** SQL (`schema.sql`, `threat_signatures.sql`, `protected_networks.sql`) **deben ejecutarse a mano** en el SQL Editor de Supabase.

### La Red Protegida (seguridad delegada) — requiere cuenta

Módulo `red/` (§2.4.1.b de la tesis). Un **admin** crea una red y comparte un **código de invitación** (8 caracteres sin 0/O/1/I/L, generados con `gen_random_uuid()`, vigentes 7 días); los **protegidos** se unen con ese código. Cuando un protegido analiza en `analizar/` un enlace `suspicious`/`dangerous`, se registra una **alerta** (`recordAlert` en `src/lib/network.ts`) que el admin ve en su panel para intervenir a tiempo. Esquema y RPCs en `supabase/protected_networks.sql`: `create_protected_network`, `join_protected_network`, `get_my_network`, `get_network_members`, `get_network_alerts`, `record_member_alert`, `resolve_member_alert`, `get_my_alerts`, `leave_protected_network`, `remove_network_member`, `delete_protected_network`, `regenerate_invite_code`.

Patrón clave: RLS activo **sin políticas de SELECT directas** — todo el acceso pasa por funciones `SECURITY DEFINER` con chequeo interno de `auth.uid()`, para evitar la recursión de políticas cruzadas. `src/lib/network.ts` degrada a no-op si `getSupabase()` es `null` (modo demo).

Cuatro decisiones de este módulo que conviene no deshacer:

- **El protegido ve sus propias alertas** (`get_my_alerts`, sección "Tus alertas"). Que el admin sepa lo que te pasó y tú no, no se sostiene ni como producto —la alerta también es formativa para quien casi cae— ni frente a la Ley 19.628.
- **La Red no guarda NINGÚN dato de la persona: todo lo que muestra de ella sale de `profiles`.** Esta regla costó tres rondas de corrección y conviene no deshacerla. `get_network_members`, `get_network_alerts` y `get_my_alerts` hacen `LEFT JOIN public.profiles` y resuelven ahí el nombre y el teléfono; `network_members.display_name` y `member_alerts.member_name` quedan **solo como respaldo** para cuando el perfil está vacío o la cuenta ya se eliminó (`member_id` nulo). Hubo versiones intermedias con un `network_members.phone` propio y con el nombre leído de la copia congelada, y el resultado fue el mismo las dos veces: cambiar el dato en `/perfil` no se reflejaba en la Red. Por lo mismo el formulario de unirse **no pide nombre ni teléfono** — un campo que se escribe y no se usa es peor que no tenerlo.
- **El teléfono es `profiles.phone`, se edita solo en `/perfil`** y es opcional. Pertenecer a una red es lo que lo hace visible para el admin de esa red, y `/perfil` lo advierte en el propio campo. **La UI no imprime los dígitos en ninguna parte**: el botón "Llamar" los usa en el `href="tel:"` y la lista de miembros solo dice "Con teléfono" / "Sin teléfono". Sin teléfono el botón no finge: se muestra deshabilitado.
- **El admin no puede salir de su red**, solo eliminarla (`delete_protected_network`): salir dejaría a los protegidos creyéndose vigilados por nadie. Salir o ser eliminado **borra también las alertas de esa persona**, porque conservar su historial después de que se fue es retención sin motivo.
- **La alerta guarda solo el dominio** (`member_alerts.domain`), nunca la URL completa: la ruta y los parámetros pueden traer tokens o correos y quedaban asociados a la persona protegida. `recordAlert` recibe `anatomy.host` y la RPC lo recorta igual. El botón del panel dice "Analizar sitio", no "Analizar enlace".
- **`join_protected_network` devuelve un estado, no lanza error** (`ok` / `invalido` / `vencido` / `bloqueado`). Un `RAISE` deshace la transacción y con ella el registro del intento fallido, que es lo que limita la fuerza bruta (5 intentos fallidos cada 15 min por cuenta, `network_join_attempts`). No lo vuelvas a convertir en excepción.
- **Las alertas se refrescan solas** cada 30 s (`INTERVALO_REFRESCO_MS`) y al volver a la pestaña, solo con `visibilityState === "visible"`. Una alerta que aparece media hora tarde no sirve para intervenir a tiempo, que es el propósito del módulo.

> Si ya corriste una versión anterior de `protected_networks.sql`, **vuelve a ejecutarlo entero**: es re-ejecutable. `get_network_members` se hace `DROP` y se recrea porque cambió su tipo de retorno, y el archivo elimina la columna `network_members.phone` y la RPC `set_my_phone` de una versión intermedia que duplicaba el teléfono.

### Microcápsulas: la intervención en el momento crítico

Cuando el analizador marca un enlace (`riskLevel !== "safe"`), `analizar/` renderiza `<Microcapsula>` con la microcápsula **del indicador dominante de ESE enlace** (paso 6 del flujo, §5.1). El contenido vive en `src/lib/data/microcapsulas.ts` (13 indicadores) y `seleccionarMicrocapsula()` fija la prioridad: comunidad > no existe > typosquat > homóglifo > IP > certificado > marca > dominio nuevo > acortador > TLD > subdominios > aleatorio > sin HTTPS.

Formato deliberado: **texto + evidencia del propio enlace + una pregunta, nunca video** — la fuente que cita §5.2 (Kumaraguru et al., 2007) validó intervenciones breves y estáticas, y el público objetivo opera en móvil. Cada pregunta alimenta el componente C del CRD.

### La Cyber-Academy (`academia/`): las mismas cápsulas, por decisión propia

Las 13 microcápsulas tienen **dos puertas de entrada y un solo contenido**: el analizador (reactiva, cuando ya te llegó la estafa) y `/academia`, que las recorre ordenadas en **tres niveles**. La presentación está en `components/Capsula.tsx` (`<CapsulaFormativa>`), compartida por ambas; `components/Microcapsula.tsx` quedó como el envoltorio que elige el indicador dominante del enlace real.

- **Estructura** (`src/lib/data/academia.ts`): N1 *Señales a simple vista* (ip, tld, acortador, comunidad) → N2 *Leer el dominio* (marca, typosquat, aleatorio, sinHttps, noExiste) → N3 *Engaños que no se ven* (subdominios, homóglifo, certificado, dominioNuevo). El reparto **coincide con el `nivel` que ya tenía la pregunta de cada cápsula**, así que los pesos del componente C (básico=1/intermedio=2/avanzado=3) valen lo mismo se responda donde se responda.
- **Evidencia sin enlace real**: cada cápsula trae un `ejemplo` (enlace + contexto) que se pasa por `analyzeLocally()`, el mismo motor determinista. La evidencia que ve el usuario la produce el motor, no un texto escrito a mano; `ejemplo.servidor` solo rellena lo que el motor offline no puede saber (edad del dominio, cadena TLS, DNS, reportes). **Los enlaces de ejemplo están verificados contra el motor**: si cambias uno, comprueba que siga activando su indicador.
- **Progreso** (`src/lib/academia.ts`): la fuente de verdad de "cápsula hecha" es `fishintt_ejercicios`, el mismo almacén del CRD — por eso responder en el analizador la deja hecha en la Academy y al revés. Lo único propio es `fishintt_academia`, que guarda las pruebas de cierre.
- **Pruebas de cierre y desbloqueo**: cada nivel termina con una prueba (4/5/4 ítems, `aciertosParaAprobar` = 75 %) **sin retroalimentación por ítem**, por la misma razón que el instrumento de §3.2.3. Un nivel se completa con todas sus cápsulas respondidas **y** la prueba aprobada; el siguiente se abre ahí. La prueba se puede repetir y se guarda el **mejor** resultado (reintentar no debe cerrar lo ya abierto), pero para el CRD sigue contando **solo el primer intento**: por eso el mejor histórico y el resultado del intento actual son dos cosas distintas en la pantalla de resultado.

### El instrumento de medición del CRD (`evaluacion/`)

Ruta `/evaluacion`: aplica los 12 ítems del instrumento de §3.2.3 (4 básicos, 4 intermedios, 4 avanzados), en dos aplicaciones con ítems distintos — `PRE_TEST` y `POST_TEST` en `src/lib/data/evaluacion.ts`. Incluye comunicaciones **legítimas** de las mismas instituciones como distractores: si todos los ítems fueran fraude, el instrumento mediría desconfianza, no discernimiento. No hay retroalimentación por ítem (contaminaría una medición diagnóstica); las explicaciones van todas al final.

En el pre-test `U = 0` por definición del instrumento. **Defecto conocido del criterio de §3.2.4, comprobado empíricamente:** como ΔCRD puede crecer +350 solo por el componente de uso, un usuario con C=100 en ambas aplicaciones (cero aprendizaje) "cumple" el umbral de 150. Por eso `compararAplicaciones()` expone también `deltaC`, que es la ganancia de conocimiento aislada y la medida que sí evidencia aprendizaje.

### Validación: dos conjuntos y por qué importa la diferencia

Hay **dos** conjuntos y no son intercambiables:
- `benchmark/dataset.ts` (`npm run benchmark`) — 77 enlaces. Es el conjunto con el que se **afinaron** los indicadores, así que su cifra es optimista por construcción.
- `benchmark/holdout.ts` (`npm run validar`) — 45 enlaces derivados de las campañas de `scams.ts` e instituciones chilenas ausentes del primero, con vectores **evasivos** (hosting gratuito, WordPress comprometido, dominios limpios). Compara ambos y desglosa por dificultad.

Historia de la medición, que conviene no perder: la primera medición held-out dio **72,7 %** frente al 94,7 % del conjunto de afinamiento — una brecha de 22 puntos que confirmó que la cifra alta era optimista. Toda la falla estaba en la categoría evasiva (1/7). Tras agregar detección de **marca en la ruta** y **hosting gratuito**, subió a 86,4 % sin costar ni un falso positivo.

**El 86,4 % ya no es held-out limpio**: esas mejoras se diseñaron mirando esos fallos. Para una cifra defendible hace falta una muestra de un repositorio público verificado (OpenPhish / PhishTank), como pide §3.1.2.b. Y el benchmark corre **offline**: dos de los fallos restantes sí los detecta la antigüedad de dominio en el pipeline real.

**Las mediciones independientes (17-dic-2026), con el motor congelado por huella (427c40…) y protocolo escrito antes de juntar datos**, viven en `benchmark/prospectiva/` y `benchmark/csirt/`. Son las cifras que valen para la tesis:
- *Prospectiva*: 200 estafas de OpenPhish del día + 300 sitios `.cl` al azar de Tranco. Motor propio 72,7 % de exhaustividad / 4,3 % FP; sistema completo 100 % (circular: VirusTotal agrega OpenPhish) / 8,0 % FP. Solo 1 de 194 estafas era desconocida para las listas.
- *CSIRT*: 150 enlaces de 138 alertas chilenas (17-jun a 17-dic-2026). Reglas 24,0 %; motor propio 32,7 % (vivos); sistema completo 76,6 %. **El motor no representa las campañas chilenas**: conoce solo 11 marcas y muchas estafas usan plataformas o dominios limpios.
Ambas muestras ya se miraron para proponer mejoras, así que una mejora del motor se mide con datos nuevos, no con estas.

### El banco de pruebas del motor (`benchmark/`)

`npm run benchmark` corre el motor **determinista** (sin red, sin API keys) contra 77 enlaces etiquetados, ponderados a Chile (69 nacionales / 8 internacionales), y reporta precisión, exhaustividad y falsos positivos contra las metas de §3.2.4 (recall ≥85 %, FPR ≤10 %). Estado actual: **94,7 % recall / 0 % FP**. Corre con `node --experimental-strip-types`, por eso los imports llevan extensión `.ts` y `benchmark/` está excluido del `tsconfig.json`.

Dos advertencias que deben acompañar cualquier cita de estas cifras: los indicadores se afinaron sobre el mismo conjunto que se mide (falta un set de validación held-out), y los enlaces de phishing son curados a partir de campañas chilenas documentadas, no capturas de un feed en vivo.

### Entrada libre — la cuenta es OPCIONAL

La app es **gratuita y no comercial** (decisión de nov-2026: no habrá versión de pago; ver §2.8 del informe, que pasa de "modelo de negocio" a "modelo de sostenibilidad"). Esa decisión además **cumple** los términos de Safe Browsing y VirusTotal, cuyos niveles gratuitos prohíben el uso comercial.

La landing (`/`) entra directo a `/home` ("Entrar gratis") sin muro de login. Analizar, aprender, ejemplos y reportar funcionan **sin cuenta** (el reporte de un invitado queda en su historial, pero no entra a la base comunitaria). La **única** función que exige cuenta es la **Red Protegida** (`red/`), porque vincula identidades. El producto se describe así: **Consulta** (sin cuenta) y **Red** (con cuenta).
- `src/lib/session.ts`: `isLoggedIn()` / `getStoredUser()` son la fuente de verdad de "hay cuenta activa" (existe `sessionStorage.fishintt_user` **con email**). Un invitado no lo tiene.
- Home y perfil saludan "Invitado" y muestran CTA de "Crear cuenta" si no hay sesión.

### Modo demo vs. Supabase real — patrón crítico

`getSupabase()` en `src/lib/supabase.ts` devuelve `null` si faltan las env vars **o si se llama en el servidor** (`typeof window === "undefined"`). Todo el código cliente maneja el caso `null` como **modo demo**: usa `sessionStorage` y login `admin@admin.cl` / `admin`. Por eso:
- Nunca asumas que `getSupabase()` devuelve un cliente; siempre chequea `null`.
- La lógica que necesita Supabase en el servidor usa `createClient` de `@supabase/supabase-js` directo con la anon key (ver `serverSupabase()` en la API route), NO `getSupabase()`.

### Auth (Supabase, con confirmación por email) — opcional

- Registro: `signUp` con `emailRedirectTo` a `/login`. El perfil se crea solo vía trigger `handle_new_user`.
- Recuperación: `resetPasswordForEmail` se llama desde el **cliente** (`reset-password/page.tsx`).
- Nueva contraseña (`reset-password-confirm/page.tsx`): flujo **PKCE** con `exchangeCodeForSession` (`?code=`). El enlace del correo **debe abrirse en el mismo navegador** donde se solicitó (limitación de PKCE).

### Actividad e insignias

`src/lib/activity.ts` cuenta en `localStorage` (`fishintt_activity`); los reportes se cuentan desde `fishintt_reports`. `computeBadges()` define los umbrales de las 4 insignias (Protector/Reporter/Educador/Elite). `computeCrd()` implementa el **CRD** con la fórmula operacional de la tesis (§3.2.1): `CRD = 10·(0,65·C + 0,35·U)`, donde `U` sale de la actividad (`computeU`) y `C` del conocimiento demostrado en ejercicios (`computeC` en `src/lib/ejercicios.ts`, ponderado básico=1/intermedio=2/avanzado=3, conservando **solo el primer intento** por ítem). Escala: Vulnerable <400, En formación <600, Resiliente <800, Experto ≥800. Se muestra en `perfil/`. `profiles.crd_score` está reservada para persistirlo. Se incrementa en `analizar/` (cada análisis) y con la marca "visto" de la zona formativa (`academia/`, `academia/[nivel]` y `educacion/` llaman a `markEducationViewed`; la insignia "Educador" depende de eso, por eso la Academy también la marca y no solo `educacion/`). Los ítems que alimentan `computeC` son las preguntas de las 13 cápsulas más los 13 de las pruebas de cierre.

### Rutas y tema

- `src/app/(app)/` es la zona autenticada — su layout añade `BottomNav`. Rutas: home, analizar, academia (+ `academia/[nivel]`), ayuda, educacion, ejemplos, evaluacion, perfil, red, reportar, revision. `revision/` es solo para el equipo y no está en el `BottomNav`: se entra desde `/perfil`.
- El `BottomNav` tiene **cinco pestañas y no debe crecer** (es el máximo cómodo en móvil). "Aprende" apunta a `/academia`, que es la puerta de toda la zona formativa: `educacion` (material de referencia), `ejemplos` y `evaluacion` cuelgan de ella y se marcan en el nav con el campo `extra` del item.
- Tema claro/oscuro gestionado por `components/ThemeProvider.tsx` (`localStorage` `fishintt_theme`, clase `dark` en `<html>`). El modo oscuro vive en `globals.css` con jerarquía de superficies.

### Seguridad: lo que las pruebas PS encontraron (no deshacer)

`npm run seguridad` corre PS-01 a PS-08 (acceso cruzado, con los SQL reales sobre PGlite), PS-16 y PS-17 (códigos de invitación y alertas con solo el dominio), el filtro anti-SSRF, PS-10 (envenenamiento) y PS-18 (revisión humana). `scripts/seguridad/ps-http.mjs` cubre SSRF, entradas, cabeceras y límite de solicitudes contra un servidor corriendo. Los registros van en `docs/evidencia/`. En diciembre 2026 fallaban SSRF, envenenamiento, cabeceras, límite y JSON roto; quedaron corregidos así:

- **Toda conexión hacia un enlace del usuario pasa por `src/lib/server/red-segura.ts`** (`headSeguro`, `lookupPublico`). No usar `fetch` directo contra la URL analizada: es SSRF.
- **El color lo decide el analizador; la comunidad solo agrava lo que el analizador ya marcó.** Regla de `aplicarComunidad()`: con 3 buzones o más (`UMBRAL_REPORTES`) y ≥70 % de votos «estafa» (`ACUERDO_MINIMO`), un enlace que el analizador ya vio sospechoso pasa a peligroso. Si el analizador no halló señales, el color **nunca** cambia: con 3 buzones o más en ese enlace exacto se muestra un aviso aparte, y con menos, nada. Los votos de otras páginas del mismo sitio no generan aviso (un reporte no contagia al dominio), los oficiales no cambian nunca, y «Creo que es legítimo» (`votar_legitimo`) solo deshace lo que agregó la comunidad.
  - Historia: hasta el 16-dic-2026 los reportes eran anónimos y cada llamada sumaba (una persona marcaba en rojo un sitio con 3 llamadas; lo marcó el profesor). El 16-dic se exigió cuenta, pero PS-10 solo revisaba el rojo y dejó pasar que **una sola cuenta ponía en amarillo un sitio y todo su dominio, con 300 sitios en medio segundo**. El 17-dic quedó la regla actual.
  - En la base (`threat_signatures.sql`): un voto por **buzón**, no por cuenta (`buzon_de_correo` quita puntos y «+alias» de Gmail y el «+alias» del resto; se calcula al contar, no se guarda), vigencia de **30 días**, y **10 enlaces por cuenta cada 24 h** (`register_threat` rechaza con código `54000`). `threat_signatures` no es legible directamente (solo vía `match_threats`).
  - Riesgo residual declarado: quien controle 3 buzones reales distintos puede pasar a rojo un sitio que el analizador ya veía sospechoso, y poner el aviso aparte sobre uno limpio. Ningún servicio con registro gratuito es inmune; PhishTank y Netcraft lo cierran con revisión humana, y desde el 17-dic aquí también (siguiente punto), pero **solo si alguien revisa**: sin equipo activo el riesgo queda igual.
- **Revisión humana de los reportes** (`revision/`, `src/lib/revision.ts`, sección «Revisión humana» de `threat_signatures.sql`). Con 3 buzones distintos con voto «estafa» vigente sobre el mismo **sitio** (en acortadores, sobre el mismo **enlace**), `register_threat` abre un caso en `revisiones`. Las cuentas del equipo están en `equipo_revision` y **se agregan a mano** en el SQL Editor; nadie puede sumarse desde la app. Lo que no conviene deshacer:
  - **«Pendiente» no cambia nada.** Si nadie revisa, la app funciona exactamente como sin equipo. Por eso la UI nunca promete plazos («está en la cola de revisión», no «lo revisamos en 24 h»): es el mismo error que el «Operador humano» que se quitó de `ayuda/`.
  - **«Confirmado» es lo único que pone en rojo un sitio sin señales** (estafa alojada en un sitio limpio o hackeado) y vale para todo el sitio, también páginas que nadie reportó. Vence a los **90 días**; los sitios oficiales no cambian nunca.
  - **«Descartado» anula a los buzones, no a una fecha.** Los votos de quienes reportaron el sitio quedan con `threat_reporters.anulado = true` y ese buzón ya no cuenta **en ese sitio**, aunque vuelva a votar, use otro alias del mismo Gmail o reporte otra página. Una versión intermedia solo ignoraba los votos anteriores a la decisión y los mismos 3 atacantes reabrían el caso al día siguiente (PS-18h). Con 3 buzones **nuevos** el caso vuelve a la cola.
  - **El equipo no ve quién reportó**: `get_revisiones` entrega conteos y hasta 5 enlaces **sin parámetros** (la query puede traer tokens o correos). El panel los muestra desactivados (`hxxps`, `[.]`) y manda a revisar en urlscan.io o VirusTotal, que visitan el sitio por quien revisa.
  - `match_threats` entrega la decisión en una fila aparte (`match_type = 'revision'`) **al final**, porque la versión anterior de la app lee la fila «exacto» o la primera.
- **Las funciones de Postgres se ejecutan por `PUBLIC` por omisión.** Para limitar una RPC a cuentas no basta `GRANT ... TO authenticated`: hay que `REVOKE ... FROM PUBLIC, anon`.
- El límite de `/api/analyze` (30/min) vive en memoria de cada instancia; no es global.

## Gotchas

- **No prometer en la UI lo que el producto no hace.** `operador/` se renombró a **`ayuda/`** y se le quitaron el "Asistente IA" y el "Operador humano": ambos eran botones muertos, y una mesa de ayuda no va a existir porque el proyecto es gratuito y sin ingresos. Quedó el protocolo de emergencia (Ley 20.009 + PDI) y las FAQs, que sí están respaldados. En la misma pasada se corrigieron dos FAQs de `education.ts` que mentían: una decía que "nuestro equipo" revisa los reportes (son automáticos, vía `register_threat`) y otra que se aplica "un modelo de inteligencia artificial entrenado" (no existe tal modelo). Prometer un chat que no responde, en una app de seguridad, destruye la confianza que el producto busca construir — y además le da la razón al evaluador que marca afirmaciones sin respaldo.

- **No corras `npm run build` con el dev server levantado**: el build sobrescribe `.next` y el server dev queda roto con `Cannot find module './NNN.js'`. Hay que detenerlo, borrar `.next` y reiniciar.
- **Compartir con Fishin't**: `public/manifest.json` declara `share_target` apuntando a `/analizar`. Android suele mandar la URL dentro de `text` junto a otras palabras, por eso `extraerUrl()` la rescata con regex. `analizar/` usa `useSearchParams`, así que va envuelto en `<Suspense>`.


- **`next.config.mjs` NO debe llevar `output: 'export'`** — desactiva las API routes; la app corre como serverless en Vercel.
- **Un dominio que no resuelve nunca queda como "seguro".** `dominioResuelve()` comprueba DNS y, si el dominio no existe (NXDOMAIN definitivo), el veredicto se limita a sospechoso con el motivo "Este sitio no existe". Un timeout o un fallo del resolutor devuelven `null` y no penalizan: son problema nuestro, no del dominio. Como `normalizeUrl` quita el `www.` y muchos sitios solo resuelven con él, **se prueba también la forma alterna** antes de declarar que algo no existe — si no, `bancoestado.cl` (cuyo apex no tiene registro A) se marcaría como inexistente.
- **Falsos positivos corregidos el 17-dic-2026 (sonda de 16 sitios legítimos reales, 10 salían sospechosos).** No se arreglaron agregando los 10 a la lista, sino por clase:
  - **Palabras genéricas del rubro ≠ marca.** En `IMPERSONATED_BRANDS`, `needles` son nombres propios y `genericas` («autopista», «vespucio», «costanera», «correos», «impuestos», «subsidio», «bono») solo cuentan con otra señal estructural. Antes Vespucio Sur, Vespucio Norte y Autopista del Sol salían «imitando a TAG».
  - **Dominios propios de las marcas de la lista** en `SAFE_DOMAINS`: `correos.cl` (el sitio real de Correos de Chile salía imitándose a sí mismo), `santander.com`, `santanderconsumer.cl`, `mercadopago.com`, y la propia app.
  - **Hosting gratuito en dos listas.** `HOSTING_GRATUITO` (plataformas para desarrolladores: pages.dev, vercel.app…) sigue contando sola; `CONSTRUCTORES_SITIOS` (wixsite, weebly, blogspot, que usan PyMEs) necesita otra señal y si no, solo deja una advertencia (`sitioEnConstructor`).
  - **Gemini ya no puede fijar `brandImpersonated`.** Lo sobrescribía antes del puntaje (−45): la IA clasificaba, contra lo que dice la tesis.
  - Costo medido: en la muestra independiente del 8-dic las reglas propias bajan de 35/50 a 33/50 (dos fraudes en blogspot sin otra señal). Afinamiento y held-out sin cambio. Queda sin corregir, a propósito, el TLD: un sitio legítimo en `.xyz`/`.top`/`.online` sale sospechoso (`abc.xyz`).
- **Hay DOS detectores de imitación y son complementarios.** `findTyposquat()` en `analysis.ts` compara contra `SAFE_DOMAINS` (offline, instantáneo, solo ~60 dominios conocidos). `detectarLookalike()` en `src/lib/server/dominio.ts` NO usa lista: genera los vecinos tipográficos del dominio (vocal omitida, letra repetida, letra sobrante, transposición, homóglifos), resuelve cuáles existen por DNS y compara antigüedades. Marca solo si el vecino lleva >2 años y el sospechoso es mucho más nuevo. Así cubre hospitales, municipios y servicios públicos que ninguna lista va a tener completos — caso real: `incancr.cl` (12 días) imitando a `incancer.cl` (Instituto Nacional del Cáncer, 24 años). Cuesta ~2 s por el abanico de DNS, así que solo corre si el dominio es joven o de edad desconocida.
- **La antigüedad del dominio es señal CORROBORANTE, no acusatoria.** Si el motor ya halló otras señales, la edad las amplifica fuerte (≤30d −45, ≤90d −30, ≤180d −15). Si el enlace está limpio y lo único llamativo es la edad, solo ≤30 días genera advertencia (−25) y con lenguaje distinto. Razón: un dominio legítimo limpio parte en 80, así que la penalización más suave (−15) lo dejaba en 65, **bajo el umbral de 67** — es decir, toda PyME chilena con menos de 6 meses salía "sospechosa", y las microempresas son público objetivo (§2.2.2). El benchmark corre offline y **no** detecta esta clase de falso positivo: su FPR de 0 % se mide solo sobre dominios antiguos.
- **El veredicto "seguro" tiene dos formas y no se deben mezclar**: con un dominio de la whitelist (`isOfficialDomain`) la UI dice **"Sitio oficial"** porque efectivamente lo sabemos; en cualquier otro caso dice **"Sin señales de riesgo"**, porque el motor solo sabe que no halló nada y no detecta el 100 %. Un check verde que diga "Seguro" sobre un enlace no verificado le fabrica a la víctima la confianza que el estafador necesita.
- **El ícono y el logo son el MISMO arte** y viven en `public/`: `favicon.svg` (maestro 1024², a sangre, fondo hueso `#F5F5EF`), `favicon-32.png`, `apple-touch-icon.png` (180², PNG **opaco** — iOS no acepta SVG y rellena de negro la transparencia), `icon-192.png`, `icon-512.png`, y `logo.png` (copia de `icon-192` que usa el header). Si cambia el ícono hay que reemplazar **los seis**.
- **En el manifest los íconos van como `purpose: "any"`, NO `maskable`.** El arte ocupa ~75 % del lienzo y la zona segura de Android es el 80 % central, así que declararlo maskable recortaría el borde del aro rojo. Para un maskable de verdad haría falta componer `ic_launcher_foreground` (que sí trae el padding) sobre el fondo hueso, y eso el repo no lo tiene. Antes el manifest declaraba `"any maskable"` sobre un solo SVG, que era justamente esa sobredeclaración.
- **El logo** (`components/Logo.tsx`) usa `logo.png` envuelto en círculo con `overflow-hidden`, y la imagen ocupa **todo** el círculo (no el 75 %): el arte viene a sangre con su propio fondo, así que achicarlo mostraría el borde del cuadrado dentro del círculo. El recorte solo se come las esquinas vacías. No reemplazar el PNG por SVG ni quitar el fondo inline `#F5F5EF` (sin él se vuelve gris en dark mode mientras carga).
- El zip del generador trae además exportaciones `android/` e `ios/` que **no están versionadas**: la app es una PWA en Vercel y no hay build nativo.
- Colores marca: navy `#1A2657` (primario), rojo `#D42B2B` (peligro/logo). El rojo (`brand-*` en Tailwind) es solo para marca/peligro, no para acentos generales — el primario es `navy-*`.
- Datos duros de contenido (estafas reales, material educativo) viven en `src/lib/data/` (`scams.ts`, `education.ts`), no en las páginas.

## Variables de entorno

```bash
NEXT_PUBLIC_SUPABASE_URL=        # requerido para auth real (sin esto → modo demo)
NEXT_PUBLIC_SUPABASE_ANON_KEY=   # requerido
GEMINI_API_KEY=                  # opcional — activa enriquecimiento IA en /api/analyze
GOOGLE_SAFE_BROWSING_KEY=        # opcional — activa Google Safe Browsing en /api/analyze
VIRUSTOTAL_API_KEY=              # opcional — activa VirusTotal en /api/analyze
```

> **Dependencias:** Supabase está fijado (sin `^`) en `@supabase/supabase-js@2.45.4` / `@supabase/ssr@0.5.2`. NO subir a 2.10x: esa línea arrastra el paquete roto `@supabase/phoenix` (publish sin el `.mjs` que declara) y rompe el build de webpack.
