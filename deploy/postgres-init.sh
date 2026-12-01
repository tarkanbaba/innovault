#!/usr/bin/env bash
set -euo pipefail
# Runs as the postgres OS user only on an empty PGDATA; never print credentials.
INNOVAULT_APP_PASSWORD="$(cat /run/secrets/db-app-password)" \
psql --username "$POSTGRES_USER" --dbname postgres --set ON_ERROR_STOP=1 <<'SQL'
\getenv app_password INNOVAULT_APP_PASSWORD
CREATE ROLE innovault LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'app_password';
CREATE DATABASE innovault OWNER innovault;
REVOKE ALL ON DATABASE innovault FROM PUBLIC;
GRANT CONNECT ON DATABASE innovault TO innovault;
\connect innovault
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO innovault;
SQL
