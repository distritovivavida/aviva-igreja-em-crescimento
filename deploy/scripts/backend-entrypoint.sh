#!/bin/sh
set -e

echo "[AVIVA] Aplicando migracoes Prisma..."
npx prisma migrate deploy

echo "[AVIVA] Garantindo carga inicial (6 indicadores, 27 itens, 16 areas)..."
npx tsx prisma/seed.ts

echo "[AVIVA] Iniciando servidor API..."
exec node dist/server.js
