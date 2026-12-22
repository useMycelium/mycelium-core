#!/usr/bin/env bash
set -euo pipefail
# Pin the same compiler and libraries for CI and for downstream checks.
test "$(uname -s)-$(uname -m)" = Linux-x86_64 || { echo 'Use an x64 Linux runner.' >&2; exit 2; }
dir=$(mktemp -d "${RUNNER_TEMP:?}/mycelium.XXXXXXXX")
cd "$dir"
curl --fail --silent --show-error --location --retry 3 --max-time 240 \
  https://github.com/leanprover/lean4/releases/download/v4.14.0/lean-4.14.0-linux.tar.zst -o lean.tar.zst
echo '320f18e7d58271d95fced740522b5a5ed41b85b2af5bf0e8ab9a8dbc380e450a  lean.tar.zst' | sha256sum --check
tar --zstd -xf lean.tar.zst
rm lean.tar.zst
"$dir/lean-4.14.0-linux/bin/lean" --version
echo "$dir/lean-4.14.0-linux/bin" >> "${GITHUB_PATH:?}"
