@echo off
rem My Xpedal - auxiliar local. Doble clic para iniciarlo (sin ventana si hay pythonw).
cd /d "%~dp0"
where pythonw >nul 2>nul && (start "" pythonw xpedal_bridge.py & exit /b)
python xpedal_bridge.py
pause
