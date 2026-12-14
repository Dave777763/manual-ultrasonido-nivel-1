@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Manual de Ultrasonido Nivel I - Servidor de Voz Neuronal
echo Iniciando Manual de Ultrasonido Nivel I con voces neuronales...
echo.
python herramientas\servidor.py --port 8765 --open
if errorlevel 1 (
  echo.
  echo No se pudo iniciar el servidor. Verifica que Python 3 este instalado.
  pause
)
