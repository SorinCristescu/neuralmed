-- 0001_schemas_and_roles.sql
-- NeuralMed two-tier PHI architecture: structural role separation
-- (PRD § Security Considerations). Tier isolation must fail in Postgres,
-- not just in the app: tier1_worker has no GRANTs on tier2 and vice versa;
-- audit_writer is INSERT-only. Hand-written SQL — roles/GRANTs are never
-- ORM-generated. Run as the `postgres` admin role.
--
-- Passwords are NOT set here (never in a migration). After applying, run
-- once per environment (see db/README.md):
--   ALTER ROLE tier1_worker WITH PASSWORD '...';
--   ALTER ROLE tier2_worker WITH PASSWORD '...';
--   ALTER ROLE audit_writer WITH PASSWORD '...';

-- ---------------------------------------------------------------------------
-- Schemas
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS tier1;  -- operational, non-PHI
CREATE SCHEMA IF NOT EXISTS tier2;  -- PHI: RLS + physician scoping on every table
CREATE SCHEMA IF NOT EXISTS audit;  -- immutable access log

-- ---------------------------------------------------------------------------
-- Roles (cluster-wide, so guarded for idempotency)
-- LOGIN: the app connects as these roles through the Supavisor pooler.
-- No BYPASSRLS, no CREATEDB/CREATEROLE, no superuser — plain workers.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  -- PostgREST roles exist on hosted Supabase; create NOLOGIN stand-ins on
  -- vanilla Postgres (CI shadow DB) so the REVOKEs below are portable.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tier1_worker') THEN
    CREATE ROLE tier1_worker LOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tier2_worker') THEN
    CREATE ROLE tier2_worker LOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_writer') THEN
    CREATE ROLE audit_writer LOGIN;
  END IF;
END
$$;

-- Keep each worker's default search_path inside its own schema.
ALTER ROLE tier1_worker SET search_path = tier1;
ALTER ROLE tier2_worker SET search_path = tier2;
ALTER ROLE audit_writer SET search_path = audit;

-- Let the admin role impersonate workers (SET ROLE) for isolation tests —
-- hosted-Supabase postgres is not superuser, so membership must be explicit.
GRANT tier1_worker, tier2_worker, audit_writer TO postgres;

-- ---------------------------------------------------------------------------
-- Schema USAGE — each role sees ONLY its schema
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA tier1 TO tier1_worker;
GRANT USAGE ON SCHEMA tier2 TO tier2_worker;
GRANT USAGE ON SCHEMA audit TO audit_writer;
-- Audit writes go through a SEPARATE client connected as audit_writer
-- (TASK-010) — tier workers get no cross-schema grants, audit included.

-- ---------------------------------------------------------------------------
-- Table privileges — current and future objects (migrations run as postgres,
-- so default privileges are altered FOR ROLE postgres)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA tier1 TO tier1_worker;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA tier1 TO tier1_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA tier1
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO tier1_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA tier1
  GRANT USAGE ON SEQUENCES TO tier1_worker;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA tier2 TO tier2_worker;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA tier2 TO tier2_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA tier2
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO tier2_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA tier2
  GRANT USAGE ON SEQUENCES TO tier2_worker;

-- audit_writer: INSERT only. No SELECT, no UPDATE, no DELETE — the access
-- log is append-only for the application; reads are a break-glass admin
-- operation performed as postgres.
GRANT INSERT ON ALL TABLES IN SCHEMA audit TO audit_writer;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA audit TO audit_writer;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA audit
  GRANT INSERT ON TABLES TO audit_writer;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA audit
  GRANT USAGE ON SEQUENCES TO audit_writer;

-- ---------------------------------------------------------------------------
-- Hard denials (explicit, so intent survives future GRANT sweeps)
-- ---------------------------------------------------------------------------
REVOKE ALL ON SCHEMA tier2 FROM tier1_worker;
REVOKE ALL ON SCHEMA audit FROM tier1_worker;
REVOKE ALL ON SCHEMA tier1 FROM tier2_worker;
REVOKE ALL ON SCHEMA audit FROM tier2_worker;
REVOKE ALL ON SCHEMA tier1 FROM audit_writer;
REVOKE ALL ON SCHEMA tier2 FROM audit_writer;

-- PostgREST roles (anon/authenticated) get nothing in the tiers: these
-- schemas are NEVER exposed through the Data API — access is app-server-only.
-- (Workers still hold the default PUBLIC grants on schema `public` — USAGE
-- and EXECUTE on functions created there; cross-tier isolation holds because
-- the tiers themselves deny schema USAGE.)
REVOKE ALL ON SCHEMA tier1 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA tier2 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA audit FROM PUBLIC, anon, authenticated;

-- Defense-in-depth: functions created in the tiers are not PUBLIC-executable
-- (Postgres grants EXECUTE to PUBLIC by default on new functions).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA tier1
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA tier2
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA audit
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
