!macro customInstall
  DetailPrint "Configurando diretorios e executando rotinas iniciais do Anty Proxy..."
  CreateDirectory "$INSTDIR\resources\scripts"
  IfFileExists "$INSTDIR\resources\scripts\post-install-setup.bat" 0 +2
    ExecWait '"$INSTDIR\resources\scripts\post-install-setup.bat" "$INSTDIR"'
!macroend

!macro customUnInstall
  DetailPrint "Finalizando processos em segundo plano..."
  ExecWait 'taskkill /F /IM firefox.exe /FI "WINDOWTITLE eq *Anty*" 2>nul'
!macroend