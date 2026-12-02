@echo off
rem My Xpedal - auxiliar local. Doble clic para iniciarlo. Queda en una ventana minimizada (no la cierres mientras uses My Xpedal).
setlocal
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY where py >nul 2>nul && set "PY=py -3"
if not defined PY (
  echo No encuentro Python. Instalalo desde https://www.python.org/downloads/ marcando "Add Python to PATH".
  pause
  exit /b 1
)
rem Lectura en vivo (WinUSB): necesita pyusb y libusb-package (se instalan solo para tu usuario)
%PY% -m pip install --user --quiet pyusb libusb-package >nul 2>nul
start "My Xpedal auxiliar" /min cmd /k %PY% "%~dp0xpedal_bridge.py"
