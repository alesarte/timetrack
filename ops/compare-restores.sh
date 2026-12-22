#!/usr/bin/env bash
# Compares two restored backups. Prints only whether each kind of record matches,
# never counts or contents, because this repository's Actions logs are public.
# Usage: ops/compare-restores.sh <older DATABASE_URL> <newer DATABASE_URL>
set -euo pipefail
cd "$(dirname "$0")"
OLD=$(psql "$1" -XAt -v ON_ERROR_STOP=1 -f compare-restores.sql)
NEW=$(psql "$2" -XAt -v ON_ERROR_STOP=1 -f compare-restores.sql)
FAILED=0
while IFS= read -r line; do
  kind=${line%%|*}
  if grep -qxF -- "$line" <<< "$NEW"; then echo "$kind: match"; else echo "$kind: DIFFERS"; FAILED=1; fi
done <<< "$OLD"
exit $FAILED
