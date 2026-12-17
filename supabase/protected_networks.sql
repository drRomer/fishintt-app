-- =============================================================================
-- Fishin't — Red Empresa / Familia Protegida (seguridad delegada)
-- =============================================================================
-- Un admin (usuario con competencias digitales) crea una "red" y comparte un
-- código de invitación. Sus protegidos (colaboradores PyME, adultos mayores)
-- se unen con ese código. Cuando un protegido analiza un enlace sospechoso o
-- peligroso, se registra una ALERTA que el admin ve en su panel para intervenir
-- a tiempo (p. ej. llamar al familiar/empleado antes de que entregue sus datos).
--
-- Cómo usar: Supabase Dashboard → SQL Editor → pega y ejecuta (Run).
-- Requiere schema.sql (auth.users / profiles) ya ejecutado.
-- El archivo es RE-EJECUTABLE: si ya corriste una versión anterior, vuelve a
-- pegarlo entero y se actualiza (RPCs de salir / eliminar miembro / eliminar
-- red / ver mis alertas). get_network_members se suelta y se recrea porque
-- cambió su tipo de retorno. Si corriste la versión que creaba
-- network_members.phone, esta la elimina: el nombre y el teléfono que se
-- muestran salen siempre de profiles, nunca de una copia guardada acá.
--
-- Corrección de diciembre 2026 (revisión del profesor):
--   * Los códigos de invitación tenían 6 caracteres hexadecimales, no vencían y
--     admitían intentos ilimitados: se podían adivinar por fuerza bruta. Ahora
--     tienen 8 caracteres de un alfabeto de 31 (sin 0/O ni 1/I/L), se generan
--     con gen_random_uuid(), vencen a los 7 días y cada cuenta tiene 5 intentos
--     fallidos cada 15 minutos. El admin puede generar uno nuevo.
--   * Las alertas guardaban la URL completa junto a la identidad de la persona
--     protegida. Ahora guardan solo el dominio (member_alerts.domain); las URL
--     ya guardadas se recortan al ejecutar este archivo.
--
-- Nota de seguridad: todo el acceso pasa por funciones SECURITY DEFINER con
-- chequeo interno de auth.uid(); las tablas tienen RLS activo SIN políticas de
-- lectura directa (se evita así la recursión clásica de políticas cruzadas).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.protected_networks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invite_code TEXT NOT NULL UNIQUE,
  invite_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_network_admin ON public.protected_networks(admin_id);
-- Redes creadas antes de la corrección: su código vence 7 días después de
-- ejecutar este archivo.
ALTER TABLE public.protected_networks
  ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days');

-- Intentos fallidos de unirse, para limitar la fuerza bruta sobre los códigos.
CREATE TABLE IF NOT EXISTS public.network_join_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_join_attempts ON public.network_join_attempts(user_id, created_at);

CREATE TABLE IF NOT EXISTS public.network_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  network_id UUID NOT NULL REFERENCES public.protected_networks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'protegido' CHECK (role IN ('admin', 'protegido')),
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (network_id, user_id)
);
-- El teléfono de contacto NO vive acá: vive en profiles.phone, que ya existe
-- en schema.sql y que la persona edita en /perfil. Hubo una versión intermedia
-- de este archivo que agregó network_members.phone y fue un error: duplicar el
-- dato significaba que actualizar el teléfono en el perfil no se reflejaba en
-- la red. Esta línea deshace esa columna.
ALTER TABLE public.network_members DROP COLUMN IF EXISTS phone;

CREATE INDEX IF NOT EXISTS idx_member_user ON public.network_members(user_id);
CREATE INDEX IF NOT EXISTS idx_member_network ON public.network_members(network_id);

CREATE TABLE IF NOT EXISTS public.member_alerts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  network_id UUID NOT NULL REFERENCES public.protected_networks(id) ON DELETE CASCADE,
  member_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  member_name TEXT,
  domain TEXT NOT NULL,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('safe', 'suspicious', 'dangerous')),
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alert_network ON public.member_alerts(network_id, created_at DESC);

-- Helper: dominio de una dirección (minúsculas, sin esquema, credenciales,
-- puerto ni "www."). Es el mismo de threat_signatures.sql; se repite para que
-- este archivo funcione solo.
CREATE OR REPLACE FUNCTION public.host_de_url(p TEXT)
RETURNS TEXT AS $$
  SELECT NULLIF(regexp_replace(
           lower(substring(trim(p) FROM '^(?:[a-zA-Z][a-zA-Z0-9+.-]*://)?(?:[^/?#@]*@)?([^/?#:]+)')),
           '^www\.', ''), '')
