# Igreja em Crescimento (AVIVA)

Sistema web completo, responsivo (computador e celular, PWA instalável) e pronto para produção para o planejamento, execução e acompanhamento pastoral distrital da Igreja Adventista do Sétimo Dia (IASD), baseado na ficha **Igreja em Crescimento** da Associação Sul-Mato-Grossense (6 indicadores em ciclo de 4 anos).

---

## Portas locais configuradas (sem conflito com os demais sistemas)

| Serviço | Porta local |
|---|---|
| Frontend (Vite) | `http://localhost:5175` |
| Backend (Express API) | `http://localhost:4020` |
| PostgreSQL (Docker dev) | `localhost:5455` |
| Mailpit (SMTP de testes local) | SMTP `1025` / Painel Web `http://localhost:8025` |
| WAHA (WhatsApp opcional dev) | `http://localhost:3095` |

---

## Logo oficial da IASD (`frontend/public/brand/`)

> **Atenção:** o sistema nunca desenha, gera, recolore, distorce nem recorta a logo oficial da IASD.

Coloque os arquivos oficiais obtidos no manual de identidade da IASD na pasta `frontend/public/brand/`:

- `frontend/public/brand/logo-light.svg` — versão oficial para fundo claro
- `frontend/public/brand/logo-dark.svg` — versão oficial para fundo escuro
- `frontend/public/brand/icon.png` — ícone oficial quadrado (512×512) para favicon, PDF oficial e instalação PWA

Enquanto esses arquivos não forem colocados na pasta, o sistema exibe apenas o nome configurável (`Igreja em Crescimento`) sem erro visual.

---

## Como rodar em desenvolvimento (localhost)

1. **Inicie o Docker Desktop** e suba o PostgreSQL e o Mailpit:
   ```powershell
   npm run dev:services
   ```
2. **Configure o arquivo de ambiente do backend** (se ainda não existir):
   Copie `.env.example` para `backend/.env` e ajuste as variáveis desejadas.
3. **Execute as migrações e a carga inicial** (apenas os 6 indicadores, 27 itens oficiais e 16 áreas/ministérios):
   ```powershell
   npm run db:migrate
   npm run db:seed
   ```
4. **Inicie backend e frontend** (em dois terminais):
   ```powershell
   npm run dev:backend
   npm run dev:frontend
   ```
5. Acesse `http://localhost:5175`. Os e-mails de confirmação de conta, alteração de e-mail e redefinição de senha enviados localmente podem ser visualizados em `http://localhost:8025` (Mailpit).

---

## Testes automatizados e build

```powershell
npm test
npm run build
```

---

## Publicação em produção na VPS (WinSCP + PuTTY + Docker + SSL + Backup)

### 1. Pré-requisitos na VPS (Ubuntu/Debian)
Conecte-se à VPS pelo **PuTTY** e instale o Docker e Docker Compose (se ainda não tiver):
```bash
sudo apt update && sudo apt install -y docker.io docker-compose-plugin
sudo systemctl enable --now docker
mkdir -p /opt/igreja-em-crescimento
```

### 2. Enviar os arquivos com WinSCP
1. Abra o **WinSCP** e conecte via SFTP à sua VPS.
2. Envie a pasta do projeto para `/opt/igreja-em-crescimento` (**não envie** `node_modules`, `dist`, nem `backend/.env`).
3. Coloque a logo oficial da IASD em `/opt/igreja-em-crescimento/frontend/public/brand/` (`logo-light.svg`, `logo-dark.svg` e `icon.png`).

### 3. Configurar o `.env` de produção (pelo PuTTY)
```bash
cd /opt/igreja-em-crescimento
cp .env.example .env
nano .env
```
Ajuste obrigatoriamente no `.env`:
- `NODE_ENV=production`
- `APP_URL=https://seu-dominio.com.br`
- `API_URL=https://seu-dominio.com.br`
- `COOKIE_SECURE=true` e `TRUST_PROXY=true`
- `POSTGRES_PASSWORD=<senha forte>`
- `TOKEN_ENCRYPTION_KEY=<64 caracteres hex>` (gere com `openssl rand -hex 32`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` (gere com `npx web-push generate-vapid-keys`)
- (Opcional) `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://seu-dominio.com.br/api/google-calendar/callback`
- (Opcional) `WAHA_URL=http://waha:3000` e `WAHA_API_KEY=<chave>` caso suba com `--profile whatsapp`

### 4. Subir os containers e ativar HTTPS (Let's Encrypt / Certbot)
Aponte o registro DNS `A` do seu domínio para o IP da VPS e execute:
```bash
chmod +x deploy/scripts/*.sh
./deploy/scripts/init-ssl.sh seu-dominio.com.br seu-email@adventistas.org
```
As migrações Prisma (`prisma migrate deploy`) e a carga inicial oficial são aplicadas automaticamente na inicialização do container `backend` (sem nunca apagar dados existentes).

### 5. Backup diário automático e renovação SSL (cron)
Abra o crontab com `crontab -e` e adicione:
```cron
# Backup diario do PostgreSQL as 03:00 UTC (retencao 14 dias)
0 3 * * * cd /opt/igreja-em-crescimento && ./deploy/scripts/backup.sh >> /var/log/aviva-backup.log 2>&1

# Renovacao automatica do certificado SSL todo dia as 04:00
0 4 * * * cd /opt/igreja-em-crescimento && docker compose --profile ssl run --rm certbot renew --quiet && docker compose exec -T web nginx -s reload
```

### 6. Como testar restauração de backup
```bash
./deploy/scripts/restore.sh ./backups/aviva_YYYYMMDD_HHMMSS.sql.gz
```

---

## Google Agenda (OAuth 2.0 — Produção e Google Workspace)

1. Crie credenciais OAuth 2.0 no Google Cloud Console (tipo **Aplicativo da Web**) com URI de redirecionamento:
   - Localhost: `http://localhost:4020/api/google-calendar/callback`
   - Produção: `https://seu-dominio/api/google-calendar/callback`
2. Preencha `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` e `TOKEN_ENCRYPTION_KEY` no `.env`.
3. **Antes do uso real, publique o app OAuth ("Em produção")**:
   - No modo **Testing**, os tokens de atualização expiram em **7 dias** e há limite de 100 usuários de teste.
   - Publicado sem verificação com escopos sensíveis, exibe aviso de app não verificado e tem limite de 100 usuários no total; para uso amplo, solicite a verificação do Google.
   - Se a igreja/associação usar **Google Workspace**, o administrador do domínio pode marcar o app como **"Confiável"**, eliminando o limite de 7 dias e os avisos para contas do domínio.

---

## Status das fases

- [x] **Fase 1:** Projeto, banco, cadastro, login, redefinir senha, Meus Dados, temas e logo
- [x] **Fase 2:** Distritos, convites, perfis e igrejas
- [x] **Fase 3:** Indicadores, 4 anos, ações e marcações
- [x] **Fase 4:** Metas, cálculos, painel e gráficos
- [x] **Fase 5:** Kanban e agenda interna
- [x] **Fase 6:** Lembretes (sistema, e-mail, push, Google Agenda e WhatsApp) e mensagens
- [x] **Fase 7:** Google Agenda
- [x] **Fase 8:** Relatórios (PDF/Excel), Extras (Onboarding, Busca Global, Histórico), PWA completo e Publicação (Docker Compose, Nginx, Certbot e Backup)
