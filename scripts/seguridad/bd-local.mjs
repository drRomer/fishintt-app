// PostgreSQL local con los tres SQL reales del proyecto. Solo el esquema "auth"
// de Supabase se reemplaza por un sustituto mínimo.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";

export async function crearBaseLocal() {
  const db = await PGlite.create({ extensions: { uuid_ossp } });

  await db.exec(`
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT, raw_user_meta_data JSONB DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS TEXT LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    -- Supabase concede privilegios de tabla a ambos roles; quien restringe es RLS.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  `);
  for (const f of ["schema.sql", "threat_signatures.sql", "protected_networks.sql"]) {
    await db.exec(readFileSync(new URL(`../../supabase/${f}`, import.meta.url), "utf8"));
  }
  return db;
}