$$ LANGUAGE sql IMMUTABLE;

-- Versiones anteriores guardaban la URL completa en member_alerts.url. Se
-- renombra la columna y se recorta lo ya guardado: la ruta y los parámetros
-- pueden traer tokens o correos, y quedaban asociados a la persona.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'member_alerts' AND column_name = 'url') THEN
    ALTER TABLE public.member_alerts RENAME COLUMN url TO domain;
  END IF;
END $$;
UPDATE public.member_alerts
   SET domain = COALESCE(public.host_de_url(domain), '(sin dominio)')
 WHERE domain IS DISTINCT FROM public.host_de_url(domain);

-- -----------------------------------------------------------------------------
-- RLS activo, sin políticas de SELECT directas (acceso solo vía RPCs).
-- -----------------------------------------------------------------------------
ALTER TABLE public.protected_networks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.network_join_attempts ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Helper: código de invitación de 8 caracteres legibles
-- -----------------------------------------------------------------------------
-- 31^8 ≈ 8,5 × 10^11 combinaciones. random() no sirve para esto (no es
-- criptográfico); gen_random_uuid() sí. Se usan solo los bytes del UUID que
-- son completamente aleatorios (el 6 y el 8 llevan bits fijos de versión).
CREATE OR REPLACE FUNCTION public.gen_invite_code()
RETURNS TEXT AS $$
DECLARE
  alfabeto CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes BYTEA := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  codigo TEXT := '';
  i INT;
BEGIN
  FOREACH i IN ARRAY ARRAY[0, 1, 2, 3, 4, 5, 9, 10] LOOP
    codigo := codigo || substr(alfabeto, 1 + get_byte(bytes, i) % 31, 1);
  END LOOP;
  RETURN codigo;
END;
$$ LANGUAGE plpgsql VOLATILE;

-- Los códigos de 6 caracteres de la versión anterior se reemplazan: eran
-- adivinables. El admin ve el nuevo en su panel.
UPDATE public.protected_networks
   SET invite_code = public.gen_invite_code(),
       invite_expires_at = NOW() + INTERVAL '7 days'
 WHERE length(invite_code) < 8;

-- -----------------------------------------------------------------------------
-- RPC: crear red (el creador queda como admin y como miembro)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_protected_network(p_name TEXT)
RETURNS public.protected_networks AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code TEXT;
  v_net public.protected_networks;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  LOOP
    v_code := public.gen_invite_code();
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.protected_networks WHERE invite_code = v_code);
  END LOOP;
  INSERT INTO public.protected_networks (name, admin_id, invite_code)
  VALUES (COALESCE(NULLIF(trim(p_name), ''), 'Mi red'), v_uid, v_code)
  RETURNING * INTO v_net;
  INSERT INTO public.network_members (network_id, user_id, role, display_name)
  VALUES (v_net.id, v_uid, 'admin',
          COALESCE((SELECT name FROM public.profiles WHERE id = v_uid), 'Administrador'));
  RETURN v_net;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: unirse a una red con código
-- -----------------------------------------------------------------------------
-- Devuelve un estado en vez de lanzar un error: un error deshace la
-- transacción completa y con ella el registro del intento fallido, que es lo
-- que permite limitar la fuerza bruta. Estados: 'ok', 'invalido', 'vencido',
-- 'bloqueado' (5 intentos fallidos en los últimos 15 minutos).
DROP FUNCTION IF EXISTS public.join_protected_network(TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.join_protected_network(p_code TEXT, p_name TEXT)
RETURNS TEXT AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_net public.protected_networks;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  DELETE FROM public.network_join_attempts
    WHERE user_id = v_uid AND created_at < NOW() - INTERVAL '1 day';
  IF (SELECT count(*) FROM public.network_join_attempts
      WHERE user_id = v_uid AND created_at > NOW() - INTERVAL '15 minutes') >= 5 THEN
    RETURN 'bloqueado';
  END IF;

  SELECT * INTO v_net FROM public.protected_networks
    WHERE invite_code = upper(trim(p_code));
  IF v_net.id IS NULL OR v_net.invite_expires_at < NOW() THEN
    INSERT INTO public.network_join_attempts (user_id) VALUES (v_uid);
    RETURN CASE WHEN v_net.id IS NULL THEN 'invalido' ELSE 'vencido' END;
  END IF;

  INSERT INTO public.network_members (network_id, user_id, role, display_name)
  VALUES (v_net.id, v_uid, 'protegido',
          COALESCE(NULLIF(trim(p_name), ''),
                   (SELECT name FROM public.profiles WHERE id = v_uid), 'Protegido'))
  ON CONFLICT (network_id, user_id) DO UPDATE SET display_name = EXCLUDED.display_name;
  RETURN 'ok';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- -----------------------------------------------------------------------------
-- RPC: el admin genera un código nuevo (el anterior deja de servir) con 7 días
-- de vigencia. Sirve cuando el código venció o se compartió de más.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.regenerate_invite_code(p_network_id UUID)
RETURNS TEXT AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.protected_networks n
                 WHERE n.id = p_network_id AND n.admin_id = v_uid) THEN
    RAISE EXCEPTION 'Solo el administrador de la red puede cambiar el código';
  END IF;
  LOOP
    v_code := public.gen_invite_code();
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.protected_networks WHERE invite_code = v_code);
  END LOOP;
  UPDATE public.protected_networks
     SET invite_code = v_code, invite_expires_at = NOW() + INTERVAL '7 days'
   WHERE id = p_network_id;
  RETURN v_code;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- -----------------------------------------------------------------------------
