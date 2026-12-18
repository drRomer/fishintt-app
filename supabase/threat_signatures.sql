-- =============================================================================
-- Fishin't — Base de datos comunitaria de amenazas (firmas de enlaces)
-- =============================================================================
-- Da "peso" a los reportes de cuentas: cada enlace reportado guarda su firma
-- y anatomía. El analizador consulta esta tabla para marcar como sospechosos
-- los enlaces iguales o SIMILARES a los ya reportados.
--
-- Cómo usar: Supabase Dashboard → SQL Editor → pega y ejecuta (Run).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- -----------------------------------------------------------------------------
-- Tabla: threat_signatures
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.threat_signatures (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  normalized_url TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  signature TEXT NOT NULL,
  anatomy JSONB DEFAULT '{}'::jsonb,
  risk_level TEXT NOT NULL DEFAULT 'suspicious'
    CHECK (risk_level IN ('safe', 'suspicious', 'dangerous')),
  score INTEGER NOT NULL DEFAULT 1 CHECK (score BETWEEN 1 AND 7),
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_threat_host ON public.threat_signatures(host);
CREATE INDEX IF NOT EXISTS idx_threat_signature ON public.threat_signatures(signature);

-- Antes de la corrección de diciembre 2026, cada llamada a register_threat
-- sumaba 1 al contador, sin cuenta, y quien llamaba elegía el dominio y la
-- firma. Una sola persona podía marcar en rojo un sitio legítimo con tres
-- llamadas, o atribuir un reporte a un dominio ajeno. Ahora:
--   * solo cuentan los reportes de cuentas (correo confirmado), y cada cuenta
--     cuenta UNA vez por enlace (threat_reporters);
--   * el dominio se deduce del enlace normalizado, no del parámetro;
--   * la tabla ya no es legible por cualquiera: se consulta solo con
--     match_threats, que devuelve el conteo y no las direcciones reportadas.
-- Los reportes anteriores no tienen autor identificable: quedan en
-- reportes_previos como registro y no cuentan para el veredicto.
-- El archivo es RE-EJECUTABLE.
-- -----------------------------------------------------------------------------
ALTER TABLE public.threat_signatures ALTER COLUMN report_count SET DEFAULT 0;
ALTER TABLE public.threat_signatures ADD COLUMN IF NOT EXISTS reportes_previos INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.threat_reporters (
  threat_id UUID NOT NULL REFERENCES public.threat_signatures(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (threat_id, reporter_id)
);

-- -----------------------------------------------------------------------------
-- Votos (diciembre 2026, segunda corrección). La prueba PS-10 mostró que una
-- sola cuenta ponía en amarillo un sitio legítimo y todo su dominio, y que
-- podía hacerlo con cientos de sitios seguidos. La regla nueva sigue lo que
-- hacen PhishTank, urlscan, VirusTotal y AbuseIPDB:
--   * el voto puede ser «estafa» o «legítimo» (contra-reporte);
--   * vale 30 días: una campaña vieja deja de pesar y un sitio limpiado se
--     recupera solo;
--   * cuenta un voto por BUZÓN, no por cuenta: tu.correo+1@gmail.com y
--     tucorreo@gmail.com son el mismo buzón (ver buzon_de_correo);
--   * cada cuenta puede votar en a lo más 10 enlaces cada 24 horas.
-- Qué hace la app con esos votos (el analizador decide el color; la comunidad
-- solo agrava lo que el analizador ya marcó) está en aplicarComunidad(), en
-- src/lib/analysis.ts.
-- -----------------------------------------------------------------------------
ALTER TABLE public.threat_reporters ADD COLUMN IF NOT EXISTS voto TEXT NOT NULL DEFAULT 'estafa';
DO $$ BEGIN
  ALTER TABLE public.threat_reporters
    ADD CONSTRAINT threat_reporters_voto_check CHECK (voto IN ('estafa', 'legitimo'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS idx_threat_reporters_cuenta
  ON public.threat_reporters(reporter_id, created_at);
-- true cuando el equipo DESCARTÓ los reportes del sitio: ese buzón ya no cuenta
-- en ese sitio, aunque vuelva a votar (ver «Revisión humana», más abajo).
ALTER TABLE public.threat_reporters ADD COLUMN IF NOT EXISTS anulado BOOLEAN NOT NULL DEFAULT false;

-- Migración única: lo que se contó antes sin autor pasa a reportes_previos.
-- Es idempotente: una fila con report_count > 0 y sin autores solo existe
-- antes de esta corrección.
UPDATE public.threat_signatures t
   SET reportes_previos = t.reportes_previos + t.report_count,
       report_count = 0
 WHERE t.report_count > 0
   AND NOT EXISTS (SELECT 1 FROM public.threat_reporters r WHERE r.threat_id = t.id);

-- -----------------------------------------------------------------------------
-- RLS activo y SIN políticas: nadie lee ni escribe estas tablas directamente.
-- La lectura pública que había permitía listar todas las direcciones
-- reportadas (que pueden traer tokens o correos en los parámetros).
-- -----------------------------------------------------------------------------
ALTER TABLE public.threat_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.threat_reporters ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Threat signatures are public to read" ON public.threat_signatures;

-- -----------------------------------------------------------------------------
-- Helper: dominio de una dirección (minúsculas, sin esquema, credenciales,
-- puerto ni "www."). Mismo criterio que normalizeUrl() en src/lib/analysis.ts.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.host_de_url(p TEXT)
RETURNS TEXT AS $$
  SELECT NULLIF(regexp_replace(
           lower(substring(trim(p) FROM '^(?:[a-zA-Z][a-zA-Z0-9+.-]*://)?(?:[^/?#@]*@)?([^/?#:]+)')),
           '^www\.', ''), '')
$$ LANGUAGE sql IMMUTABLE;

-- -----------------------------------------------------------------------------
-- Helper: buzón real de un correo. Gmail ignora los puntos y todo lo que va
-- después de «+», y la mayoría de los proveedores también ignora el «+algo».
-- Sin esto, una persona crea tres cuentas con un solo buzón en dos minutos.
-- Se calcula al momento de contar: no se guarda ningún dato nuevo de nadie.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.buzon_de_correo(p TEXT)
RETURNS TEXT AS $$
  SELECT CASE
    WHEN p IS NULL OR position('@' IN p) = 0 THEN NULL
    WHEN split_part(lower(trim(p)), '@', 2) IN ('gmail.com', 'googlemail.com')
      THEN replace(split_part(split_part(lower(trim(p)), '@', 1), '+', 1), '.', '') || '@gmail.com'
    ELSE split_part(split_part(lower(trim(p)), '@', 1), '+', 1) || '@' || split_part(lower(trim(p)), '@', 2)
  END
$$ LANGUAGE sql IMMUTABLE;

-- -----------------------------------------------------------------------------
-- Helper: votos vigentes (últimos 30 días) sobre un conjunto de enlaces, uno
-- por buzón. Si un buzón votó varias veces, vale su voto más reciente.
-- p_caso: todos los enlaces del sitio. Un buzón cuyos votos el equipo
-- DESCARTÓ en cualquier página del sitio no vuelve a contar en ese sitio, con
-- ninguna de sus cuentas (ver «Revisión humana», más abajo).
-- Solo la usan las funciones de este archivo.
-- -----------------------------------------------------------------------------
-- Una versión intermedia tenía un solo parámetro; con las dos, la llamada de un
-- argumento sería ambigua.
DROP FUNCTION IF EXISTS public.votos_vigentes(UUID[]);
CREATE OR REPLACE FUNCTION public.votos_vigentes(p_ids UUID[], p_caso UUID[] DEFAULT NULL)
RETURNS TABLE (estafa INTEGER, legitimo INTEGER) AS $$
  WITH votos AS (
    SELECT COALESCE(public.buzon_de_correo(u.email), r.reporter_id::TEXT) AS buzon,
           r.threat_id, r.voto, r.created_at, r.anulado
      FROM public.threat_reporters r
      LEFT JOIN auth.users u ON u.id = r.reporter_id
     WHERE r.threat_id = ANY(p_ids || COALESCE(p_caso, '{}'::UUID[]))
  ),
  ultimo AS (
    SELECT DISTINCT ON (v.buzon) v.voto
      FROM votos v
     WHERE v.threat_id = ANY(p_ids)
       AND v.created_at > NOW() - INTERVAL '30 days'
       AND NOT EXISTS (SELECT 1 FROM votos a WHERE a.anulado AND a.buzon = v.buzon)
     ORDER BY v.buzon, v.created_at DESC
  )
  SELECT (count(*) FILTER (WHERE voto = 'estafa'))::INTEGER,
         (count(*) FILTER (WHERE voto = 'legitimo'))::INTEGER
    FROM ultimo
$$ LANGUAGE sql STABLE SET search_path = public;

-- -----------------------------------------------------------------------------
-- Helper: ¿la cuenta llegó a su límite? A lo más 10 enlaces cada 24 horas.
-- Repetir o cambiar el voto en un enlace que ya votó no cuenta como uno nuevo.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.excede_limite_votos(p_uid UUID, p_normalized TEXT)
RETURNS BOOLEAN AS $$
  SELECT NOT EXISTS (
           SELECT 1 FROM public.threat_reporters r
             JOIN public.threat_signatures t ON t.id = r.threat_id
            WHERE r.reporter_id = p_uid AND t.normalized_url = p_normalized)
     AND (SELECT count(*) FROM public.threat_reporters r
           WHERE r.reporter_id = p_uid AND r.created_at > NOW() - INTERVAL '24 hours') >= 10
$$ LANGUAGE sql STABLE SET search_path = public;

-- Los helpers que leen votos o correos no son RPC: nadie los llama desde fuera.
-- PostgreSQL (y Supabase) conceden EXECUTE por omisión, así que se revoca.
REVOKE EXECUTE ON FUNCTION public.votos_vigentes(UUID[], UUID[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.excede_limite_votos(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: register_threat — voto «estafa» de una cuenta sobre un enlace
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_threat(
  p_url TEXT,
  p_normalized TEXT,
  p_host TEXT,
  p_signature TEXT,
  p_risk_level TEXT,
  p_score INTEGER,
  p_anatomy JSONB
)
RETURNS public.threat_signatures AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_host TEXT := public.host_de_url(p_normalized);
  v_firma TEXT := p_signature;
  result public.threat_signatures;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Inicia sesión para que tu reporte cuente para la comunidad';
  END IF;
  IF v_host IS NULL OR p_normalized !~* '^https?://' THEN
    RAISE EXCEPTION 'Enlace inválido';
  END IF;
  -- La firma lleva el dominio; se reescribe con el deducido del enlace para que
  -- nadie pueda atribuir su reporte a otro sitio. Las de acortador no lo llevan.
  IF v_firma IS NULL OR v_firma !~ '^(host|short):[^|]*\|' THEN
    RAISE EXCEPTION 'Firma inválida';
  END IF;
  IF v_firma LIKE 'host:%' THEN
    v_firma := 'host:' || v_host || substring(v_firma FROM '\|.*$');
  END IF;
  -- Código propio (54000, «límite excedido») para que la app muestre el motivo.
  IF public.excede_limite_votos(v_uid, p_normalized) THEN
    RAISE EXCEPTION 'Alcanzaste el máximo de 10 reportes en 24 horas' USING ERRCODE = '54000';
  END IF;

  -- El primer reporte crea la fila; los siguientes no la sobrescriben.
  INSERT INTO public.threat_signatures
    (url, normalized_url, host, signature, risk_level, score, anatomy, report_count)
  VALUES
    (left(p_normalized, 2048), p_normalized, v_host, v_firma, p_risk_level, p_score,
     COALESCE(p_anatomy, '{}'::jsonb), 0)
  ON CONFLICT (normalized_url) DO UPDATE SET updated_at = NOW()
  RETURNING * INTO result;

  -- Una cuenta vota una sola vez por enlace. Volver a reportar renueva el voto
  -- (y sus 30 días), o lo cambia si antes había dicho «legítimo».
  INSERT INTO public.threat_reporters (threat_id, reporter_id, voto)
  VALUES (result.id, v_uid, 'estafa')
  ON CONFLICT (threat_id, reporter_id) DO UPDATE SET voto = 'estafa', created_at = NOW();

  UPDATE public.threat_signatures t
     SET report_count = (SELECT v.estafa FROM public.votos_vigentes(ARRAY[t.id]) v)
   WHERE t.id = result.id
  RETURNING * INTO result;

  -- Con 3 buzones sobre el mismo sitio, el caso pasa a revisión del equipo.
  PERFORM public.encolar_revision(v_firma, p_normalized);
  RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Solo cuentas. PostgreSQL concede EXECUTE a PUBLIC por omisión: se revoca.
REVOKE EXECUTE ON FUNCTION public.register_threat(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_threat(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC: votar_legitimo — contra-reporte de una cuenta sobre un enlace que ya
-- tiene reportes. Solo puede deshacer lo que agregó la comunidad: la app nunca
-- deja «sin señales» un enlace que el analizador marcó (aplicarComunidad).
-- Devuelve un estado y no lanza error: ok / sin-cuenta / sin-reportes / limite.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.votar_legitimo(p_normalized TEXT)
RETURNS TEXT AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 'sin-cuenta';
  END IF;
  SELECT t.id INTO v_id FROM public.threat_signatures t WHERE t.normalized_url = p_normalized;
  IF v_id IS NULL THEN
    RETURN 'sin-reportes';
  END IF;
  IF public.excede_limite_votos(v_uid, p_normalized) THEN
    RETURN 'limite';
  END IF;

  INSERT INTO public.threat_reporters (threat_id, reporter_id, voto)
  VALUES (v_id, v_uid, 'legitimo')
  ON CONFLICT (threat_id, reporter_id) DO UPDATE SET voto = 'legitimo', created_at = NOW();

  UPDATE public.threat_signatures t
     SET report_count = (SELECT v.estafa FROM public.votos_vigentes(ARRAY[t.id]) v),
         updated_at = NOW()
   WHERE t.id = v_id;
  RETURN 'ok';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.votar_legitimo(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.votar_legitimo(TEXT) TO authenticated;

-- =============================================================================
-- Revisión humana (diciembre 2026). Cierra el riesgo que el código no puede
-- cerrar: quien controla varias cuentas reales. Es lo que hacen PhishTank y
-- Netcraft: un reporte es una SOLICITUD de revisión, y una persona decide.
--   * Con 3 buzones distintos (votos «estafa» vigentes) sobre el mismo SITIO,
--     el caso entra a la cola. En los acortadores el caso es el ENLACE: dos
--     enlaces de bit.ly no tienen nada que ver entre sí.
--   * «confirmado»: el sitio sale en rojo aunque el analizador no vea señales
--     (cubre la estafa alojada en un sitio limpio). Vale 90 días: los sitios de
--     estafa duran días y los dominios se vuelven a registrar.
--   * «descartado»: los buzones que habían votado en el sitio quedan anulados
--     ahí para siempre, aunque vuelvan a votar o usen otra cuenta del mismo
--     buzón. Con 3 buzones NUEVOS, el caso vuelve a la cola.
--   * «pendiente»: no cambia nada. Decide el analizador, igual que sin equipo.
--     Si nadie revisa nunca, la app funciona exactamente como antes.
--   * Los sitios oficiales no cambian nunca, decida lo que decida el equipo
--     (eso lo aplica aplicarComunidad, en src/lib/analysis.ts).
-- El equipo ve el sitio, los conteos y los enlaces reportados SIN parámetros
-- (la query puede traer tokens o correos), nunca quién reportó.
-- =============================================================================

-- Cuentas del equipo. Se agregan A MANO en el SQL Editor, por ejemplo:
--   INSERT INTO public.equipo_revision (user_id)
--   SELECT id FROM auth.users WHERE email = 'correo@del.equipo';
CREATE TABLE IF NOT EXISTS public.equipo_revision (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.revisiones (
  -- Dominio del sitio, o el enlace completo si es de acortador.
  clave TEXT PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('sitio', 'enlace')),
  estado TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'confirmado', 'descartado')),
  -- Cuándo entró (o volvió) a la cola.
  creado TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decidido TIMESTAMPTZ,
  -- Quién del equipo decidió: trazabilidad interna, no se muestra.
  decidido_por UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_revisiones_estado ON public.revisiones(estado, creado);

-- Igual que el resto: RLS sin políticas, todo pasa por las funciones.
ALTER TABLE public.equipo_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revisiones ENABLE ROW LEVEL SECURITY;

-- Helper: el caso al que pertenece un enlace.
CREATE OR REPLACE FUNCTION public.clave_de_revision(p_normalized TEXT, p_firma TEXT)
RETURNS TEXT AS $$
  SELECT CASE WHEN p_firma LIKE 'short:%' THEN p_normalized
              ELSE public.host_de_url(p_normalized) END
$$ LANGUAGE sql IMMUTABLE;

-- Helper: los enlaces reportados que pertenecen a un caso.
CREATE OR REPLACE FUNCTION public.enlaces_del_caso(p_clave TEXT, p_tipo TEXT)
RETURNS UUID[] AS $$
  SELECT ARRAY(
    SELECT t.id FROM public.threat_signatures t
     WHERE (p_tipo = 'enlace' AND t.normalized_url = p_clave)
        OR (p_tipo = 'sitio' AND t.host = p_clave AND t.signature NOT LIKE 'short:%'))
$$ LANGUAGE sql STABLE SET search_path = public;

-- Helper: decisión vigente sobre un caso. Una confirmación vence a los 90 días.
CREATE OR REPLACE FUNCTION public.estado_de_revision(p_clave TEXT)
RETURNS TEXT AS $$
  SELECT CASE
    WHEN r.estado = 'confirmado' AND r.decidido <= NOW() - INTERVAL '90 days' THEN NULL
    ELSE r.estado END
    FROM public.revisiones r WHERE r.clave = p_clave
$$ LANGUAGE sql STABLE SET search_path = public;

-- Helper: después de un voto «estafa», ¿el caso entra (o vuelve) a la cola?
CREATE OR REPLACE FUNCTION public.encolar_revision(p_firma TEXT, p_normalized TEXT)
RETURNS VOID AS $$
DECLARE
  v_tipo TEXT := CASE WHEN p_firma LIKE 'short:%' THEN 'enlace' ELSE 'sitio' END;
  v_clave TEXT := public.clave_de_revision(p_normalized, p_firma);
  v_estado TEXT := public.estado_de_revision(v_clave);
  v_estafa INTEGER;
BEGIN
  -- Ya está en la cola, o el equipo lo confirmó y la decisión sigue vigente.
  IF v_estado IN ('pendiente', 'confirmado') THEN
    RETURN;
  END IF;
  SELECT v.estafa INTO v_estafa
    FROM (SELECT public.enlaces_del_caso(v_clave, v_tipo) AS ids) c
    CROSS JOIN LATERAL public.votos_vigentes(c.ids, c.ids) v;
  IF v_estafa >= 3 THEN
    INSERT INTO public.revisiones (clave, tipo)
    VALUES (v_clave, v_tipo)
    ON CONFLICT (clave) DO UPDATE
      SET estado = 'pendiente', creado = NOW(), decidido = NULL, decidido_por = NULL;
  END IF;
END;
$$ LANGUAGE plpgsql SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.clave_de_revision(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enlaces_del_caso(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.estado_de_revision(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.encolar_revision(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- RPC: ¿la cuenta actual es del equipo? La app la usa para mostrar el panel.
CREATE OR REPLACE FUNCTION public.es_equipo_revision()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (SELECT 1 FROM public.equipo_revision e WHERE e.user_id = auth.uid())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.es_equipo_revision() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_equipo_revision() TO authenticated;

-- RPC: casos de la cola (p_estado = 'pendiente') o ya decididos. Solo equipo.
-- Entrega conteos y enlaces SIN parámetros; nunca quién reportó.
CREATE OR REPLACE FUNCTION public.get_revisiones(p_estado TEXT DEFAULT 'pendiente')
RETURNS TABLE (clave TEXT, tipo TEXT, estado TEXT, votos_estafa INTEGER,
               votos_legitimo INTEGER, enlaces INTEGER, ejemplos TEXT[],
               ultimo_voto TIMESTAMPTZ, creado TIMESTAMPTZ, decidido TIMESTAMPTZ,
               confirmacion_vencida BOOLEAN) AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.equipo_revision e WHERE e.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Solo el equipo de revisión puede ver la cola' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT r.clave, r.tipo, r.estado, v.estafa, v.legitimo,
           cardinality(c.ids),
           ARRAY(SELECT DISTINCT split_part(split_part(t.normalized_url, '?', 1), '#', 1)
                   FROM public.threat_signatures t
                  WHERE t.id = ANY(c.ids)
                  ORDER BY 1 LIMIT 5),
           (SELECT max(x.created_at) FROM public.threat_reporters x WHERE x.threat_id = ANY(c.ids)),
           r.creado, r.decidido,
           (r.estado = 'confirmado' AND r.decidido <= NOW() - INTERVAL '90 days')
      FROM public.revisiones r
     CROSS JOIN LATERAL (SELECT public.enlaces_del_caso(r.clave, r.tipo) AS ids) c
     CROSS JOIN LATERAL public.votos_vigentes(c.ids, c.ids) v
     WHERE (p_estado = 'pendiente' AND r.estado = 'pendiente')
        OR (p_estado = 'decididos' AND r.estado <> 'pendiente')
     ORDER BY CASE WHEN r.estado = 'pendiente' THEN r.creado END ASC,
              r.decidido DESC
     LIMIT 100;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.get_revisiones(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_revisiones(TEXT) TO authenticated;

-- RPC: decisión del equipo. Devuelve un estado y no lanza error:
-- ok / no-autorizado / invalido / no-existe. Se puede cambiar de opinión
-- (confirmado ↔ descartado); no hay vuelta a «pendiente».
CREATE OR REPLACE FUNCTION public.decidir_revision(p_clave TEXT, p_estado TEXT)
RETURNS TEXT AS $$
DECLARE
  v_tipo TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.equipo_revision e WHERE e.user_id = auth.uid()) THEN
    RETURN 'no-autorizado';
  END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('confirmado', 'descartado') THEN
    RETURN 'invalido';
  END IF;
  UPDATE public.revisiones r
     SET estado = p_estado, decidido = NOW(), decidido_por = auth.uid()
   WHERE r.clave = p_clave
  RETURNING r.tipo INTO v_tipo;
  IF NOT FOUND THEN
    RETURN 'no-existe';
  END IF;
  IF p_estado = 'descartado' THEN
    UPDATE public.threat_reporters t
       SET anulado = true
     WHERE t.threat_id = ANY(public.enlaces_del_caso(p_clave, v_tipo));
  END IF;
  RETURN 'ok';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.decidir_revision(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decidir_revision(TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC: match_threats — votos vigentes sobre el enlace exacto y sobre otras
-- direcciones del mismo sitio («similar»). Entrega conteos, nunca direcciones.
-- «Similar» ya no compara la firma: dos enlaces de bit.ly no tienen nada que
-- ver entre sí, y en el resto la firma ya incluye el dominio.
-- report_count se mantiene (= votos «estafa») para que la versión anterior de
-- la app siga funcionando mientras se publica la nueva.
-- Cambió el tipo de retorno: hay que eliminarla antes de recrearla.
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.match_threats(TEXT, TEXT, TEXT);
CREATE FUNCTION public.match_threats(
  p_normalized TEXT,
  p_signature TEXT,
  p_host TEXT
)
RETURNS TABLE (match_type TEXT, report_count INTEGER, risk_level TEXT,
               votos_estafa INTEGER, votos_legitimo INTEGER, revision TEXT) AS $$
  WITH caso AS (
    SELECT public.clave_de_revision(p_normalized, p_signature) AS clave,
           public.enlaces_del_caso(public.clave_de_revision(p_normalized, p_signature),
             CASE WHEN p_signature LIKE 'short:%' THEN 'enlace' ELSE 'sitio' END) AS ids
  ),
  grupos AS (
    SELECT 'exacto'::TEXT AS tipo,
           ARRAY(SELECT t.id FROM public.threat_signatures t
                  WHERE t.normalized_url = p_normalized) AS ids
    UNION ALL
    SELECT 'similar'::TEXT,
           ARRAY(SELECT t.id FROM public.threat_signatures t
                  WHERE t.host = p_host
                    AND t.normalized_url <> p_normalized
                    AND p_signature NOT LIKE 'short:%')
  )
  SELECT x.match_type, x.report_count, x.risk_level, x.votos_estafa, x.votos_legitimo, x.revision
    FROM (
      SELECT 1 AS orden, g.tipo AS match_type, v.estafa AS report_count,
             'suspicious'::TEXT AS risk_level, v.estafa AS votos_estafa,
             v.legitimo AS votos_legitimo, NULL::TEXT AS revision
        FROM grupos g
        CROSS JOIN caso
        CROSS JOIN LATERAL public.votos_vigentes(g.ids, caso.ids) v
       WHERE cardinality(g.ids) > 0
         AND v.estafa + v.legitimo > 0
      UNION ALL
      -- Decisión del equipo, en su propia fila y AL FINAL: la versión anterior
      -- de la app lee la fila «exacto» o la primera, y esta trae 0 votos.
      SELECT 2, 'revision', 0, 'suspicious', 0, 0, e.estado
        FROM caso CROSS JOIN LATERAL (SELECT public.estado_de_revision(caso.clave) AS estado) e
       WHERE e.estado IS NOT NULL
    ) x
   ORDER BY x.orden, x.match_type;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.match_threats(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_threats(TEXT, TEXT, TEXT) TO authenticated, anon;
