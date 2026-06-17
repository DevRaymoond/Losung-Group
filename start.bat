@echo off
setlocal
title Criador de Grupos por Regiao

cd /d "%~dp0"

REM 1) Usa o Node do sistema se existir; senao, usa o Node portatil baixado.
where node >nul 2>nul
if %errorlevel%==0 (
  set "NODE=node"
) else (
  set "NODEDIR=%LOCALAPPDATA%\node-portable\node-v22.17.0-win-x64"
  if exist "%NODEDIR%\node.exe" (
    set "PATH=%NODEDIR%;%PATH%"
    set "NODE=%NODEDIR%\node.exe"
  ) else (
    echo.
    echo  Node.js nao encontrado.
    echo  Instale em https://nodejs.org ^(versao LTS^) e rode este arquivo novamente.
    echo.
    pause
    exit /b 1
  )
)

REM 2) Instala dependencias na primeira execucao.
if not exist "node_modules" (
  echo Instalando dependencias ^(primeira vez, pode demorar^)...
  call npm install --no-audit --no-fund
)

REM 3) Abre o navegador e sobe o servidor.
start "" http://localhost:3000
echo.
echo  Servidor iniciando em http://localhost:3000
echo  Feche esta janela para encerrar o robo.
echo.
"%NODE%" server.js

endlocal
