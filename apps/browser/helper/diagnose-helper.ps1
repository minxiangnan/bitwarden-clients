# Read the Chrome native-host registration and speak one status frame.
# powershell -NoProfile -ExecutionPolicy Bypass -File .\diagnose-helper.ps1
# From a machine that does not have this file yet:
# powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=Join-Path $env:TEMP 'diagnose-helper.ps1'; Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/minxiangnan/bitwarden-clients/releases/latest/download/diagnose-helper.ps1' -OutFile $d; powershell -NoProfile -ExecutionPolicy Bypass -File $d"
$ErrorActionPreference = "Stop"

$hostName = "com.minxiangnan.zhauthenticator"
$origin = "chrome-extension://pchdkkpmcahbbojjppmjjcfnnpdlajak/"
$sub = "Software\Google\Chrome\NativeMessagingHosts\$hostName"
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($sub)
if ($null -eq $key) { throw "registry key missing: HKCU\$sub" }
$manifestPath = [string]$key.GetValue("")
Write-Output ("registry " + $manifestPath)
if (-not $manifestPath -or -not (Test-Path -LiteralPath $manifestPath)) { throw "manifest path missing" }
$bytes = [System.IO.File]::ReadAllBytes($manifestPath)
$head = ("{0:X2} {1:X2} {2:X2}" -f $bytes[0], $bytes[1], $bytes[2])
Write-Output ("bytes " + $head)
if ($bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) { throw "manifest has UTF-8 BOM" }
if (($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) -or ($bytes[0] -eq 0xFE -and $bytes[1] -eq 0xFF)) { throw "manifest is UTF-16" }
$utf8 = New-Object System.Text.UTF8Encoding $false
$text = $utf8.GetString($bytes)
Write-Output $text
$parsed = $text | ConvertFrom-Json
if ($parsed.name -ne $hostName) { throw "manifest name mismatch" }
if ($parsed.type -ne "stdio") { throw "manifest type mismatch" }
$origins = @($parsed.allowed_origins)
if ($origins -notcontains $origin) { throw "allowed_origins mismatch" }
if (-not (Test-Path -LiteralPath $parsed.path)) { throw "exe missing: $($parsed.path)" }
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $parsed.path).Hash.ToLower()
Write-Output ("sha256 " + $hash)
$payloadBytes = $utf8.GetBytes('{"command":"status"}')
$frame = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter $frame
$writer.Write([uint32]$payloadBytes.Length)
$writer.Write($payloadBytes)
$writer.Flush()
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $parsed.path
$psi.Arguments = $origin
$psi.UseShellExecute = $false
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$proc = [System.Diagnostics.Process]::Start($psi)
$proc.StandardInput.BaseStream.Write($frame.ToArray(), 0, [int]$frame.Length)
$proc.StandardInput.Close()
if (-not $proc.WaitForExit(20000)) {
  try { $proc.Kill() } catch { }
  throw "handshake timed out"
}
$errText = $proc.StandardError.ReadToEnd()
$outBytes = New-Object System.Collections.Generic.List[byte]
$buffer = New-Object byte[] 4096
$stdout = $proc.StandardOutput.BaseStream
while (($n = $stdout.Read($buffer, 0, $buffer.Length)) -gt 0) {
  for ($i = 0; $i -lt $n; $i++) { [void]$outBytes.Add($buffer[$i]) }
}
if ($outBytes.Count -lt 4) { throw ("handshake returned no frame " + $errText) }
$raw = $outBytes.ToArray()
$len = [BitConverter]::ToUInt32($raw, 0)
if ($len -lt 1 -or (4 + $len) -gt $raw.Length) { throw ("handshake frame is short " + $errText) }
$status = $utf8.GetString($raw, 4, [int]$len)
Write-Output ("status " + $status)
if ($errText) { Write-Output ("stderr " + $errText) }
if ($status -notmatch '"ready":true') { throw "handshake was not ready" }
Write-Output "native host ok"
