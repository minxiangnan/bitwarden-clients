# 安装本地小助手。装一次即可。
# powershell -ExecutionPolicy Bypass -File install-helper.ps1
# 找不到扩展文件夹时加上 -Path C:\解压后的扩展文件夹
$ErrorActionPreference = "Stop"
$repo = "https://github.com/minxiangnan/bitwarden-clients/releases/latest/download"
$asset = "zh-authenticator-helper-windows-amd64.exe"
$tmp = Join-Path $env:TEMP $asset
$sums = Join-Path $env:TEMP "zh-authenticator-SHA256SUMS"
Invoke-WebRequest -Uri "$repo/$asset" -OutFile $tmp
Invoke-WebRequest -Uri "$repo/SHA256SUMS" -OutFile $sums
$want = ""
foreach ($line in Get-Content $sums) {
  $parts = $line.Trim() -split "\s+"
  if ($parts.Length -eq 2 -and ($parts[1] -eq $asset -or $parts[1] -eq "*$asset")) {
    $want = $parts[0].ToLower()
  }
}
if (-not $want) {
  throw "校验文件里没有这个小助手。"
}
$got = (Get-FileHash -Algorithm SHA256 $tmp).Hash.ToLower()
if ($got -ne $want) {
  throw "小助手校验没有通过。"
}
$pathArg = @()
if ($args.Count -ge 2 -and $args[0] -eq "--path") {
  $pathArg = @("install", "--path", $args[1])
} else {
  $pathArg = @("install") + $args
}
& $tmp @pathArg
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
