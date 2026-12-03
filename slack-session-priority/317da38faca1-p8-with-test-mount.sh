#!/usr/bin/env bash
set -euo pipefail
fixture=$(mktemp -d /tmp/yard-cargo-mount-XXXXXX)
trap 'rmdir "$fixture/mnt" 2>/dev/null || true' EXIT
mkdir "$fixture/mnt" "$fixture/yard"
sudo -n unshare --mount --propagation private bash -ec '
  umount --no-canonicalize --lazy /mnt/data
  exec runuser -u "$2" -- env PATH="$3" YARD_DATA_DIR="$1/yard" CARGO_BUILD_JOBS=2 cargo test -p yardd
' test-suite "$fixture" "$USER" "$PATH"
