param(
  [switch]$SkipBrowser
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $ProjectRoot

$Host.UI.RawUI.WindowTitle = 'Igreja em Crescimento - Iniciando ambiente local'

function Test-HttpOk([string]$Url) {
  try {
    $res = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 2 -ErrorAction Stop
    return ($res.StatusCode -ge 200 -and $res.StatusCode -lt 400)
  } catch {
    return $false
  }
}

Write-Host '==============================================================' -ForegroundColor Cyan
Write-Host '  IGREJA EM CRESCIMENTO (AVIVA) - INICIADOR LOCAL DE TESTES' -ForegroundColor Cyan
Write-Host '==============================================================' -ForegroundColor Cyan
Write-Host "Pasta do projeto: $ProjectRoot"
Write-Host ''

# 1. Verificar Docker Desktop
Write-Host '[1/6] Verificando Docker Desktop...' -ForegroundColor Yellow
$dockerOk = $false
try {
  docker info 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { $dockerOk = $true }
} catch {
  $dockerOk = $false
}

if (-not $dockerOk) {
  Write-Host 'Docker nao esta rodando. Tentando abrir o Docker Desktop...'
  $candidates = @(
    "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
    "$env:LocalAppData\Docker\Docker Desktop.exe"
  )
  $dockerExe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $dockerExe) {
    Write-Host '[ERRO] Docker Desktop nao encontrado automaticamente.' -ForegroundColor Red
    Write-Host 'Abra o Docker Desktop manualmente e clique neste arquivo novamente.'
    exit 1
  }
  Start-Process -FilePath $dockerExe
  $waited = 0
  while ($waited -lt 120) {
    Start-Sleep -Seconds 3
    $waited += 3
    docker info 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
      $dockerOk = $true
      break
    }
    Write-Host "   ... aguardando Docker Desktop (${waited}s)"
  }
  if (-not $dockerOk) {
    Write-Host '[ERRO] O Docker Desktop demorou mais de 2 minutos para responder.' -ForegroundColor Red
    exit 1
  }
}
Write-Host '   OK: Docker Desktop ativo.' -ForegroundColor Green
Write-Host ''

# 2. Subir PostgreSQL e Mailpit
Write-Host '[2/6] Subindo PostgreSQL (5455) e Mailpit (8025)...' -ForegroundColor Yellow
docker compose -f docker-compose.dev.yml up -d
if ($LASTEXITCODE -ne 0) {
  Write-Host '[ERRO] Falha ao subir os containers Docker.' -ForegroundColor Red
  exit 1
}

$pgReady = $false
for ($i = 0; $i -lt 30; $i++) {
  docker exec aviva_postgres_dev pg_isready -U aviva -d aviva 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) {
    $pgReady = $true
    break
  }
  Start-Sleep -Seconds 2
}
if (-not $pgReady) {
  Write-Host '[ERRO] PostgreSQL nao respondeu a tempo.' -ForegroundColor Red
  exit 1
}
Write-Host '   OK: PostgreSQL e Mailpit prontos.' -ForegroundColor Green
Write-Host ''

# 3. Conferir .env e dependencias
Write-Host '[3/6] Conferindo backend\.env e dependencias...' -ForegroundColor Yellow
$backendEnv = Join-Path $ProjectRoot 'backend\.env'
$envExample = Join-Path $ProjectRoot '.env.example'
if (-not (Test-Path -LiteralPath $backendEnv)) {
  Copy-Item -LiteralPath $envExample -Destination $backendEnv -Force
  Write-Host '   backend\.env criado a partir de .env.example.'
}
if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'backend\node_modules'))) {
  Write-Host '   Instalando dependencias do backend...'
  npm --prefix backend install
  if ($LASTEXITCODE -ne 0) { exit 1 }
}
if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'frontend\node_modules'))) {
  Write-Host '   Instalando dependencias do frontend...'
  npm --prefix frontend install
  if ($LASTEXITCODE -ne 0) { exit 1 }
}
Write-Host '   OK: Configuracao e dependencias prontas.' -ForegroundColor Green
Write-Host ''

