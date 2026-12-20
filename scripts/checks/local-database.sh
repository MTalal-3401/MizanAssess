#!/usr/bin/env bash
set -euo pipefail
# Never use a linked project or externally supplied connection string.
cd "$(dirname "$0")/../.."
test ! -f supabase/.temp/project-ref || { echo "Refusing to test a linked project"; exit 1; }
supabase start
for i in 1 2; do
  supabase db reset --local --no-seed
  psql -X -q -v ON_ERROR_STOP=1 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' -f supabase/tests/assessment_security.sql
done
