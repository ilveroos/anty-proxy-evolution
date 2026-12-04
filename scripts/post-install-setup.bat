@echo off
setlocal EnableDelayedExpansion
title Anty Proxy - Configuracao Automatica

set "INSTALL_DIR=%~1"
if "%INSTALL_DIR%"=="" set "INSTALL_DIR=%~dp0.."

set "LOG_DIR=%APPDATA%\anty-proxy-evolution\logs"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"
set "LOG_FILE=%LOG_DIR%\auto-setup.log"

echo [%date% %time%] Iniciando rotinas automaticas em "%INSTALL_DIR%" >> "%LOG_FILE%"

set "API_URL=%ANTY_REMOTE_API_URL%"
if "%API_URL%"=="" set "API_URL=http://127.0.0.1:8787"

rem Verifica se ha resposta HTTP na API remota configurada
powershell -NoProfile -Command ^
  "try { $r = Invoke-WebRequest -Uri '%API_URL%' -TimeoutSec 2 -UseBasicParsing; exit 0 } catch { exit 1 }" >nul 2>&1

if %errorlevel% neq 0 (
  echo [%date% %time%] Servico remoto nao alcancavel em %API_URL%. Executando manutencao local automatica... >> "%LOG_FILE%"
  ipconfig /flushdns >nul 2>&1
  netsh winhttp reset proxy >nul 2>&1
) else (
  echo [%date% %time%] Servico remoto acessivel em %API_URL%. >> "%LOG_FILE%"
)

rem Se Node/NPX e playwright-core existirem na pasta de instalacao, garante o Chromium do Playwright
if exist "%INSTALL_DIR%\resources\app\node_modules\playwright-core" (
  where npx >nul 2>&1
  if !errorlevel! equ 0 (
    echo [%date% %time%] Verificando navegador Chromium do Playwright... >> "%LOG_FILE%"
    pushd "%INSTALL_DIR%\resources\app"
    npx --yes playwright-core install chromium >> "%LOG_FILE%" 2>&1
    popd
  )
)

echo [%date% %time%] Rotinas automaticas concluidas. >> "%LOG_FILE%"
exit /b 0