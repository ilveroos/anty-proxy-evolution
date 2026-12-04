@echo off
title Instalar Dependencias de Navegador
where npx >nul 2>&1
if %errorlevel% neq 0 (
  echo Node.js / npx nao encontrado no PATH. Instale o Node.js LTS para baixar o Chromium do Playwright.
  exit /b 1
)
npx --yes playwright-core install chromium
echo Dependencias de navegador verificadas/instaladas.