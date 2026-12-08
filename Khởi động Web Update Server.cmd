@echo off
title AuraMix - Web Auto-Update Portal (Port 4010)
cd /d "%~dp0"
echo Starting AuraMix Web Auto-Update Server on http://localhost:4010 ...
start "" "http://localhost:4010"
node "%~dp0update-server\server.mjs"
pause
