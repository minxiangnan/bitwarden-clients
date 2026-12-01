#!/bin/sh
# 卸载本地小助手。扩展文件夹会留下。
set -eu
home=${HOME:-}
bin="$home/.local/share/bitwarden-authenticator-helper/zh-authenticator-helper"
if [ "$(uname -s)" = "Darwin" ]; then
  bin="$home/Library/Application Support/bitwarden-authenticator-helper/zh-authenticator-helper"
fi
if [ ! -x "$bin" ]; then
  echo "没有找到已安装的小助手。" >&2
  exit 1
fi
exec "$bin" uninstall
