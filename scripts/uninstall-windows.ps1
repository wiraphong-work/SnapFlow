# Snagit Studio Windows Removal Script
$ErrorActionPreference = "SilentlyContinue"

Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host "  Snagit Studio - Windows Integration Removal" -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Yellow

# 1. Remove Desktop Shortcut
$desktopPath = [Environment]::GetFolderPath('Desktop')
$desktopLnk = Join-Path $desktopPath "Snagit Studio.lnk"
if (Test-Path $desktopLnk) {
    Remove-Item $desktopLnk -Force
    Write-Host "[1/3] Removed Desktop Shortcut" -ForegroundColor Green
}

# 2. Remove Start Menu Shortcut
$startMenuPrograms = [Environment]::GetFolderPath('Programs')
$startMenuLnk = Join-Path $startMenuPrograms "Snagit Studio.lnk"
if (Test-Path $startMenuLnk) {
    Remove-Item $startMenuLnk -Force
    Write-Host "[2/3] Removed Start Menu Shortcut" -ForegroundColor Green
}

# 3. Remove from Startup Registry
$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
Remove-ItemProperty -Path $regPath -Name "SnagitStudio" -Force
Write-Host "[3/3] Removed from Windows Startup Registry" -ForegroundColor Green

# 4. Stop running process
Stop-Process -Name SnagitStudio -Force
Write-Host ""
Write-Host "Stopped running SnagitStudio process." -ForegroundColor Magenta
Write-Host "Uninstallation complete." -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Yellow