-- RPC: mi red (como admin o como protegido). El código solo se revela al admin.
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_my_network();
CREATE OR REPLACE FUNCTION public.get_my_network()
RETURNS TABLE (id UUID, name TEXT, invite_code TEXT, invite_expires_at TIMESTAMPTZ,
               role TEXT, admin_id UUID, member_count INT) AS $$
  SELECT n.id, n.name,
         CASE WHEN n.admin_id = auth.uid() THEN n.invite_code ELSE NULL END,
         CASE WHEN n.admin_id = auth.uid() THEN n.invite_expires_at ELSE NULL END,
         m.role, n.admin_id,
         (SELECT count(*)::INT FROM public.network_members mm WHERE mm.network_id = n.id)
  FROM public.network_members m
  JOIN public.protected_networks n ON n.id = m.network_id
  WHERE m.user_id = auth.uid()
  ORDER BY (m.role = 'admin') DESC, n.created_at
  LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: miembros de una red (solo el admin de esa red)
-- -----------------------------------------------------------------------------
-- El nombre y el teléfono salen de profiles, la única fuente de ambos en el
-- producto. network_members.display_name queda solo como respaldo histórico
-- (por si el perfil se vació): usarlo como fuente significaba que cambiar tu
-- nombre en /perfil no se reflejaba nunca en la red. NULLIF para que un campo
-- vaciado en el perfil llegue como null y no como cadena vacía.
DROP FUNCTION IF EXISTS public.get_network_members(UUID);
CREATE OR REPLACE FUNCTION public.get_network_members(p_network_id UUID)
RETURNS TABLE (user_id UUID, role TEXT, display_name TEXT, phone TEXT, created_at TIMESTAMPTZ) AS $$
  SELECT m.user_id, m.role,
         COALESCE(NULLIF(trim(p.name), ''), m.display_name),
         NULLIF(trim(COALESCE(p.phone, '')), ''), m.created_at
  FROM public.network_members m
  LEFT JOIN public.profiles p ON p.id = m.user_id
  WHERE m.network_id = p_network_id
    AND EXISTS (SELECT 1 FROM public.protected_networks n
                WHERE n.id = p_network_id AND n.admin_id = auth.uid())
  ORDER BY (m.role = 'admin') DESC, m.created_at;
$$ LANGUAGE sql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: alertas de una red (solo el admin)
-- -----------------------------------------------------------------------------
-- member_alerts.member_name es el nombre que tenía la persona cuando se
-- registró la alerta. Se resuelve contra profiles para que el panel muestre el
-- nombre actual, y la copia guardada queda de respaldo para cuando member_id
-- ya es null (la cuenta se eliminó).
CREATE OR REPLACE FUNCTION public.get_network_alerts(p_network_id UUID)
RETURNS SETOF public.member_alerts AS $$
  SELECT a.id, a.network_id, a.member_id,
         COALESCE(NULLIF(trim(p.name), ''), a.member_name),
         a.domain, a.risk_level, a.resolved, a.created_at
  FROM public.member_alerts a
  LEFT JOIN public.profiles p ON p.id = a.member_id
  WHERE a.network_id = p_network_id
    AND EXISTS (SELECT 1 FROM public.protected_networks n
                WHERE n.id = p_network_id AND n.admin_id = auth.uid())
  ORDER BY a.created_at DESC
  LIMIT 100;
$$ LANGUAGE sql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: registrar alerta (un protegido reporta su análisis de riesgo). Se inserta
-- en cada red donde el usuario es 'protegido' (el admin no se alerta a sí mismo).
-- Se guarda SOLO el dominio: para intervenir, el admin necesita saber qué sitio
-- fue, no la ruta ni los parámetros. El cliente ya manda solo el dominio; la
-- función lo recorta igual, por si alguien la llama directamente.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_member_alert(p_url TEXT, p_risk TEXT, p_name TEXT)
RETURNS INT AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_dominio TEXT := public.host_de_url(p_url);
  v_count INT := 0;
