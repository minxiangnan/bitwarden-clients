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
function Escape-JsonText([string]$value) {
  $builder = New-Object System.Text.StringBuilder
  foreach ($ch in $value.ToCharArray()) {
    $code = [int]$ch
    if ($code -eq 92) { [void]$builder.Append('\\'); continue }
    if ($code -eq 34) { [void]$builder.Append('\"'); continue }
    if ($code -lt 32) {
      [void]$builder.Append('\u')
      [void]$builder.Append(('{0:x4}' -f $code))
      continue
    }
    [void]$builder.Append($ch)
  }
  return $builder.ToString()
}

function Invoke-HelperHandshake([string]$exe) {
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $payloadBytes = $utf8.GetBytes('{"command":"status"}')
  $frame = New-Object System.IO.MemoryStream
  $writer = New-Object System.IO.BinaryWriter $frame
  $writer.Write([uint32]$payloadBytes.Length)
  $writer.Write($payloadBytes)
  $writer.Flush()
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = "chrome-extension://pchdkkpmcahbbojjppmjjcfnnpdlajak/ --parent-window=0"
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
  if ($status -notmatch '"ready":true') { throw ("handshake was not ready: " + $status + " " + $errText) }
  return $status
}

function Repair-NativeHost([string]$sourceExe) {
  $hostName = "com.minxiangnan.zhauthenticator"
  $origin = "chrome-extension://pchdkkpmcahbbojjppmjjcfnnpdlajak/"
  $gecko = "{c3a91f20-7e4b-4d88-9a16-5e8b2d0c6f41}"
  $dir = Join-Path $env:LOCALAPPDATA "bitwarden-authenticator-helper"
  $exe = Join-Path $dir "zh-authenticator-helper.exe"
  if (-not (Test-Path -LiteralPath $exe)) { throw "helper exe missing: $exe" }
  Unblock-File -LiteralPath $exe
  $srcHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $sourceExe).Hash
  $dstHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash
  if ($srcHash -ne $dstHash) { throw "helper copy hash mismatch" }
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $escaped = Escape-JsonText $exe
  $chromeJson = "{`r`n  `"name`": `"$hostName`",`r`n  `"description`": `"Bitwarden authenticator helper`",`r`n  `"path`": `"$escaped`",`r`n  `"type`": `"stdio`",`r`n  `"allowed_origins`": [`"$origin`"]`r`n}`r`n"
  $firefoxJson = "{`r`n  `"name`": `"$hostName`",`r`n  `"description`": `"Bitwarden authenticator helper`",`r`n  `"path`": `"$escaped`",`r`n  `"type`": `"stdio`",`r`n  `"allowed_extensions`": [`"$gecko`"]`r`n}`r`n"
  $chromePath = Join-Path $dir "$hostName-chrome.json"
  $firefoxPath = Join-Path $dir "$hostName-firefox.json"
  [System.IO.File]::WriteAllText($chromePath, $chromeJson, $utf8)
  [System.IO.File]::WriteAllText($firefoxPath, $firefoxJson, $utf8)
  foreach ($path in @($chromePath, $firefoxPath)) {
    $bytes = [System.IO.File]::ReadAllBytes($path)
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
      throw "manifest has UTF-8 BOM: $path"
    }
    if ($bytes.Length -ge 2 -and (($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) -or ($bytes[0] -eq 0xFE -and $bytes[1] -eq 0xFF))) {
      throw "manifest is UTF-16: $path"
    }
  }
  $parsed = $chromeJson | ConvertFrom-Json
  if ($parsed.path -ne $exe) { throw "manifest path mismatch" }
  $origins = @($parsed.allowed_origins)
  if ($origins -notcontains $origin) { throw "allowed_origins mismatch" }
  if (-not (Test-Path -LiteralPath $parsed.path)) { throw "manifest exe missing" }
  $pairs = @(
    @("Software\Google\Chrome\NativeMessagingHosts\$hostName", $chromePath),
    @("Software\Microsoft\Edge\NativeMessagingHosts\$hostName", $chromePath),
    @("Software\Chromium\NativeMessagingHosts\$hostName", $chromePath),
    @("Software\Mozilla\NativeMessagingHosts\$hostName", $firefoxPath)
  )
  foreach ($pair in $pairs) {
    $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($pair[0])
    if ($null -eq $key) { throw "registry key was not created" }
    $key.SetValue("", $pair[1], [Microsoft.Win32.RegistryValueKind]::String)
    $got = [string]$key.GetValue("")
    if ($got -ne $pair[1]) { throw "registry default is $got" }
  }
  $status = Invoke-HelperHandshake $exe
  Write-Output ("handshake " + $status)
}

$cmd = @("install") + @($args)
& $tmp @cmd
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($env:OS -eq "Windows_NT") {
  Repair-NativeHost $tmp
}
