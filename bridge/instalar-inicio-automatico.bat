@echo off
rem Hace que el auxiliar de My Xpedal arranque solo (minimizado) al iniciar sesion en Windows.
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\My Xpedal auxiliar.lnk"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath='%~dp0iniciar-auxiliar.bat'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
if exist "%LNK%" (echo Listo: el auxiliar arrancara solo con Windows.) else (echo No se pudo crear el acceso directo.)
pause
