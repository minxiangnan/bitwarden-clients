# Windows PowerShell 5.1 check for the shipped helper scripts.
# Run: powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ps1-windows.ps1 <helper.exe>
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Assert-BomAndAscii([string]$path) {
  $bytes = [System.IO.File]::ReadAllBytes($path)
  if ($bytes.Length -lt 3 -or $bytes[0] -ne 0xEF -or $bytes[1] -ne 0xBB -or $bytes[2] -ne 0xBF) {
    throw "missing UTF-8 BOM: $path"
  }
  for ($i = 3; $i -lt $bytes.Length; $i++) {
    if ($bytes[$i] -ge 0x80) {
      throw "non-ASCII byte in ${path} at $i"
    }
  }
}

function Assert-ParsesFile([string]$path) {
  $tokens = $null
  $errs = $null
  [void][System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errs)
  if ($errs -and $errs.Count -gt 0) {
    throw "parse failed: $path $($errs[0])"
  }
}

function Assert-CodePage936([string]$path) {
  $bytes = [System.IO.File]::ReadAllBytes($path)
  $body = New-Object byte[] ($bytes.Length - 3)
  [System.Array]::Copy($bytes, 3, $body, 0, $body.Length)
  $text = [System.Text.Encoding]::GetEncoding(936).GetString($body)
  $tokens = $null
  $errs = $null
  [void][System.Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errs)
  if ($errs -and $errs.Count -gt 0) {
    throw "code page 936 parse failed: $path $($errs[0])"
  }
}

function Assert-LegacyQuoteBreaks() {
  $text = -join (@(0x5C0F,0x52A9,0x624B,0x6821,0x9A8C,0x6CA1,0x6709,0x901A,0x8FC7,0x3002) | ForEach-Object { [char]$_ })
  $line = 'throw "' + $text + '"'
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $bytes = $utf8.GetBytes($line)
  $decoded = [System.Text.Encoding]::GetEncoding(936).GetString($bytes)
  if ($decoded -eq $line) { throw "code page 936 left the Chinese sentence unchanged" }
  $tokens = $null
  $errs = $null
  [void][System.Management.Automation.Language.Parser]::ParseInput($decoded, [ref]$tokens, [ref]$errs)
  if ($errs -and $errs.Count -gt 0) {
    Write-Output ("legacy parser error: " + $errs[0].ToString())
    return
  }
  Write-Output "legacy sentence was mojibake but this decoder kept the quotes"
}

Write-Output ("PSVersion " + $PSVersionTable.PSVersion.ToString())
Write-Output ("Default code page " + [System.Text.Encoding]::Default.CodePage.ToString() + " " + [System.Text.Encoding]::Default.WebName)
Assert-LegacyQuoteBreaks

$scripts = @(
  (Join-Path $root "install-helper.ps1"),
  (Join-Path $root "uninstall-helper.ps1")
)
foreach ($script in $scripts) {
  Assert-BomAndAscii $script
  Assert-ParsesFile $script
  Assert-CodePage936 $script
  Write-Output ("parsed " + $script)
}

if ($args.Count -lt 1 -or -not (Test-Path -LiteralPath $args[0])) {
  throw "pass the built helper exe"
}
$exe = (Resolve-Path -LiteralPath $args[0]).Path
$ext = Join-Path $env:TEMP ("zh-ps1-" + [guid]::NewGuid().ToString("n"))
New-Item -ItemType Directory -Path $ext | Out-Null
$profileDir = Join-Path $ext "profile"
New-Item -ItemType Directory -Path $profileDir | Out-Null
$name = "Bitwarden " + (-join (@(0x9A8C,0x8BC1,0x5668,0x7248) | ForEach-Object { [char]$_ }))
$identity = [System.IO.File]::ReadAllText((Join-Path $root "identity.go"), (New-Object System.Text.UTF8Encoding $false))
$match = [regex]::Match($identity, 'expectedKey = "([^"]+)"')
if (-not $match.Success) { throw "expectedKey missing" }
$manifest = @{ name = $name; version = "0.0.1"; key = $match.Groups[1].Value } | ConvertTo-Json -Compress
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText((Join-Path $ext "manifest.json"), $manifest, $utf8)

