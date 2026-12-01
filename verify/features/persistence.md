# Persistence

yardd keeps every session in SQLite. After a restart the sessions and their
history come back. Engines and terminals run in yardd's keeper (`yardd
keeper`), which outlives yardd: a turn running during a restart (an update,
`yv iso restart`; or a crash, `--crash`) goes on, with the text streamed so far
still in the thread. Only when the keeper went too (`--full`, a reboot) does a
mid-turn session get "yardd restarted during this turn." and a failed turn
end; then the next message resumes the engine's thread (Codex `thread/resume`).

## Setup

```sh
yv iso up
yv iso seed
```

## Cleanup

```sh
yv iso down
```

## Recipes

### survives-restart
Sessions and their replies are still there after a restart.

```sh
yv iso restart
yv state --expect '{"sessions":[{"id":"{{sid_echo}}","status":"idle"},{"id":"{{sid_edit}}"},{"id":"{{sid_claude}}"}]}'
yv drive 'session:{{sid_echo}}' --steps '[{"expect":"css:.thread","text":"Echo: TEST-say hello"}]'
```

### mid-turn-restart-goes-on
Viewports: desktop, mobile
A turn running during a restart (an update) goes on: after the page
reconnects it still shows the turn working, with what it had streamed, no
error line and no failed mark, and Stop still reaches the engine.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"text":"[slow] TEST-across a restart"}' --wait '{"op":"event","event":{"type":"assistant_delta"}}' --save live_sid=sessionId
yv iso restart
yv state --expect '{"sessions":[{"id":"{{live_sid}}","status":"running"}]}'
yv drive 'session:{{live_sid}}' --steps '[{"expect":"css:.thread","text":"Working"},{"expect":"role:button:Stop"},{"eval":"document.querySelector(\".thread\").innerText.includes(\"yardd restarted during this turn\")","equals":false},{"shot":"still-working"}]'
yv api '{"op":"session.interrupt","sessionId":"{{live_sid}}"}' --wait '{"op":"event","sessionId":"{{live_sid}}","event":{"type":"turn_completed","status":"interrupted"}}'
```

### mid-turn-crash-goes-on
A crash of yardd (SIGKILL) mid-turn does not end the turn either.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"text":"[slow] TEST-across a crash"}' --wait '{"op":"event","event":{"type":"assistant_delta"}}' --save crash_sid=sessionId
yv iso restart --crash
yv state --expect '{"sessions":[{"id":"{{crash_sid}}","status":"running"}]}'
yv api '{"op":"session.interrupt","sessionId":"{{crash_sid}}"}' --wait '{"op":"event","sessionId":"{{crash_sid}}","event":{"type":"turn_completed","status":"interrupted"}}'
```

### mid-turn-full-restart
When the keeper stops too (a reboot), a turn running then ends with an error line.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"text":"[slow] TEST-cut by restart"}' --wait '{"op":"created"}' --save cut_sid=sessionId
yv iso restart --full
yv drive 'session:{{cut_sid}}' --viewport desktop --steps '[{"expect":"css:.thread","text":"yardd restarted during this turn."}]'
yv state --expect '{"sessions":[{"id":"{{cut_sid}}","status":"idle"}]}'
```

### resume-after-restart
A follow-up after a restart that stopped the engines too resumes the Codex
thread instead of starting a new one.

```sh
yv iso restart --full
yv api '{"op":"session.send","sessionId":"{{sid_echo}}","text":"TEST-after restart"}' --wait '{"op":"event","sessionId":"{{sid_echo}}","event":{"type":"turn_completed"}}'
grep -q "req thread/resume" "$(v fake)/codex.log"
```

### reload-keeps-open-session
A reload keeps the open session (phone browsers reload discarded tabs), and
Back returns to the session opened before.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"expect":"css:.thread","text":"Echo: TEST-say hello"},{"reload":true},{"expect":"css:.thread","text":"Echo: TEST-say hello"},{"goto":"session:{{sid_edit}}"},{"expect":"css:.session-row.active","text":"TEST-fix the greeting"},{"eval":"(history.back(), true)","equals":true},{"expect":"css:.thread","text":"Echo: TEST-say hello"},{"reload":true},{"expect":"css:.thread","text":"Echo: TEST-say hello"}]'
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[{"expect":"css:.thread","text":"Echo: TEST-say hello"},{"reload":true},{"expect":"css:.thread","text":"Echo: TEST-say hello"},{"goto":"session:{{sid_edit}}"},{"click":"role:button:Open sessions"},{"expect":"css:.session-row.active","text":"TEST-fix the greeting"},{"press":"Escape"},{"eval":"(history.back(), true)","equals":true},{"expect":"css:.thread","text":"Echo: TEST-say hello"},{"reload":true},{"expect":"css:.thread","text":"Echo: TEST-say hello"}]'
```

### claude-resume-after-restart (manual: needs a real Claude turn)
The scripted sidecar ignores `resume`; a real Claude resume spends the Claude
subscription.

## Gotchas
- After a full restart the mid-turn session's status is `idle`, not `error`; the thread carries the error line.
- `yv iso restart` leaves the keeper running (that is the point); `yv iso down` stops it.
