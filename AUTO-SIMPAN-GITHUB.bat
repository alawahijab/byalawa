@echo off
title ALAWA - Auto simpan ke GitHub
cd /d "%~dp0"
node tools\auto-push.js
pause
