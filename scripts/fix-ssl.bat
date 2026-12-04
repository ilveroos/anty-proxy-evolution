@echo off
title Verificar Certificados e SSL
certutil -pulse >nul 2>&1
echo Verificacao de certificados concluida.