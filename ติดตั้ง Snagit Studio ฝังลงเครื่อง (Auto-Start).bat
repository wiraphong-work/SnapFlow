@echo off
chcp 65001 >nul
title ติดตั้ง Snagit Studio เข้าเครื่อง (Auto-Start + Desktop Shortcut)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-windows.ps1"
pause
