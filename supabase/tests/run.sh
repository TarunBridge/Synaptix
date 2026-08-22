#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# Run the database security suites against a throwaway Postgres 17.
#
# Postgres 17 specifically: Supabase's passkey support requires it, so the
# tests should run on what production will be.
#
#     ./supabase/tests/run.sh              # all suites
#     ./supabase/tests/run.sh adversarial  # one suite
#
# Needs postgresql-17 on PATH. On Debian/Ubuntu:
#     sudo apt-get install -y postgresql-17 postgresql-client-17
#
# Nothing here touches a real project — it builds a temporary cluster in
# /tmp, applies a small shim standing in for auth.users and auth.uid(), runs
# the migrations, and throws the cluster away.
# ─────────────────────────────────────────────────────────────
set -euo pipefail

PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
if [[ -z "${PGBIN:-}" ]]; then
  echo "postgres binaries not found. Install postgresql-17." >&2
  exit 1
fi
export PATH="$PGBIN:$PATH"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PGDATA=$(mktemp -d /tmp/synaptix-pg.XXXXXX)
PORT=${PGPORT:-5433}

cleanup() { pg_ctl -D "$PGDATA" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$PGDATA"; }
trap cleanup EXIT

initdb -D "$PGDATA" -U postgres --auth=trust >/dev/null
pg_ctl -D "$PGDATA" -o "-p $PORT -k /tmp" -l "$PGDATA/log" start >/dev/null
sleep 1

psql() { command psql -h /tmp -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1 "$@"; }

psql -f "$ROOT/supabase/tests/shim.sql" >/dev/null
for m in "$ROOT"/supabase/migrations/*.sql; do
  psql -f "$m" >/dev/null
done
echo "migrations applied"

suites=("$@")
if [[ ${#suites[@]} -eq 0 ]]; then suites=(rls adversarial); fi

failed=0
for s in "${suites[@]}"; do
  echo
  echo "══ $s $(printf '═%.0s' $(seq 1 $((60 - ${#s}))))"
  # Reset between suites so one cannot depend on another's leftovers.
  psql -c "truncate auth.users cascade;" >/dev/null 2>&1 || true
  if psql -f "$ROOT/supabase/tests/$s.sql" 2>&1 \
      | grep -Ev '^$|NOTICE:  truncate' | sed 's/^psql:[^ ]* //'; then :; else failed=1; fi
done

echo
if [[ $failed -eq 0 ]]; then echo "all suites passed"; else echo "FAILURES"; fi
exit $failed
