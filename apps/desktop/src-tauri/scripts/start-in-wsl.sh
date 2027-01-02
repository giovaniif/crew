port="$1"
dest="$HOME/.local/share/switchyard"
health="http://127.0.0.1:$port/health"
answer="$(curl -fsS -m 3 "$health" 2>/dev/null || wget -qO- -T 3 "$health" 2>/dev/null || true)"
case "$answer" in "yardd "*) exit 0 ;; esac
[ -x "$dest/bin/yardd" ] || exit 3
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
if [ -n "${CREW_RTK:-}" ] && [ -f "$HOME/.config/systemd/user/yardd.service" ]; then
  mkdir -p "$HOME/.config/systemd/user/yardd.service.d"
  printf '[Service]\nEnvironment=CREW_RTK=%s\n' "$CREW_RTK" >"$HOME/.config/systemd/user/yardd.service.d/rtk.conf"
  systemctl --user daemon-reload 2>/dev/null || true
fi
systemctl --user start yardd.service 2>/dev/null && exit 0
login_path="$("${SHELL:-/bin/bash}" -lc 'printf %s "$PATH"' </dev/null 2>/dev/null || true)"
mkdir -p "$HOME/.yard"
cd "$HOME"
YARD_PORT="$port" YARD_ROOT="$dest" YARD_SIDECAR="$dest/bin/yard-claude" PATH="$HOME/.local/bin:${login_path:-$PATH}" \
  nohup "$dest/bin/yardd" >>"$HOME/.yard/yardd.log" 2>&1 </dev/null &
echo $! > "$dest/yardd.pid"
