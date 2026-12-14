$ErrorActionPreference = 'Continue'
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $ProjectRoot

$Host.UI.RawUI.WindowTitle = 'Igreja em Crescimento - Encerrando ambiente local'

Write-Host '==============================================================' -ForegroundColor Cyan
Write-Host '  IGREJA EM CRESCIMENTO (AVIVA) - ENCERRANDO AMBIENTE LOCAL' -ForegroundColor Cyan
Write-Host '==============================================================' -ForegroundColor Cyan
Write-Host ''

Write-Host '[1/2] Encerrando servidores Backend (4020) e Frontend (5175)...' -ForegroundColor Yellow
foreach ($port in @(4020, 5175)) {
  $pids = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($pidItem in $pids) {
    if ($pidItem -gt 4) {
      Stop-Process -Id $pidItem -Force -ErrorAction SilentlyContinue
    }
  }
}

Write-Host '[2/2] Parando containers Docker de desenvolvimento (dados preservados)...' -ForegroundColor Yellow
docker compose -f docker-compose.dev.yml stop

Write-Host ''
Write-Host 'Ambiente local encerrado com seguranca (seu banco de dados foi preservado).' -ForegroundColor Green
Write-Host ''
