@echo off
setlocal
title Segno (dev)

cd /d "%~dp0"

if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
if exist "%APPDATA%\npm" set "PATH=%APPDATA%\npm;%PATH%"

call pnpm dev
if errorlevel 1 (
  echo.
  echo Segno exited with error code %errorlevel%.
  pause
)
endlocal
