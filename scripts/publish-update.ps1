param(
  [string]$Version = "",
  [string]$Note = "Update features and improvements",
  [string]$Repo = ""
)

$ErrorActionPreference = "Stop"
$studioDir = Split-Path -Parent $PSScriptRoot
$appDir = Join-Path $studioDir "apps\snagit-studio"
$verFile = Join-Path $appDir "version.json"
$pkgFile = Join-Path $appDir "package.json"
$releasesDir = Join-Path $appDir "releases"
$zipOut = Join-Path $releasesDir "app-update.zip"

$verRaw = [System.IO.File]::ReadAllText($verFile, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
$pkgRaw = [System.IO.File]::ReadAllText($pkgFile, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
$verObj = $verRaw | ConvertFrom-Json
$pkgObj = $pkgRaw | ConvertFrom-Json

if ([string]::IsNullOrWhiteSpace($Version)) {
  $parts = $verObj.version.Split('.')
  $patch = [int]$parts[2] + 1
  $Version = "$($parts[0]).$($parts[1]).$patch"
}

if (-not [string]::IsNullOrWhiteSpace($Repo)) {
  $cleanRepo = $Repo -replace '^https?://(www\.)?github\.com/', '' -replace '\.git$', '' -replace '/+$', ''
  $verObj.repo = $cleanRepo
}

$verObj.version = $Version
$verObj.releaseDate = (Get-Date -Format "yyyy-MM-dd")
if (-not [string]::IsNullOrWhiteSpace($Note)) {
  $existing = @($verObj.changelog | Where-Object { $_ -ne $Note } | Select-Object -First 4)
  $verObj.changelog = @($Note) + $existing
}
$pkgObj.version = $Version

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($verFile, ($verObj | ConvertTo-Json -Depth 5), $utf8NoBom)
[System.IO.File]::WriteAllText($pkgFile, ($pkgObj | ConvertTo-Json -Depth 5), $utf8NoBom)

# Sync to local dist if present
$distAppDir = Join-Path $appDir "dist\SnagitStudio-win32-x64\resources\app"
if (Test-Path $distAppDir) {
  Copy-Item -Path (Join-Path $appDir "main.js") -Destination (Join-Path $distAppDir "main.js") -Force
  Copy-Item -Path (Join-Path $appDir "preload.js") -Destination (Join-Path $distAppDir "preload.js") -Force
  Copy-Item -Path $verFile -Destination (Join-Path $distAppDir "version.json") -Force
  Copy-Item -Path $pkgFile -Destination (Join-Path $distAppDir "package.json") -Force
  Copy-Item -Path (Join-Path $appDir "src\*") -Destination (Join-Path $distAppDir "src") -Recurse -Force
}

# Build lightweight app-update.zip
if (-not (Test-Path $releasesDir)) {
  New-Item -ItemType Directory -Path $releasesDir | Out-Null
}
if (Test-Path $zipOut) {
  Remove-Item $zipOut -Force
}

$stageDir = Join-Path $env:TEMP "snagit_pack_stage_$(Get-Random)"
New-Item -ItemType Directory -Path $stageDir | Out-Null
Copy-Item -Path (Join-Path $appDir "main.js") -Destination $stageDir -Force
Copy-Item -Path (Join-Path $appDir "preload.js") -Destination $stageDir -Force
Copy-Item -Path $pkgFile -Destination $stageDir -Force
Copy-Item -Path $verFile -Destination $stageDir -Force
if (Test-Path (Join-Path $appDir "assets")) {
  Copy-Item -Path (Join-Path $appDir "assets") -Destination (Join-Path $stageDir "assets") -Recurse -Force
}
Copy-Item -Path (Join-Path $appDir "src") -Destination (Join-Path $stageDir "src") -Recurse -Force

Compress-Archive -Path (Join-Path $stageDir "*") -DestinationPath $zipOut -Force
Remove-Item $stageDir -Recurse -Force

$sizeKb = [Math]::Round((Get-Item $zipOut).Length / 1KB, 1)
Write-Host "[OK] Built update package v$Version -> $zipOut ($sizeKb KB)" -ForegroundColor Green
Write-Host "Next: git add -A ; git commit -m 'Release v$Version' ; git push" -ForegroundColor Cyan
