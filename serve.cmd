@echo off
rem Starts the local Letter Rush server and opens the game. Double-click this file, or run: serve.cmd [port]
rem Uses -ExecutionPolicy Bypass for this one process only; your system's script policy is not changed.
set PORT=%1
if "%PORT%"=="" set PORT=8765
cd /d "%~dp0"
start "" http://localhost:%PORT%/
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Root "%~dp0." -Port %PORT%
pause
