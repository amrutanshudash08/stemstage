@echo off
title StemStage - Live Server (your GPU)
set "BACKEND=%~dp0backend"

REM ---- set your own gate passcode here (any digits/letters) ----
set "STEMSTAGE_PASSCODE=changeme"

echo ============================================================
echo   StemStage live server - runs the website on YOUR GPU
echo ============================================================
echo.
echo Starting the backend (Demucs on your GPU)...
start "StemStage Backend" cmd /k ""%BACKEND%\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

echo Waiting for the backend to warm up...
timeout /t 10 /nobreak >nul

echo.
echo ============================================================
echo   PUBLIC URL appears below (https://....trycloudflare.com)
echo.
echo   Point your frontend at this URL (NEXT_PUBLIC_API_BASE) and
echo   redeploy. Quick-tunnel URLs change on every restart; use a
echo   named tunnel or a reserved ngrok domain for a stable URL.
echo ============================================================
echo.
echo Keep THIS window open while you use the website.
echo Close it (and the backend window) to take the site offline.
echo.

REM cloudflared.exe is not bundled in the repo - download it into backend\bin\
REM (https://github.com/cloudflare/cloudflared/releases) or use ngrok instead.
"%BACKEND%\bin\cloudflared.exe" tunnel --url http://127.0.0.1:8000
