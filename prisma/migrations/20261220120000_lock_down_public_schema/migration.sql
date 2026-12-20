-- Locks the public schema down to the application's own role.
--
-- Docket's server is the only client of this database: it connects as the role that owns these
-- tables (docket locally and in CI, postgres on Supabase) and enforces access itself. Hosted
-- Postgres platforms such as Supabase also create API roles (anon, authenticated) for direct
-- browser access; Docket never uses them, so they get nothing.
--
-- 1. Row-level security is enabled on every table with no policies, so a role that is not the
--    owner sees no rows even if it is granted access later by mistake. FORCE is deliberately not
--    used: the owner (the application) is unaffected.
-- 2. Every privilege of anon and authenticated on the schema's tables, sequences and functions is
--    revoked, also for objects created later. Skipped where those roles do not exist.
-- 3. The helper functions are no longer executable by PUBLIC; the owner keeps EXECUTE, and
--    triggers do not need it.

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', current_schema(), t.tablename);
  END LOOP;
END
$$;

DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', current_schema(), api_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', current_schema(), api_role);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM %I', current_schema(), api_role);
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM %I',
        current_schema(), api_role);
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM %I',
        current_schema(), api_role);
      EXECUTE format(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON FUNCTIONS FROM %I',
        current_schema(), api_role);
    END IF;
  END LOOP;
END
$$;

DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
      FROM pg_proc p
     WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'docket\_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f.signature);
  END LOOP;
END
$$;
