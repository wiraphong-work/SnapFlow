# Snagit Studio Windows Auto-Setup Script
param(
    [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"

# Locate SnagitStudio.exe
$targetExe = Join-Path $PSScriptRoot "..\apps\snagit-studio\dist\SnagitStudio-win32-x64\SnagitStudio.exe"
$resolvedExe = [System.IO.Path]::GetFullPath($targetExe)

if (-not (Test-Path $resolvedExe)) {
    Write-Error "SnagitStudio.exe not found at: $resolvedExe`nPlease build the app first."
    exit 1
}

$workDir = [System.IO.Path]::GetDirectoryName($resolvedExe)
$wsh = New-Object -ComObject WScript.Shell

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Snagit Studio - Windows Integration Setup" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Desktop Shortcut with Windows Hotkey (Ctrl+Alt+S)
$desktopPath = [Environment]::GetFolderPath('Desktop')
$desktopLnk = Join-Path $desktopPath "Snagit Studio.lnk"
$sc = $wsh.CreateShortcut($desktopLnk)
$sc.TargetPath = $resolvedExe
$sc.WorkingDirectory = $workDir
$sc.Hotkey = "Ctrl+Alt+S"
$sc.Description = "Snagit Studio - Screen Capture & Annotator"
$sc.Save()
Write-Host "[1/3] Desktop Shortcut created: $desktopLnk" -ForegroundColor Green
Write-Host "      -> Windows Explorer Hotkey: Ctrl+Alt+S" -ForegroundColor DarkGreen

# 2. Start Menu Shortcut (Searchable in Windows Start Menu)
$startMenuPrograms = [Environment]::GetFolderPath('Programs')
$startMenuLnk = Join-Path $startMenuPrograms "Snagit Studio.lnk"
$sc2 = $wsh.CreateShortcut($startMenuLnk)
$sc2.TargetPath = $resolvedExe
$sc2.WorkingDirectory = $workDir
$sc2.Description = "Snagit Studio - Screen Capture & Annotator"
$sc2.Save()
Write-Host "[2/3] Start Menu Shortcut created: $startMenuLnk" -ForegroundColor Green

# 3. Windows Startup Registry (Run at boot silently in System Tray)
$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$regValue = "`"$resolvedExe`" --hidden"
Set-ItemProperty -Path $regPath -Name "SnagitStudio" -Value $regValue
Write-Host "[3/3] Windows Startup registered (HKCU Run key): $regValue" -ForegroundColor Green

# 4. Launch right now if requested
if (-not $NoLaunch) {
    $running = Get-Process -Name SnagitStudio -ErrorAction SilentlyContinue
    if (-not $running) {
        Start-Process -FilePath $resolvedExe -ArgumentList "--hidden"
        Start-Sleep -Milliseconds 600
        Write-Host ""
        Write-Host "Snagit Studio is now RUNNING silently in your System Tray!" -ForegroundColor Magenta
    } else {
        Write-Host ""
        Write-Host "Snagit Studio is already running in background." -ForegroundColor Yellow
    }
}

Write-Host ""
Write-Host "All setup complete! You can now press:" -ForegroundColor Cyan
Write-Host "  - Ctrl + Q         : Capture screen anywhere" -ForegroundColor White
Write-Host "  - Ctrl + Shift + S : Show / Toggle Snagit Editor" -ForegroundColor White
Write-Host "  - Ctrl + Alt + S   : Windows Native Launch Hotkey" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Cyan
