@echo off
REM lbh-aux robot — one extraction run. Called by Windows Task Scheduler.
cd /d "%~dp0.."
node dist\index.js %*
exit /b %ERRORLEVEL%
