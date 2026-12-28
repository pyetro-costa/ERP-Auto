@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" 2>nul
if errorlevel 1 (
  echo Falta o Node.js 22.13 ou mais novo.
  echo Veja o passo 1 em docs\instalar.md e abra este arquivo de novo.
  pause
  exit /b 1
)
node servidor\instalar.js
pause
