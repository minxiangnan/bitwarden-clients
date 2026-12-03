# Install the local helper once.
# powershell -ExecutionPolicy Bypass -File .\install-helper.ps1
# When the folder is not found automatically:
# powershell -ExecutionPolicy Bypass -File .\install-helper.ps1 --path C:\extension
# UTF-8 with BOM. Windows PowerShell 5.1 otherwise decodes the file with the
# ANSI code page (936 / GBK on zh-CN). The UTF-8 bytes of U+3002 end in 0x82,
# which GBK treats as a lead byte and pairs with the closing quote, so the
# parser reports UnexpectedToken. The executable text below is ASCII. Chinese
# is built from code points, so losing the BOM still cannot swallow a quote.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Msg([int[]]$codes) {
  return -join ($codes | ForEach-Object { [char]$_ })
}

$repo = "https://github.com/minxiangnan/bitwarden-clients/releases/latest/download"
$asset = "zh-authenticator-helper-windows-amd64.exe"
$helper = $env:ZH_HELPER_EXE
if ($helper -and (Test-Path -LiteralPath $helper)) {
  $tmp = (Resolve-Path -LiteralPath $helper).Path
} else {
  if (-not $env:TEMP) { throw "TEMP is not set" }
  $tmp = Join-Path $env:TEMP $asset
  $sums = Join-Path $env:TEMP "zh-authenticator-SHA256SUMS"
  Invoke-WebRequest -UseBasicParsing -Uri "$repo/$asset" -OutFile $tmp
  Invoke-WebRequest -UseBasicParsing -Uri "$repo/SHA256SUMS" -OutFile $sums
  $want = ""
  foreach ($line in [System.IO.File]::ReadAllLines($sums)) {
    $parts = $line.Trim() -split "\s+"
    if ($parts.Length -eq 2 -and ($parts[1] -eq $asset -or $parts[1] -eq "*$asset")) {
      $want = $parts[0].ToLower()
    }
  }
  if (-not $want) {
    throw (Msg @(0x6821,0x9A8C,0x6587,0x4EF6,0x91CC,0x6CA1,0x6709,0x8FD9,0x4E2A,0x5C0F,0x52A9,0x624B,0x3002))
  }
  $got = (Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash.ToLower()
  if ($got -ne $want) {
    throw (Msg @(0x5C0F,0x52A9,0x624B,0x6821,0x9A8C,0x6CA1,0x6709,0x901A,0x8FC7,0x3002))
  }
}
$cmd = @("install") + @($args)
& $tmp @cmd
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
