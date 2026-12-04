@echo off
title Reparar Integridade Local
set "APP_DATA_DIR=%APPDATA%\anty-proxy-evolution"
if not exist "%APP_DATA_DIR%" mkdir "%APP_DATA_DIR%"
if not exist "%APP_DATA_DIR%\browser_profiles" mkdir "%APP_DATA_DIR%\browser_profiles"
if not exist "%APP_DATA_DIR%\logs" mkdir "%APP_DATA_DIR%\logs"
ipconfig /flushdns >nul 2>&1
echo Diretorios e cache verificados com sucesso.