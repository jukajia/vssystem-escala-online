@echo off
setlocal
cd /d "%~dp0"
if not exist .env.local (echo Configure .env.local conforme README.md. & pause & exit /b 1)
call npm ci || (pause & exit /b 1)
call npm test || (pause & exit /b 1)
call npm run build || (pause & exit /b 1)
echo Build gerado na pasta dist.
pause
