$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "Building Triathlon.exe (release)..."
cargo build -p triathlon-desktop --release

$InstallDir = Join-Path $env:LOCALAPPDATA "Triathlon"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$SrcExe = Join-Path $PSScriptRoot "target\release\Triathlon.exe"
$DstExe = Join-Path $InstallDir "Triathlon.exe"
Copy-Item -Force $SrcExe $DstExe

$StartMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
$ShortcutPath = Join-Path $StartMenu "Triathlon.lnk"
$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = $DstExe
$Shortcut.WorkingDirectory = $InstallDir
$Shortcut.Description = "Triathlon Desktop Client"
$Shortcut.Save()

Write-Host "Installed: $DstExe"
Write-Host "Start Menu shortcut: $ShortcutPath"
