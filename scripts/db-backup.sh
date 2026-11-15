#!/bin/sh
set -eu
umask 077
[ "${1:-}" != -- ] || shift
[ "$#" -eq 1 ] || { echo 'Укажите абсолютный путь архива' >&2; exit 1; }
case "$1" in /*) ;; *) echo 'Требуется абсолютный путь' >&2; exit 1;; esac
[ ! -e "$1" ] && [ ! -L "$1" ] || { echo 'Архив уже существует' >&2; exit 1; }
owner=$(docker compose exec -T db psql -XAt -U atlas_admin -d postgres -v ON_ERROR_STOP=1 -c "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='atlas_test'")
[ "$owner" = atlas_test_owner ] || { echo 'Неизвестная тестовая база' >&2; exit 1; }
archive=$(mktemp "${1}.partial.XXXXXX")
trap 'rm -f "$archive"' EXIT HUP INT TERM
if ! docker compose exec -T db pg_dump -U atlas_admin -d atlas_test --format=custom > "$archive"; then
  echo 'BACKUP_FAILED' >&2; exit 1
fi
# Hard link publishes atomically and refuses to overwrite an existing name.
ln "$archive" "$1"
echo 'Резервная копия atlas_test создана'
