#!/bin/sh
set -eu
: "${ATLAS_APP_PASSWORD:?ATLAS_APP_PASSWORD required}"
: "${ATLAS_TEST_PASSWORD:?ATLAS_TEST_PASSWORD required}"
# psql variables quote passwords as SQL literals; never interpolate them into SQL.
psql --username "$POSTGRES_USER" --dbname postgres --set ON_ERROR_STOP=1 <<'SQL'
\getenv app_password ATLAS_APP_PASSWORD
\getenv test_password ATLAS_TEST_PASSWORD
CREATE ROLE atlas_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
CREATE ROLE atlas_test_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'test_password';
CREATE DATABASE atlas_dev OWNER atlas_app;
CREATE DATABASE atlas_test OWNER atlas_test_owner;
REVOKE CONNECT ON DATABASE atlas_dev FROM PUBLIC;
REVOKE CONNECT ON DATABASE atlas_test FROM PUBLIC;
GRANT CONNECT ON DATABASE atlas_dev TO atlas_app;
GRANT CONNECT ON DATABASE atlas_test TO atlas_test_owner;
SQL
