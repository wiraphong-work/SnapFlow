@echo off
chcp 65001 >nul
echo ========================================================
echo   ระบบสร้างแพ็กเกจอัปเดตและส่งขึ้น GitHub (Hot-Patch Update)
echo ========================================================
echo.
set /p NOTE="พิมพ์คำอธิบายสิ่งที่อัปเดตสั้นๆ (กด Enter ข้ามได้): "
if "%NOTE%"=="" set NOTE=อัปเดตฟีเจอร์ใหม่และปรับปรุงการทำงาน

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-update.ps1" -Note "%NOTE%"

echo.
git rev-parse --is-inside-work-tree >nul 2>&1
if %ERRORLEVEL% EQU 0 (
  echo กำลังส่งอัปเดตขึ้น GitHub (git add, commit, push)...
  git add -A
  git commit -m "Update: %NOTE%"
  git push
  echo ✅ ส่งขึ้น GitHub เรียบร้อย! เพื่อนๆ กดปุ่มอัปเดตในแอปได้เลย!
) else (
  echo ℹ️ สร้างไฟล์ app-update.zip เรียบร้อยแล้ว (ยังไม่ได้ผูก Git Repo ในโฟลเดอร์นี้)
)
echo.
pause
