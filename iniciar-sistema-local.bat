@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\scripts\start-local.ps1"
echo.
pause
