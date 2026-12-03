#!/bin/sh
# 安装本地小助手。装一次即可。
# POSIX sh 按字节分词，不会像 Windows PowerShell 5.1 那样先用系统 ANSI
# 代码页把整个文件解码再解析，因此 UTF-8 中文不会把引号吃掉。
# macOS / Linux：bash install-helper.sh
# 找不到扩展文件夹时：bash install-helper.sh --path /解压后的扩展文件夹
# 卸载：bash uninstall-helper.sh
set -eu

repo="https://github.com/minxiangnan/bitwarden-clients/releases/latest/download"
os_name=$(uname -s)
arch_name=$(uname -m)
case "$os_name-$arch_name" in
  Linux-x86_64) asset="zh-authenticator-helper-linux-amd64" ;;
  Linux-aarch64 | Linux-arm64) asset="zh-authenticator-helper-linux-arm64" ;;
  Darwin-arm64) asset="zh-authenticator-helper-darwin-arm64" ;;
  Darwin-x86_64) asset="zh-authenticator-helper-darwin-amd64" ;;
  *)
    echo "这个安装脚本不支持 $os_name $arch_name" >&2
    exit 1
    ;;
esac

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ -x "$here/$asset" ]; then
  exec "$here/$asset" install "$@"
fi
if [ -x "$here/zh-authenticator-helper" ]; then
  exec "$here/zh-authenticator-helper" install "$@"
fi

tmp=$(mktemp)
sums=$(mktemp)
trap 'rm -f "$tmp" "$sums"' EXIT
curl -fsSL "$repo/$asset" -o "$tmp"
curl -fsSL "$repo/SHA256SUMS" -o "$sums"
want=$(awk -v name="$asset" '$2 == name || $2 == "*" name { print $1; exit }' "$sums")
if [ -z "$want" ]; then
  echo "校验文件里没有这个小助手。" >&2
  exit 1
fi
if command -v sha256sum >/dev/null 2>&1; then
  got=$(sha256sum "$tmp" | awk '{ print $1 }')
else
  got=$(shasum -a 256 "$tmp" | awk '{ print $1 }')
fi
if [ "$got" != "$want" ]; then
  echo "小助手校验没有通过。" >&2
  exit 1
fi
chmod 755 "$tmp"
exec "$tmp" install "$@"
