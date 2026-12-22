@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js ist nicht installiert.
  echo Installiere zuerst Node.js 22 oder neuer: https://nodejs.org/
  echo Danach dieses Fenster schliessen und start.bat erneut oeffnen.
  pause
  exit /b 1
)
node -e "if (Number(process.versions.node.split('.')[0]) < 22) process.exit(1)" >nul 2>nul
if errorlevel 1 (
  echo Nova benoetigt Node.js 22 oder neuer.
  echo Installiere eine aktuelle Version: https://nodejs.org/
  pause
  exit /b 1
)
if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Die Datei .env wurde erstellt.
  echo Optional: Trage deinen NOVA_ADMIN_USERNAME in .env ein, um Admin zu werden.
  echo Fuer Novas lokales Modell ist kein API-Schluessel noetig.
  echo Danach start.bat erneut starten.
  pause
  exit /b 1
)
echo Nova wird gestartet. Oeffne die Adresse, die das Server-Terminal anzeigt.
echo Dieses Fenster offen lassen, solange du Nova verwendest.
start "" "http://127.0.0.1:3000/"
npm start
pause
