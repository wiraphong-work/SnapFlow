@echo off
chcp 65001 >nul
title ถอนการติดตั้ง Snagit Studio จาก Windows
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\uninstall-windows.ps1"
pause
