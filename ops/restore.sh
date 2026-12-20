#!/usr/bin/env bash
# Restores an encrypted backup into a target database.
# Used by the monthly restore test and, in a real incident, by a person
# following docs/Business Continuity Plan.md.
#
# Usage: ops/restore.sh <backup-file.dump.age> <target DATABASE_URL>
# Needs AGE_IDENTITY_FILE pointing at the age private key.
set -euo pipefail
FILE="$1"; TARGET="$2"

if [ -f "$FILE.sha256" ]; then
  echo "[restore] verifying checksum"
  [ "$(sha256sum "$FILE" | awk '{print $1}')" = "$(cat "$FILE.sha256")" ] || { echo "checksum mismatch" >&2; exit 1; }
fi

echo "[restore] decrypting and restoring"
age --decrypt --identity "$AGE_IDENTITY_FILE" "$FILE" \
  | pg_restore --no-owner --no-privileges --clean --if-exists --exit-on-error --dbname "$TARGET"
echo "[restore] complete"
