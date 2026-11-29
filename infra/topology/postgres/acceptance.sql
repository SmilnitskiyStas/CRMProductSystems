-- Read-only assertions after restore/role provisioning; run locally as postgres.
-- Raises rather than reporting success on an empty/unmigrated database.
\set ON_ERROR_STOP on
DO $$
DECLARE unsafe integer;
BEGIN
  IF to_regclass('public.tenants') IS NULL OR to_regclass('public.notification_queue') IS NULL THEN
    RAISE EXCEPTION 'Restored ShelfGuard schema is missing';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('shelfguard_app','shelfguard_worker') AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb) <> 2 THEN
    RAISE EXCEPTION 'Runtime roles missing or privileged';
  END IF;
  SELECT count(*) INTO unsafe
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p')
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='TenantId' AND NOT a.attisdropped)
    AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);
  IF unsafe <> 0 THEN RAISE EXCEPTION 'Tenant tables without enabled/forced RLS: %', unsafe; END IF;
END $$;
SELECT current_setting('archive_mode') AS archive_mode, current_setting('archive_timeout') AS archive_timeout;
SELECT rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname IN ('shelfguard_app','shelfguard_worker');
