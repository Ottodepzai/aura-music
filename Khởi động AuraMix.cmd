@echo off
chcp 65001 >nul
rem NSIS updates the installed copy, including custom install locations reached by its shortcut.
set "APP_LINK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\AuraMix.lnk"
if exist "%APP_LINK%" (
  start "" "%APP_LINK%"
  exit /b 0
)
if exist "%LOCALAPPDATA%\Programs\AuraMix\AuraMix.exe" (
  start "" "%LOCALAPPDATA%\Programs\AuraMix\AuraMix.exe"
  exit /b 0
)
set "APP_EXE=%~dp0release\win-unpacked\AuraMix.exe"
if exist "%APP_EXE%" (
  start "" "%APP_EXE%"
  exit /b 0
)
echo [AuraMix] Building desktop app first...
cd /d "%~dp0"
call npm run desktop:build
if exist "%APP_EXE%" (
  start "" "%APP_EXE%"
)
