@echo off
rem Arranca Cordada: se pone al dia con el repo del equipo y la abre en el navegador. Cierra esta ventana para pararla.
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js: instalalo desde https://nodejs.org y vuelve a abrir esto. & pause & exit /b 1)
node scripts\arrancar.js --abrir
pause
