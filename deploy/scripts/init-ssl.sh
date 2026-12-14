#!/usr/bin/env bash
set -euo pipefail

# Uso: ./deploy/scripts/init-ssl.sh seu-dominio.com.br seu-email@adventistas.org
DOMAIN="${1:?Informe o dominio (ex: planejamento.seudominio.com.br)}"
EMAIL="${2:?Informe o e-mail para avisos do Let's Encrypt}"

cp deploy/nginx/default.conf deploy/nginx/active.conf
docker compose up -d postgres backend web

echo "[SSL] Solicitando certificado Let's Encrypt para $DOMAIN..."
docker compose --profile ssl run --rm certbot certonly \
  --webroot \
  -w /var/www/certbot \
  -d "$DOMAIN" \
  --email "$EMAIL" \
  --agree-tos \
  --no-eff-email

echo "[SSL] Ativando configuracao HTTPS no Nginx..."
sed "s/SEU_DOMINIO/$DOMAIN/g" deploy/nginx/default.ssl.conf > deploy/nginx/active.conf
docker compose exec web nginx -s reload

echo "[SSL] HTTPS ativo em https://$DOMAIN !"
