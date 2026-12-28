@echo off
cd /d "%~dp0"
curl -s -o nul http://localhost:3000/api/config
if errorlevel 1 start "ERP Auto" /min cmd /c servidor\manter.bat
curl -s -o nul --retry 30 --retry-delay 1 --retry-connrefused http://localhost:3000/api/config
if errorlevel 1 (
  echo O sistema nao abriu. Veja a mensagem na janela "ERP Auto".
  pause
  exit /b 1
)
start "" msedge --kiosk http://localhost:3000/totem --edge-kiosk-type=fullscreen --no-first-run
