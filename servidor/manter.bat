@echo off
chcp 65001 >nul
title ERP Auto - nao feche esta janela
cd /d "%~dp0.."
:inicio
node servidor\index.js
echo O sistema parou. Vou abrir de novo em 5 segundos.
timeout /t 5 >nul
goto inicio
