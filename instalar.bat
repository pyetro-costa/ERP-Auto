@echo off
chcp 65001 >nul
cd /d "%~dp0"
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" 2>nul
if errorlevel 1 (
  echo Falta o Node.js 22.13 ou mais novo.
  echo Baixe a versao LTS em https://nodejs.org, instale e abra este arquivo de novo.
  pause
  exit /b 1
)
node servidor\instalar.js
pause
