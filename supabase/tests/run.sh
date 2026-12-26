#!/usr/bin/env bash
# Applies every migration to a throwaway database with Supabase stand-ins (stub.sql), re-runs the newest
# ones, then runs the scenario tests. Needs a local Postgres 15+ with pgcrypto/citext:
#   PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
P="psql -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "drop database if exists scene_test" -c "create database scene_test" >/dev/null
$P -d scene_test -f tests/stub.sql >/dev/null
for f in migrations/*.sql; do $P -d scene_test -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; $P -d scene_test -f "$f"; exit 1; }; done
# Newer migrations must be safe to run again (they are pasted by hand in the SQL editor).
for f in migrations/2026122[6-9]*.sql; do $P -d scene_test -f "$f" >/dev/null 2>&1 || { echo "re-run failed: $f"; $P -d scene_test -f "$f"; exit 1; }; done
for t in tests/*_test.sql; do out=$($P -d scene_test -f "$t" 2>&1) || { echo "$out" | grep -E "ERROR|CONTEXT" ; exit 1; }; echo "$out" | grep -E "PASSED"; done
$P -d postgres -c "drop database scene_test" >/dev/null
