@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\scripts\stop-local.ps1"
echo.
pause
