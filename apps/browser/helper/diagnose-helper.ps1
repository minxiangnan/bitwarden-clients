# Read the Chrome native-host registration and speak one status frame.
# Paste the whole file into Windows PowerShell 5.1, or:
# powershell -NoProfile -ExecutionPolicy Bypass -File .\diagnose-helper.ps1
# ASCII after the UTF-8 BOM. A GBK lead byte can swallow the next quote.
$ErrorActionPreference = "Continue"
$hostName = "com.minxiangnan.zhauthenticator"
$origin = "chrome-extension://pchdkkpmcahbbojjppmjjcfnnpdlajak/"
$sub = "Software\Google\Chrome\NativeMessagingHosts\$hostName"
$utf8 = New-Object System.Text.UTF8Encoding $false
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($sub)
if ($null -eq $key) {
  Write-Output "registry missing HKCU\$sub"
} else {
  $manifestPath = [string]$key.GetValue("")
  Write-Output ("registry " + $manifestPath)
  if (-not $manifestPath -or -not (Test-Path -LiteralPath $manifestPath)) {
    Write-Output "manifest missing"
  } else {
    $bytes = [System.IO.File]::ReadAllBytes($manifestPath)
    $take = [Math]::Min(16, $bytes.Length)
    $head = @()
    for ($i = 0; $i -lt $take; $i++) { $head += ("{0:X2}" -f $bytes[$i]) }
    Write-Output ("bytes " + ($head -join " "))
    $text = $utf8.GetString($bytes)
    Write-Output "manifest"
    Write-Output $text
    $exe = ""
    try { $exe = [string]($text | ConvertFrom-Json).path } catch { Write-Output ("manifest json error " + $_.Exception.Message) }
    if (-not $exe -or -not (Test-Path -LiteralPath $exe)) {
      Write-Output ("exe missing " + $exe)
    } else {
      $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash.ToLower()
      Write-Output ("exe " + $exe)
      Write-Output ("sha256 " + $hash)
      $payloadBytes = $utf8.GetBytes('{"command":"status"}')
      $frame = New-Object System.IO.MemoryStream
      $writer = New-Object System.IO.BinaryWriter $frame
      $writer.Write([uint32]$payloadBytes.Length)
      $writer.Write($payloadBytes)
      $writer.Flush()
      $psi = New-Object System.Diagnostics.ProcessStartInfo
      $psi.FileName = $exe
      $psi.Arguments = ($origin + " --parent-window=0")
      $psi.UseShellExecute = $false
      $psi.RedirectStandardInput = $true
      $psi.RedirectStandardOutput = $true
      $psi.RedirectStandardError = $true
      try {
        $proc = [System.Diagnostics.Process]::Start($psi)
        $proc.StandardInput.BaseStream.Write($frame.ToArray(), 0, [int]$frame.Length)
        $proc.StandardInput.Close()
        if (-not $proc.WaitForExit(20000)) {
          try { $proc.Kill() } catch { }
          Write-Output "handshake timeout"
        } else {
          $errText = $proc.StandardError.ReadToEnd()
          $outBytes = New-Object System.Collections.Generic.List[byte]
          $buffer = New-Object byte[] 4096
          $stdout = $proc.StandardOutput.BaseStream
          while (($n = $stdout.Read($buffer, 0, $buffer.Length)) -gt 0) {
            for ($i = 0; $i -lt $n; $i++) { [void]$outBytes.Add($buffer[$i]) }
          }
          Write-Output ("handshake exit " + $proc.ExitCode)
          if ($outBytes.Count -lt 4) {
            Write-Output ("handshake no-frame " + $errText)
          } else {
            $raw = $outBytes.ToArray()
            $len = [BitConverter]::ToUInt32($raw, 0)
            if ($len -lt 1 -or (4 + $len) -gt $raw.Length) {
              Write-Output ("handshake short " + $errText)
            } else {
              $status = $utf8.GetString($raw, 4, [int]$len)
              Write-Output ("handshake " + $status)
            }
          }
          if ($errText) { Write-Output ("stderr " + $errText) }
        }
      } catch {
        Write-Output ("handshake error " + $_.Exception.Message)
      }
    }
  }
}
$log = Join-Path $env:LOCALAPPDATA "zh-authenticator\helper.log"
if (-not (Test-Path -LiteralPath $log)) {
  Write-Output "log missing"
} else {
  Write-Output "log"
  Get-Content -LiteralPath $log -Tail 50
}
