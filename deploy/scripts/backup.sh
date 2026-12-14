#!/usr/bin/env bash
set -euo pipefail

# Backup diario comprimido do PostgreSQL com retencao de 14 dias
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
POSTGRES_USER="${POSTGRES_USER:-aviva}"
POSTGRES_DB="${POSTGRES_DB:-aviva}"
CONTAINER_NAME="${POSTGRES_CONTAINER:-aviva_postgres}"

mkdir -p "$BACKUP_DIR"
TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
OUT_FILE="$BACKUP_DIR/aviva_${TIMESTAMP}.sql.gz"

echo "[BACKUP] Gerando dump de $POSTGRES_DB em $OUT_FILE..."
docker exec "$CONTAINER_NAME" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges \
  | gzip -9 > "$OUT_FILE"

if [ ! -s "$OUT_FILE" ]; then
  echo "[BACKUP] ERRO: arquivo de backup vazio!" >&2
  exit 1
fi

echo "[BACKUP] Limpando backups com mais de $RETENTION_DAYS dias..."
find "$BACKUP_DIR" -type f -name "aviva_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[BACKUP] Concluido com sucesso: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
