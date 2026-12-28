@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"
node servidor\situacao.js
if errorlevel 1 start "ERP Auto" /min cmd /c servidor\manter.bat
node servidor\situacao.js --esperar
if errorlevel 1 (
  echo O sistema nao abriu. Veja a mensagem na janela "ERP Auto".
  pause
  exit /b 1
)
for /f "usebackq delims=" %%u in (`node servidor\situacao.js --url`) do start "" msedge --kiosk %%u/totem --edge-kiosk-type=fullscreen --no-first-run
