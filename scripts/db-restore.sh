#!/bin/sh
set -eu
[ "${1:-}" != -- ] || shift
[ "$#" -eq 1 ] && [ -f "$1" ] || { echo 'Укажите существующий архив' >&2; exit 1; }
case "$1" in /*) ;; *) echo 'Требуется абсолютный путь' >&2; exit 1;; esac
owner=$(docker compose exec -T db psql -XAt -U atlas_admin -d postgres -v ON_ERROR_STOP=1 -c "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='atlas_restore'")
[ "$owner" = atlas_test_owner ] || { echo 'Создайте выделенную atlas_restore с владельцем atlas_test_owner' >&2; exit 1; }
objects=$(docker compose exec -T db psql -XAt -U atlas_admin -d atlas_restore -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'")
[ "$objects" = 0 ] || { echo 'RESTORE_REJECTED: база не пуста' >&2; exit 1; }
# No --clean/--create: the archive cannot select or erase another database.
if ! docker compose exec -T db pg_restore -U atlas_admin --role=atlas_test_owner -d atlas_restore --exit-on-error --single-transaction --no-owner --no-privileges < "$1"; then
  echo 'RESTORE_FAILED' >&2; exit 1
fi
echo 'Архив восстановлен в atlas_restore'
