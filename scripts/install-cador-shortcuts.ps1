# Cador kisayollarini olusturur: masaustu + Windows acilisinda otomatik baslatma.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root 'Cador.bat'
$ws = New-Object -ComObject WScript.Shell

function New-CadorShortcut([string]$path) {
  $lnk = $ws.CreateShortcut($path)
  $lnk.TargetPath = $target
  $lnk.WorkingDirectory = $root
  $lnk.WindowStyle = 7
  $lnk.IconLocation = 'C:\Windows\System32\shell32.dll,138'
  $lnk.Description = 'CADOR kisisel asistan'
  $lnk.Save()
  Write-Host "Olusturuldu: $path"
}

$desktop = [Environment]::GetFolderPath('Desktop')
$startup = [Environment]::GetFolderPath('Startup')

$old = Join-Path $desktop 'Jarvis.lnk'
if (Test-Path $old) { Remove-Item $old; Write-Host "Eski Jarvis kisayolu kaldirildi." }

New-CadorShortcut (Join-Path $desktop 'Cador.lnk')
New-CadorShortcut (Join-Path $startup 'Cador.lnk')
