@echo off
REM Контент агентін офис компьютерінде іске қосу (Windows).
REM Бұл файлды Task Scheduler арқылы "компьютер қосылғанда" іске қосылатын етіп қойыңыз.
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist .next call npm run build
:loop
call npm start
echo Агент тоқтап қалды, 10 секундтан кейін қайта қосылады...
timeout /t 10 /nobreak >nul
goto loop
