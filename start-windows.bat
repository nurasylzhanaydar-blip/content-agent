@echo off
chcp 65001 >nul
REM Контент агентін офис компьютерінде іске қосу (Windows).
REM Task Scheduler арқылы "компьютер қосылғанда" іске қосылатын етіп қоюға болады.
cd /d "%~dp0"

where node >nul 2>nul || (echo [ҚАТЕ] Node.js орнатылмаған: https://nodejs.org & goto fail)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || (echo [ҚАТЕ] Node.js 22.13 немесе жаңасы керек: https://nodejs.org & goto fail)
if not exist .env (echo [ҚАТЕ] .env файлы жоқ. .env.example файлын .env деп көшіріп, кілттерді жазыңыз. & goto fail)

echo Тәуелділіктер орнатылуда...
call npm install --no-audit --no-fund || (echo [ҚАТЕ] npm install сәтсіз аяқталды. node_modules қалтасын өшіріп, қайталаңыз. & goto fail)
echo Қосымша жиналуда...
call npm run build || (echo [ҚАТЕ] Жинау сәтсіз аяқталды. & goto fail)

set RESTARTS=0
:loop
echo Агент іске қосылды: http://localhost:3000
call npm start
set /a RESTARTS+=1
if %RESTARTS% GEQ 20 (echo [ҚАТЕ] Агент қайта-қайта тоқтап жатыр. Жоғарыдағы қатені қараңыз. & goto fail)
echo Агент тоқтап қалды, 10 секундтан кейін қайта қосылады...
timeout /t 10 /nobreak >nul
goto loop

:fail
echo.
pause
exit /b 1
