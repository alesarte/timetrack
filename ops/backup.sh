#!/usr/bin/env bash
# Nightly logical backup (Layer 3 in docs/Business Continuity Plan.md).
#
# 1. pg_dump the database (custom format, compressed)
# 2. encrypt with age, using a PUBLIC key; the private key is kept offline, so
#    this job (or an attacker who compromises it) cannot read old backups
# 3. upload to Azure Blob in a second region (immutable container)
# 4. upload to an S3-compatible bucket at a different provider (object lock)
# 5. write a SHA-256 checksum alongside each copy
#
# Required environment:
#   DATABASE_URL             read-only backup role connection string
#   AGE_RECIPIENT            age public key (age1...)
#   AZURE_BACKUP_CONTAINER_URL  https://<acct>.blob.core.windows.net/<container>
#   (Azure auth comes from the job's managed identity via `az login --identity`)
#   S3_BUCKET, S3_ENDPOINT, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY  (offsite copy)
set -euo pipefail

STAMP=$(date -u +%Y-%m-%dT%H%M%SZ)
NAME="timetrack-${STAMP}.dump.age"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

echo "[backup] dumping database"
pg_dump --format=custom --compress=9 --no-owner --no-privileges "$DATABASE_URL" \
  | age --encrypt --recipient "$AGE_RECIPIENT" --output "$WORK/$NAME"

sha256sum "$WORK/$NAME" | awk '{print $1}' > "$WORK/$NAME.sha256"
SIZE=$(stat -c %s "$WORK/$NAME")
if [ "$SIZE" -lt 10240 ]; then
  echo "[backup] dump is suspiciously small ($SIZE bytes); refusing to upload" >&2
  exit 1
fi

echo "[backup] uploading to Azure Blob (second region)"
az login --identity --output none
for f in "$NAME" "$NAME.sha256"; do
  az storage blob upload --auth-mode login --overwrite false \
    --blob-url "${AZURE_BACKUP_CONTAINER_URL}/daily/${f}" --file "$WORK/$f" --output none
done

if [ -n "${S3_BUCKET:-}" ]; then
  echo "[backup] uploading to offsite S3 bucket"
  for f in "$NAME" "$NAME.sha256"; do
    aws s3 cp "$WORK/$f" "s3://${S3_BUCKET}/daily/${f}" --endpoint-url "$S3_ENDPOINT" --only-show-errors
  done
fi

echo "[backup] done: $NAME ($SIZE bytes)"
