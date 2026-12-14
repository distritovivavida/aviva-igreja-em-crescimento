#!/usr/bin/env bash
set -euo pipefail

# Uso: ./deploy/scripts/restore.sh ./backups/aviva_20261204_030000.sql.gz [banco_destino]
BACKUP_FILE="${1:?Informe o arquivo .sql.gz do backup}"
TARGET_DB="${2:-${POSTGRES_DB:-aviva}}"
POSTGRES_USER="${POSTGRES_USER:-aviva}"
CONTAINER_NAME="${POSTGRES_CONTAINER:-aviva_postgres}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "[RESTORE] Arquivo nao encontrado: $BACKUP_FILE" >&2
  exit 1
fi

echo "[RESTORE] Restaurando $BACKUP_FILE no banco $TARGET_DB..."
gunzip -c "$BACKUP_FILE" | docker exec -i "$CONTAINER_NAME" psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$TARGET_DB"
echo "[RESTORE] Restauracao concluida com sucesso em $TARGET_DB!"
