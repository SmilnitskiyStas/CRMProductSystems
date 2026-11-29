-- Run locally on DATA with psql -X -v ON_ERROR_STOP=1 as postgres AFTER restore.
-- Supply secrets through environment, not command arguments or committed SQL.
\getenv app_password SHELFGUARD_APP_PASSWORD
\getenv worker_password SHELFGUARD_WORKER_PASSWORD
BEGIN;
CREATE ROLE shelfguard_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE shelfguard_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
CREATE ROLE shelfguard_worker LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD :'worker_password';
REVOKE CONNECT ON DATABASE shelfguard FROM PUBLIC;
GRANT CONNECT ON DATABASE shelfguard TO shelfguard_app, shelfguard_worker;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO shelfguard_app, shelfguard_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO shelfguard_app, shelfguard_worker;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO shelfguard_app, shelfguard_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE shelfguard_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO shelfguard_app, shelfguard_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE shelfguard_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO shelfguard_app, shelfguard_worker;
COMMIT;
-- Deliberately no broad owner transfer, no BYPASSRLS and no worker membership in owner.
-- Audit restored owners/FORCE RLS/security-definer functions before accepting live traffic.