BEGIN
  IF v_uid IS NULL OR v_dominio IS NULL THEN RETURN 0; END IF;
  INSERT INTO public.member_alerts (network_id, member_id, member_name, domain, risk_level)
  SELECT m.network_id, v_uid,
         COALESCE(NULLIF(trim(p_name), ''), m.display_name, 'Protegido'),
         v_dominio, p_risk
  FROM public.network_members m
  WHERE m.user_id = v_uid AND m.role = 'protegido';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: marcar alerta como resuelta (solo el admin de la red)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_member_alert(p_alert_id UUID)
RETURNS VOID AS $$
  UPDATE public.member_alerts a SET resolved = TRUE
  WHERE a.id = p_alert_id
    AND EXISTS (SELECT 1 FROM public.protected_networks n
                WHERE n.id = a.network_id AND n.admin_id = auth.uid());
$$ LANGUAGE sql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: mis propias alertas (como protegido). Una persona siempre puede ver lo
-- que se registro sobre ella; que el admin vea tus alertas y tu no, no se
-- sostiene ni como diseno ni frente a la Ley 19.628.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_alerts()
RETURNS SETOF public.member_alerts AS $$
  SELECT a.id, a.network_id, a.member_id,
         COALESCE(NULLIF(trim(p.name), ''), a.member_name),
         a.domain, a.risk_level, a.resolved, a.created_at
  FROM public.member_alerts a
  LEFT JOIN public.profiles p ON p.id = a.member_id
  WHERE a.member_id = auth.uid()
  ORDER BY a.created_at DESC
  LIMIT 50;
$$ LANGUAGE sql SECURITY DEFINER;

-- El teléfono se edita en /perfil (profiles.phone) y en ningún otro lado: dos
-- editores para el mismo dato fue justamente el error de la versión anterior.
-- Esta línea borra la RPC que sobraba.
DROP FUNCTION IF EXISTS public.set_my_phone(TEXT);

-- -----------------------------------------------------------------------------
-- RPC: salir de una red (un protegido se va por su cuenta).
-- El admin NO puede salir: dejaria la red sin responsable y a los protegidos
-- creyendose vigilados por nadie. Para irse tiene que eliminar la red entera.
-- Al salir se borran tambien las alertas de esa persona en esa red: dejarlas en
-- el panel del admin seria conservar su historial despues de que se fue.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.leave_protected_network(p_network_id UUID)
RETURNS VOID AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF EXISTS (SELECT 1 FROM public.protected_networks n
             WHERE n.id = p_network_id AND n.admin_id = v_uid) THEN
    RAISE EXCEPTION 'El administrador no puede salir de su propia red';
  END IF;
  DELETE FROM public.member_alerts a
    WHERE a.network_id = p_network_id AND a.member_id = v_uid;
  DELETE FROM public.network_members m
    WHERE m.network_id = p_network_id AND m.user_id = v_uid;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: el admin elimina a un miembro. No puede eliminarse a si mismo (para eso
-- esta delete_protected_network). Se borran sus alertas por la misma razon.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_network_member(p_network_id UUID, p_user_id UUID)
RETURNS VOID AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.protected_networks n
                 WHERE n.id = p_network_id AND n.admin_id = v_uid) THEN
    RAISE EXCEPTION 'Solo el administrador de la red puede eliminar miembros';
  END IF;
  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'El administrador no puede eliminarse a si mismo';
  END IF;
  DELETE FROM public.member_alerts a
    WHERE a.network_id = p_network_id AND a.member_id = p_user_id;
  DELETE FROM public.network_members m
    WHERE m.network_id = p_network_id AND m.user_id = p_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- RPC: el admin elimina la red completa. El ON DELETE CASCADE de las tablas se
-- lleva miembros, telefonos y alertas: no queda rastro de los protegidos.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_protected_network(p_network_id UUID)
RETURNS VOID AS $$
  DELETE FROM public.protected_networks n
  WHERE n.id = p_network_id AND n.admin_id = auth.uid();
$$ LANGUAGE sql SECURITY DEFINER;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.create_protected_network(TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.join_protected_network(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_protected_network(TEXT, TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.regenerate_invite_code(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.regenerate_invite_code(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_network() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_network_members(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_network_alerts(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_member_alert(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_member_alert(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_alerts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_protected_network(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_network_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_protected_network(UUID) TO authenticated;
