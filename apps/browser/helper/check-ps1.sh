#!/bin/sh
# Fail when a helper PowerShell script is not UTF-8 with a BOM.
# Run this before uploading install-helper.ps1 or uninstall-helper.ps1.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
fail=0
found=0
for file in "$here"/*.ps1; do
  found=$((found + 1))
  sig=$(od -An -t x1 -N 3 "$file" | tr -d ' \n')
  if [ "$sig" != "efbbbf" ]; then
    echo "missing UTF-8 BOM: $file" >&2
    fail=1
    continue
  fi
  # Bytes after the BOM must be ASCII. A non-ASCII byte is a GBK lead byte
  # on zh-CN Windows PowerShell 5.1 and can swallow the following quote.
  if od -An -t u1 -j 3 "$file" | tr -s ' \n' ' ' | tr ' ' '\n' | awk 'NF && $1 >= 128 { found=1 } END { exit found ? 0 : 1 }'; then
    echo "non-ASCII byte after BOM: $file" >&2
    fail=1
  fi
done
if [ "$found" -lt 2 ]; then
  echo "expected install-helper.ps1 and uninstall-helper.ps1" >&2
  exit 1
fi
if [ "$fail" -ne 0 ]; then
  exit 1
fi
echo "helper PowerShell scripts are UTF-8 with BOM"
