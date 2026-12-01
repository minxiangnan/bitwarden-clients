# 卸载本地小助手。扩展文件夹会留下。
$ErrorActionPreference = "Stop"
$bin = Join-Path $env:LOCALAPPDATA "bitwarden-authenticator-helper\zh-authenticator-helper.exe"
if (-not (Test-Path $bin)) {
  throw "没有找到已安装的小助手。"
}
& $bin uninstall
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
