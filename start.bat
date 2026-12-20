@echo off
title Tally Studio
cd /d "%~dp0"
start "" http://localhost:8088/studio/
node server.js
pause
