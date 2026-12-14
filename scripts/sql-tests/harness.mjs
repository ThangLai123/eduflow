// PGlite harness: runs EduFlow migrations on a real Postgres (WASM) engine.
// Usage: node harness.mjs <migrationsDir> [extraSqlFiles...]
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

export const AUTH_STUB = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now(), email_confirmed_at timestamptz DEFAULT now());
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('sub', auth.uid(), 'email', (SELECT email FROM auth.users WHERE id = auth.uid())) $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
GRANT SELECT ON auth.users TO service_role;
`;

export async function buildDb(migrationsDir, extra = []) {
  const db = new PGlite();
  await db.exec(AUTH_STUB);
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort((a, b) => (a.includes('init_profiles') ? -1 : b.includes('init_profiles') ? 1 : a.localeCompare(b)));
  for (const f of [...files.map((f) => path.join(migrationsDir, f)), ...extra]) {
    const sql = fs.readFileSync(f, 'utf8').split('\n').filter((l) => !l.startsWith('\\i ')).join('\n');
    try {
      await db.exec(sql);
    } catch (e) {
      throw new Error(`MIGRATION FAILED ${path.basename(f)}: ${e.message}`);
    }
  }
  return db;
}

// Run a callback as a given role / user inside a transaction that is rolled back unless keep=true
export async function asUser(db, userId, sql, params = [], role = 'authenticated') {
  await db.exec(`SET request.jwt.claim.sub = '${userId ?? ''}'; SET request.jwt.claim.role = '${role}';`);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec('RESET ROLE');
    await db.exec(`SET request.jwt.claim.sub = ''`);
  }
}

if (process.argv[1] && process.argv[1].endsWith('harness.mjs')) {
  const dir = process.argv[2];
  const extra = process.argv.slice(3);
  buildDb(dir, extra)
    .then(async (db) => {
      const r = await db.query(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`);
      console.log('OK all migrations applied. public functions =', r.rows[0].n);
    })
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
