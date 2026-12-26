$ErrorActionPreference = "Stop"
$desktopRoot = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source
$entry = Join-Path $desktopRoot "src\index.js"
$startup = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startup "LucaScale Desktop.lnk"

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $node
$shortcut.Arguments = "`"$entry`""
$shortcut.WorkingDirectory = $desktopRoot
$shortcut.WindowStyle = 7
$shortcut.Description = "LucaScale desktop presence agent"
$shortcut.Save()

Write-Host "Startup shortcut installed:"
Write-Host "  $shortcutPath"
Write-Host "It will run on the next Windows sign-in."