# 4. Aplicar migracoes e carga inicial oficial
Write-Host '[4/6] Aplicando migracoes Prisma e carga oficial (6 indicadores, 27 itens)...' -ForegroundColor Yellow
npm --prefix backend run db:deploy
if ($LASTEXITCODE -ne 0) {
  Write-Host '[ERRO] Falha ao aplicar migracoes.' -ForegroundColor Red
  exit 1
}
npm --prefix backend run db:seed
if ($LASTEXITCODE -ne 0) {
  Write-Host '[ERRO] Falha ao executar seed oficial.' -ForegroundColor Red
  exit 1
}
Write-Host '   OK: Banco de dados atualizado.' -ForegroundColor Green
Write-Host ''

# 5. Subir Backend (4020) e Frontend (5175) em janelas proprias
Write-Host '[5/6] Iniciando servidores Backend (4020) e Frontend (5175)...' -ForegroundColor Yellow
$backendDir = Join-Path $ProjectRoot 'backend'
$frontendDir = Join-Path $ProjectRoot 'frontend'

if (Test-HttpOk 'http://localhost:4020/api/health') {
  Write-Host '   Backend ja esta rodando na porta 4020.'
} else {
  Start-Process -FilePath 'powershell.exe' `
    -WorkingDirectory $backendDir `
    -ArgumentList '-NoExit', '-NoProfile', '-Command', '$Host.UI.RawUI.WindowTitle = "AVIVA - Backend (NAO FECHE)"; Write-Host "NAO FECHE ESTA JANELA enquanto estiver usando o sistema." -ForegroundColor Yellow; npm run dev'
}

if (Test-HttpOk 'http://localhost:5175') {
  Write-Host '   Frontend ja esta rodando na porta 5175.'
} else {
  Start-Process -FilePath 'powershell.exe' `
    -WorkingDirectory $frontendDir `
    -ArgumentList '-NoExit', '-NoProfile', '-Command', '$Host.UI.RawUI.WindowTitle = "AVIVA - Frontend (NAO FECHE)"; Write-Host "NAO FECHE ESTA JANELA enquanto estiver usando o sistema." -ForegroundColor Yellow; npm run dev'
}

Write-Host '   Aguardando servidores responderem...'
$bothUp = $false
for ($i = 0; $i -lt 45; $i++) {
  $bOk = Test-HttpOk 'http://localhost:4020/api/health'
  $fOk = Test-HttpOk 'http://localhost:5175'
  if ($bOk -and $fOk) {
    $bothUp = $true
    break
  }
  Start-Sleep -Seconds 2
}

if ($bothUp) {
  Write-Host '   OK: Backend (4020) e Frontend (5175) estao ONLINE!' -ForegroundColor Green
} else {
  Write-Host '[AVISO] Um dos servidores demorou para responder. Confira as janelas abertas do Backend e Frontend.' -ForegroundColor Red
}
Write-Host ''

# 6. Abrir navegador automaticamente
if (-not $SkipBrowser) {
  Write-Host '[6/6] Abrindo o sistema no navegador...' -ForegroundColor Yellow
  Start-Process 'http://localhost:5175'
}

Write-Host ''
Write-Host '==============================================================' -ForegroundColor Green
Write-Host '  SISTEMA PRONTO PARA USO LOCAL!' -ForegroundColor Green
Write-Host '==============================================================' -ForegroundColor Green
Write-Host '  Sistema Web (use este endereco):  http://localhost:5175'
Write-Host '  E-mails locais (Mailpit):         http://localhost:8025'
Write-Host '  API Health (backend):             http://localhost:4020/api/health'
Write-Host ''
Write-Host '  DICA: Ao criar sua conta de pastor (@adventistas.org), abra'
Write-Host '  http://localhost:8025 para clicar no link de confirmacao!'
Write-Host ''
Write-Host '  Para desligar tudo depois, clique em: parar-sistema-local.bat'
Write-Host '==============================================================' -ForegroundColor Green
Write-Host ''
