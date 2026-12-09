@echo off
title F1 Telemetry Command Center Server
pushd "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-https.ps1" %*
set "launchExit=%errorlevel%"
popd
pause
exit /b %launchExit%
