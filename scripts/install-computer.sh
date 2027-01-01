#!/bin/bash
set -euo pipefail

dest="${YARD_COMPUTER_DIR:-$HOME/.local/share/crew/computer}"
playwright_version="${PLAYWRIGHT_MCP_VERSION:-0.0.88}"
node_release="${NODE_RELEASE:-latest-v24.x}"
packages=(
  tigervnc-standalone-server openbox tint2 pcmanfm xterm xdotool scrot
  fonts-liberation fonts-noto-color-emoji adwaita-icon-theme ca-certificates curl
)

fail() {
  echo "@@fail $*"
  exit 1
}

has() {
  command -v "$1" >/dev/null 2>&1
}

has_browser() {
  local name path
  for name in chromium chromium-browser google-chrome google-chrome-stable; do
    path="$(command -v "$name" || true)"
    [ -n "$path" ] || continue
    case "$path $(readlink -f "$path")" in
      /snap/* | *" /snap/"* | */snap) continue ;;
    esac
    [ "$name" = chromium-browser ] && [ -e /snap/bin/chromium ] && continue
    return 0
  done
  return 1
}

has_desktop() {
  local name
  for name in Xvnc xkbcomp openbox tint2 pcmanfm xterm xdotool scrot; do
    has "$name" || return 1
  done
}

fetch() {
  curl -fsSL --retry 2 --connect-timeout 20 --speed-limit 1000 --speed-time 60 "$1" -o "$2"
}

[ "$(uname -s)" = Linux ] || fail "the computer needs a Linux machine"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

if ! has_desktop || ! has_browser || ! has curl; then
  has apt-get || fail "this sets up Debian and Ubuntu only. On this system, install these yourself: TigerVNC (Xvnc), xkbcomp, openbox, tint2, pcmanfm, xterm, xdotool, scrot, curl and Chromium"
  if [ "$(id -u)" = 0 ]; then
    root=(env)
  elif ! has sudo; then
    fail "this needs root, and there is no sudo here"
  elif sudo -n true 2>/dev/null || [ -t 0 ]; then
    root=(sudo env)
  else
    echo "@@password bash $0"
    exit 1
  fi
  apt=("${root[@]}" DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 apt-get -o DPkg::Lock::Timeout=300 -y)

  browser=()
  if ! has_browser && [ "$(. /etc/os-release && echo "$ID")" = debian ]; then
    browser=(chromium)
  fi
  echo "Installing the desktop"
  "${apt[@]}" update || echo "Some package lists could not be refreshed; going on with the ones here"
  "${apt[@]}" install --no-install-recommends "${packages[@]}" "${browser[@]}" || fail "apt-get could not install the desktop"

  if ! has_browser; then
    arch="$(dpkg --print-architecture)"
    case "$arch" in
      amd64 | arm64) ;;
      *) fail "there is no Chrome for $arch" ;;
    esac
    echo "Installing Google Chrome"
    chmod 755 "$tmp"
    fetch "https://dl.google.com/linux/direct/google-chrome-stable_current_$arch.deb" "$tmp/chrome.deb" || fail "could not download Google Chrome"
    "${apt[@]}" install --no-install-recommends "$tmp/chrome.deb" || fail "apt-get could not install Google Chrome"
  fi
fi

if ! has playwright-mcp && [ ! -x "$dest/bin/playwright-mcp" ]; then
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "there is no Node.js for $(uname -m)" ;;
  esac
  echo "Installing the browser tools"
  mkdir -p "$dest/bin"
  base="https://nodejs.org/dist/$node_release"
  fetch "$base/SHASUMS256.txt" "$tmp/sums" || fail "could not download Node.js"
  sum="$(grep -E "  node-v[0-9.]+-linux-$arch\.tar\.gz$" "$tmp/sums")" || fail "could not find Node.js for $arch"
  archive="${sum##* }"
  fetch "$base/$archive" "$tmp/$archive" || fail "could not download Node.js"
  (cd "$tmp" && echo "$sum" | sha256sum -c --quiet) || fail "the Node.js download is damaged"
  rm -rf "$dest/node" "$dest/mcp"
  mkdir -p "$dest/node" "$dest/mcp"
  tar -xzf "$tmp/$archive" -C "$dest/node" --strip-components=1
  PATH="$dest/node/bin:$PATH" PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    npm install --prefix "$dest/mcp" --no-fund --no-audit --no-update-notifier --loglevel=error "@playwright/mcp@$playwright_version" \
    || fail "could not install the browser tools"
  printf '#!/bin/sh\nexec "%s" "%s" "$@"\n' "$dest/node/bin/node" "$dest/mcp/node_modules/@playwright/mcp/cli.js" > "$dest/bin/playwright-mcp.new"
  chmod 755 "$dest/bin/playwright-mcp.new"
  mv "$dest/bin/playwright-mcp.new" "$dest/bin/playwright-mcp"
fi

has_desktop && has_browser || fail "something is still missing after the install"
echo "The computer is ready"
