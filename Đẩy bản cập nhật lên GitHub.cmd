@echo off
title AuraMix - Publish to GitHub (Ottodepzai/aura-music)
cd /d "%~dp0"
node "%~dp0scripts\push-github.mjs"
pause
