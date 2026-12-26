@echo off
title LucaScale Desktop Setup
cd /d "%~dp0"

echo.
echo  LucaScale Desktop
echo  ----------------
echo  This installs autostart and opens sign-in.
echo  Use your team email (Bottin or Traebing).
echo  Supabase sends a Sign-in LINK — copy/paste that link,
echo  not a code.
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "Unblock-File -Path '%~dp0LucaScale-Desktop.ps1' -ErrorAction SilentlyContinue; & '%~dp0LucaScale-Desktop.ps1' -Install"

echo.
pause
