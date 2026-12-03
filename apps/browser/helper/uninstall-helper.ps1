# Uninstall the local helper. The extension folder is left in place.
# powershell -ExecutionPolicy Bypass -File .\uninstall-helper.ps1
# UTF-8 with BOM, and the executable text is ASCII. See install-helper.ps1.
$ErrorActionPreference = "Stop"

function Msg([int[]]$codes) {
  return -join ($codes | ForEach-Object { [char]$_ })
}

$bin = Join-Path $env:LOCALAPPDATA "bitwarden-authenticator-helper\zh-authenticator-helper.exe"
if (-not (Test-Path -LiteralPath $bin)) {
  throw (Msg @(0x6CA1,0x6709,0x627E,0x5230,0x5DF2,0x5B89,0x88C5,0x7684,0x5C0F,0x52A9,0x624B,0x3002))
}
& $bin uninstall
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
