@echo off
title Timesheets website - keep this window open
cd /d "%~dp0app"
echo Timesheets is running at http://localhost:4820
echo Close this window to stop it.
node dist/server/index.mjs
pause
