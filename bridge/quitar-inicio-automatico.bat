@echo off
rem Quita el arranque automatico del auxiliar de My Xpedal.
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\My Xpedal auxiliar.lnk" 2>nul
echo Listo: el auxiliar ya no arrancara solo.
pause
