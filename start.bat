@echo off
setlocal
cd /d "%~dp0"
title FormatForge
chcp 65001 >nul

set "NODE_BIN=node"
where node >nul 2>nul
if %errorlevel%==0 goto run

set "NODE_BIN=%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\bin\node.exe"
if exist "%NODE_BIN%" goto run

set "NODE_BIN=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if exist "%NODE_BIN%" goto run

echo.
echo   Node.js not found.
echo   Install Node.js 22+ from https://nodejs.org/ and run this file again.
echo.
pause
exit /b 1

:run
"%NODE_BIN%" server.mjs %*
if errorlevel 1 pause
