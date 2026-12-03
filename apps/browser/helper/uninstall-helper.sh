#!/bin/sh
# 卸载本地小助手。扩展文件夹会留下。
# POSIX sh 按字节分词，UTF-8 中文不会把引号吃掉。Windows 的问题在 .ps1。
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