$env:ZH_HELPER_EXE = $exe
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "install-helper.ps1") --path $ext --user-data-dir $profileDir
if ($LASTEXITCODE -ne 0) { throw "install-helper.ps1 exited $LASTEXITCODE" }

$hostName = "com.minxiangnan.zhauthenticator"
$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$hostName"
$hostJson = (Get-Item -LiteralPath $regPath).GetValue("")
if (-not $hostJson -or -not (Test-Path -LiteralPath $hostJson)) { throw "Chrome native host was not registered" }
$hostBytes = [System.IO.File]::ReadAllBytes($hostJson)
if ($hostBytes.Length -ge 3 -and $hostBytes[0] -eq 0xEF -and $hostBytes[1] -eq 0xBB -and $hostBytes[2] -eq 0xBF) {
  throw "host manifest has a UTF-8 BOM"
}
if ($hostBytes.Length -ge 2 -and $hostBytes[0] -eq 0xFF -and $hostBytes[1] -eq 0xFE) {
  throw "host manifest is UTF-16"
}
$hostBody = [System.IO.File]::ReadAllText($hostJson, (New-Object System.Text.UTF8Encoding $false))
if ($hostBody -notmatch "pchdkkpmcahbbojjppmjjcfnnpdlajak") { throw "host manifest missing extension id" }
$edge = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$hostName"
if (-not (Test-Path -LiteralPath $edge)) { throw "Edge native host was not registered" }
$localHost = Join-Path $profileDir "NativeMessagingHosts\$hostName.json"
if (-not (Test-Path -LiteralPath $localHost)) { throw "user-data-dir native host was not registered" }
Write-Output "native host registered"

$installed = Join-Path $env:LOCALAPPDATA "bitwarden-authenticator-helper\zh-authenticator-helper.exe"
if (-not (Test-Path -LiteralPath $installed)) { throw "helper was not installed" }
$payload = '{"command":"status"}'
$payloadBytes = $utf8.GetBytes($payload)
$frame = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter $frame
$writer.Write([uint32]$payloadBytes.Length)
$writer.Write($payloadBytes)
$writer.Flush()
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $installed
$psi.Arguments = "chrome-extension://pchdkkpmcahbbojjppmjjcfnnpdlajak/ --parent-window=0"
$psi.UseShellExecute = $false
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$proc = [System.Diagnostics.Process]::Start($psi)
$proc.StandardInput.BaseStream.Write($frame.ToArray(), 0, [int]$frame.Length)
$proc.StandardInput.Close()
if (-not $proc.WaitForExit(20000)) { throw "status command timed out" }
$outBytes = New-Object System.Collections.Generic.List[byte]
$buffer = New-Object byte[] 4096
$stdout = $proc.StandardOutput.BaseStream
while (($n = $stdout.Read($buffer, 0, $buffer.Length)) -gt 0) {
  for ($i = 0; $i -lt $n; $i++) { [void]$outBytes.Add($buffer[$i]) }
}
if ($outBytes.Count -lt 4) { throw "status returned no frame" }
$len = [BitConverter]::ToUInt32($outBytes.ToArray(), 0)
$status = $utf8.GetString($outBytes.ToArray(), 4, [int]$len)
Write-Output ("status " + $status)
if ($status -notmatch '"ready":true') { throw "helper status is not ready" }

& $installed update --version 1.3.35 --browser chrome
if ($LASTEXITCODE -ne 0) { throw "one-click update exited $LASTEXITCODE" }
$updated = [System.IO.File]::ReadAllText((Join-Path $ext "manifest.json"))
if ($updated -notmatch "2026.12.3.1") { throw "updated manifest version was not 2026.12.3.1" }
if ($updated -notmatch "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA53lc") { throw "updated manifest lost the extension key" }
Write-Output "update applied 1.3.35"

& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "uninstall-helper.ps1")
if ($LASTEXITCODE -ne 0) { throw "uninstall-helper.ps1 exited $LASTEXITCODE" }
if (Test-Path -LiteralPath $regPath) { throw "Chrome native host remained after uninstall" }
if (Test-Path -LiteralPath $installed) { throw "helper exe remained after uninstall" }
Write-Output "uninstall removed the native host"
