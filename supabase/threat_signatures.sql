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
-- RPC: register_threat — un reporte por cuenta y por enlace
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

  -- El primer reporte crea la fila; los siguientes no la sobrescriben.
  INSERT INTO public.threat_signatures
    (url, normalized_url, host, signature, risk_level, score, anatomy, report_count)
  VALUES
    (left(p_normalized, 2048), p_normalized, v_host, v_firma, p_risk_level, p_score,
     COALESCE(p_anatomy, '{}'::jsonb), 0)
  ON CONFLICT (normalized_url) DO UPDATE SET updated_at = NOW()
  RETURNING * INTO result;

  -- Una cuenta cuenta una sola vez: repetir el reporte no suma.
  INSERT INTO public.threat_reporters (threat_id, reporter_id)
  VALUES (result.id, v_uid)
  ON CONFLICT DO NOTHING;

  UPDATE public.threat_signatures t
     SET report_count = (SELECT count(*) FROM public.threat_reporters r WHERE r.threat_id = t.id)
   WHERE t.id = result.id
  RETURNING * INTO result;
  RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Solo cuentas. PostgreSQL concede EXECUTE a PUBLIC por omisión: se revoca.
REVOKE EXECUTE ON FUNCTION public.register_threat(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_threat(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- RPC: match_threats — coincidencia exacta o por firma/dominio (similar).
-- Devuelve a lo más una fila de cada tipo y solo cuenta cuentas distintas.
-- SECURITY DEFINER porque la tabla ya no es legible directamente; entrega el
-- conteo, nunca las direcciones reportadas.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.match_threats(
  p_normalized TEXT,
  p_signature TEXT,
  p_host TEXT
)
RETURNS TABLE (match_type TEXT, report_count INTEGER, risk_level TEXT) AS $$
  SELECT 'exacto'::TEXT, t.report_count, t.risk_level
  FROM public.threat_signatures t
  WHERE t.normalized_url = p_normalized
    AND t.report_count > 0
  UNION ALL
  SELECT 'similar'::TEXT, count(DISTINCT r.reporter_id)::INTEGER, 'suspicious'::TEXT
  FROM public.threat_signatures t
  JOIN public.threat_reporters r ON r.threat_id = t.id
  WHERE t.normalized_url <> p_normalized
    AND (t.signature = p_signature OR t.host = p_host)
  HAVING count(*) > 0
  LIMIT 2;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.match_threats(TEXT, TEXT, TEXT) TO authenticated, anon;
