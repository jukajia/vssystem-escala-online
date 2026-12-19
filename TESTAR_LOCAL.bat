@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Instale Node.js 24 LTS. & pause & exit /b 1)
echo Banco exclusivo VSSystem ja configurado.
call npm ci || (pause & exit /b 1)
call npm test || (pause & exit /b 1)
start "" http://localhost:5173
call npm run dev
pause
