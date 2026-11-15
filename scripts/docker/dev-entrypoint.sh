#!/bin/sh
set -eu
pnpm install --frozen-lockfile
pnpm db:migrate
exec pnpm dev
