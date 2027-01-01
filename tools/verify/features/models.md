# Models, efforts and permission modes

The composer has one dropdown for engine, account, model, effort and speed: a
tab per engine, that engine's accounts when there is more than one, its
models, then the current model's efforts and speeds.
Same-engine switches apply from the next turn, and so does a Codex speed. Picking another
engine's model or another account switches the session in place: the next
message carries a brief of the work so far to the new engine. The permission picker (Ask first, Accept
edits, Plan only, Full access) changes the session at once.

## Setup

```sh
yv iso up --env YARD_TEST_CODEX_LONG_CATALOG=1
yv iso seed
```

## Cleanup

```sh
yv iso down
```

## Recipes

### opencode-v2-models-in-new-session

Viewports: both
When the OpenCode CLI rejects `--verbose`, New session offers the Go model
with its name and efforts from the local API catalog.

```sh
yv iso up --name map-opencode-v2 --env YARD_TEST_OPENCODE_V2=1
trap 'yv iso down --name map-opencode-v2 >/dev/null' EXIT
STEPS='[
  {"click":"css:.model-trigger"},
  {"click":"role:tab:OpenCode"},
  {"expect":"role:group:OpenCode Go"},
  {"shot":"opencode-models"},
  {"click":{"role":"menuitemradio","name":"Fake Go","exact":true}},
  {"press":"Escape"},
  {"eval":"(async () => { await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); const setup = document.querySelector(\".composer-setup[aria-expanded=false]\"); if (setup) setup.click(); return true; })()","equals":true},
  {"expect":"role:button:Model Fake Go (OpenCode Go)"},
  {"click":"css:.model-trigger"},
  {"click":{"role":"button","name":"Default","exact":true,"within":"role:group:Effort"}},
  {"expect":"css:.model-trigger","text":"Default"},
  {"click":{"role":"button","name":"High","exact":true,"within":"role:group:Effort"}},
  {"expect":"css:.model-trigger","text":"High"},
  {"press":"Escape"},
  {"shot":"opencode-go-selected"},
  {"press":"Escape"},
  {"fill":"label:Message","value":"TEST-OpenCode Go"},
  {"click":"role:button:Send"},
  {"expect":"css:.thread","text":"Echo: TEST-OpenCode Go"}
]'
yv drive new --iso map-opencode-v2 --viewport desktop --steps "$STEPS"
yv drive new --iso map-opencode-v2 --viewport mobile --steps "$(jq -nc --argjson steps "$STEPS" '[{"click":"role:button:Session setup"}] + $steps')"
yv state --iso map-opencode-v2 --full --expect '{"sessions":[{"engine":"opencode","model":"opencode-go/fake-go","status":"idle"}]}' | jq -e '[.snapshot.sessions[] | select(.engine == "opencode" and .model == "opencode-go/fake-go" and .effort == "high")] | length == 2'
```

### a-long-opencode-name-keeps-the-model-picker-open

Viewports: both
A long OpenCode model name fits beside the separate permission control on
desktop. The full name is available to assistive technology and the picker
opens directly. On a phone the controls stay in session setup and the
full label can wrap in the mate editor.

```sh
yv api '{"op":"agent.save","agent":{"name":"TEST-OpenCode mate","engine":"opencode","model":"opencode-go/deepseek-v4.1-flash-1017-extended-context-preview","effort":"high","permission":"full"}}' --wait '{"op":"agent.saved"}'
OPEN='{"click":"role:button:Message TEST-OpenCode mate"}'
yv drive agents --viewport desktop --out .verify/opencode-picker-desktop --steps "[$OPEN,
  {\"eval\":\"document.querySelector('.composer').style.width = '560px'\"},
  {\"shot\":\"composer\"},
  {\"expect\":{\"role\":\"button\",\"name\":\"Model DeepSeek V4.1 Flash 1017 Extended Context Preview (OpenCode Go)\"}},
  {\"expect\":\"role:button:Full access\"},
  {\"expect\":\"css:.composer-setup\",\"count\":0},
  {\"click\":\"css:.model-trigger\"},
  {\"expect\":\"role:dialog:Model, account and effort\"},
  {\"shot\":\"model-picker\"}]"
yv drive agents --viewport mobile --out .verify/opencode-picker-mobile --steps "[$OPEN,
  {\"click\":\"role:button:Mate setup\"},
  {\"expect\":\"role:dialog:Mate setup\"},
  {\"expect\":\"role:button:Full access\"},
  {\"eval\":\"(() => { const b = document.querySelector('.setup-options .model-trigger'); const chevron = b.lastElementChild.getBoundingClientRect(); return chevron.right <= b.getBoundingClientRect().right && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()\",\"equals\":true},
  {\"shot\":\"mate-setup\"}]"
yv drive agents --viewport mobile --steps '[
  {"click":"role:button:Edit: TEST-OpenCode mate"},
  {"expect":"css:.page .model-trigger"},
  {"eval":"(() => { const b = document.querySelector(\".page .model-trigger\"); return b.getBoundingClientRect().right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()","equals":true},
  {"shot":"mate-editor"}]'
```

### model-list-scrolls-under-the-header

Viewports: both
A ten-model Codex catalog scrolls inside the dropdown. The engines above it and
the effort and speed under it stay in place while it scrolls, and reopening the
dropdown shows the selected model.

```sh
STEPS='[
  {"click":"role:button:Model Fake Fast"},
  {"expect":"role:group:Codex speed","inViewport":true},
  {"eval":"(() => { const list = document.querySelector(\".run-models\"); return list.scrollHeight - list.clientHeight >= 36; })()","equals":true},
  {"eval":"(() => { const list = document.querySelector(\".run-models\"); return list.offsetWidth - list.clientWidth >= 6; })()","equals":true},
  {"eval":"window.enginesTop = document.querySelector(\".run-engines\").getBoundingClientRect().top; true","equals":true},
  {"shot":"model-list-top"},
  {"press":"End"},
  {"eval":"(() => { const list = document.querySelector(\".run-models\"); return list.scrollTop > 0 && list.closest(\".run-panel\").scrollTop === 0 && document.querySelector(\".run-engines\").getBoundingClientRect().top === window.enginesTop; })()","equals":true},
  {"expect":"role:group:Effort","inViewport":true},
  {"expect":"role:group:Codex speed","inViewport":true},
  {"shot":"model-list-bottom"},
  {"click":{"role":"menuitemradio","name":"Fake Option 8","exact":true}},
  {"press":"Escape"},
  {"click":"role:button:Model Fake Option 8"},
  {"eval":"(() => { const list = document.querySelector(\".run-models\"); const row = list.querySelector(\"[aria-checked=true]\").getBoundingClientRect(); const clip = list.getBoundingClientRect(); return list.scrollTop > 0 && row.top >= clip.top - 1 && row.bottom <= clip.bottom + 1; })()","equals":true},
  {"press":"Home"},
  {"click":{"role":"menuitemradio","name":"Fake Fast","exact":true}}
]'
yv drive 'session:{{sid_echo}}' --viewport desktop --show-scrollbars --steps "$STEPS"
yv drive 'session:{{sid_echo}}' --viewport mobile --show-scrollbars --steps "$(jq -nc --argjson steps "$STEPS" '[{"click":"role:button:Session setup"}] + $steps')"
```

### opencode-catalog-is-compact-and-searchable

Viewports: both
OpenCode's large catalog has readable labels grouped by provider. A filter
pinned above the scrolling list searches every provider, and a model with
variants offers its own Default/Low/High/Max efforts.

```sh
STEPS='[
  {"click":"css:.model-trigger"},
  {"click":"role:tab:OpenCode"},
  {"expect":"label:Filter models","inViewport":true},
  {"expect":"role:group:OpenAI"},
  {"eval":"!document.querySelector(\".run-models\").textContent.includes(\"opencode/gpt-5.5\")","equals":true},
  {"eval":"window.filterTop = document.querySelector(\".picker-filter\").getBoundingClientRect().top; const list = document.querySelector(\".run-models\"); list.scrollTop = list.scrollHeight; true","equals":true},
  {"eval":"document.querySelector(\".picker-filter\").getBoundingClientRect().top === window.filterTop && document.querySelector(\".run-models\").scrollTop > 0","equals":true},
  {"shot":"opencode-filter-pinned"},
  {"fill":"label:Filter models","value":"no such model"},
  {"expect":"css:.run-models","text":"No models match"},
  {"fill":"label:Filter models","value":"terra"},
  {"expect":"css:.run-models [role=menuitemradio]","count":1},
  {"hover":"role:menuitemradio:GPT 5.6 Terra"},
  {"eval":"(() => { const row = document.querySelector(\".run-models [role=menuitemradio]\"); return Math.abs(row.getBoundingClientRect().width - row.parentElement.getBoundingClientRect().width) < 1; })()","equals":true},
  {"shot":"opencode-filtered"},
  {"click":"role:menuitemradio:GPT 5.6 Terra"},
  {"expect":{"role":"button","name":"Low","exact":true,"within":"role:group:Effort"}},
  {"expect":{"role":"button","name":"Max","exact":true,"within":"role:group:Effort"}},
  {"click":{"role":"button","name":"High","exact":true,"within":"role:group:Effort"}},
  {"press":"Escape"},
  {"eval":"(async () => { await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); const setup = document.querySelector(\".composer-setup[aria-expanded=false]\"); if (setup) setup.click(); return true; })()","equals":true},
  {"expect":"role:button:Model GPT 5.6 Terra (OpenCode), High"}
]'
yv drive new --viewport desktop --steps "$STEPS"
yv drive new --viewport mobile --steps "$(jq -nc --argjson steps "$STEPS" '[{"click":"role:button:Session setup"}] + $steps')"
```

### switch-model-same-engine

Choosing Fake Deep in a Codex session saves the new model.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"click":"role:button:Model Fake Fast"},{"click":{"role":"menuitemradio","name":"Fake Deep","exact":true}},{"press":"Escape"},{"expect":"role:button:Fake Deep"}]'
yv state --expect '{"sessions":[{"id":"{{sid_echo}}","model":"fake-deep"}]}'
```

### effort-in-the-model-dropdown

Viewports: both
Model, account and effort share one dropdown, and its button reads all of
them. Picking an effort changes the session's effort and keeps the dropdown
open; yardd keeps it across a reload and the session keeps its model. It uses
a session of its own on Fake Fast (Low or High).

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","text":"TEST-effort chip"}' --wait '{"op":"created"}' --save effort_sid=sessionId
yv drive 'session:TEST-effort chip' --viewport desktop --steps '[{"expect":"role:button:Model Fake Fast, Low"},{"expect":"css:.model-trigger","count":1},{"click":"css:.model-trigger"},{"expect":{"css":"[aria-label=\"Effort\"] [aria-pressed=true]"},"text":"Low"},{"shot":"effort"},{"click":{"role":"button","name":"High","exact":true,"within":"role:group:Effort"}},{"expect":"role:group:Effort"},{"press":"Escape"},{"expect":"role:button:Model Fake Fast, High"},{"reload":true},{"expect":"role:button:Model Fake Fast, High"},{"click":"css:.model-trigger"},{"click":{"role":"button","name":"Low","exact":true,"within":"role:group:Effort"}},{"press":"Escape"},{"expect":"role:button:Model Fake Fast, Low"}]'
yv drive 'session:TEST-effort chip' --viewport mobile --steps '[{"click":"role:button:Session setup"},{"expect":"role:button:Model Fake Fast, Low"},{"expect":"css:.model-trigger","count":1},{"click":"css:.model-trigger"},{"expect":{"css":"[aria-label=\"Effort\"] [aria-pressed=true]"},"text":"Low"},{"shot":"effort"},{"click":{"role":"button","name":"High","exact":true,"within":"role:group:Effort"}},{"expect":"role:group:Effort"},{"press":"Escape"},{"expect":"role:button:Model Fake Fast, High"},{"reload":true},{"click":"role:button:Session setup"},{"expect":"role:button:Model Fake Fast, High"},{"click":"css:.model-trigger"},{"click":{"role":"button","name":"Low","exact":true,"within":"role:group:Effort"}},{"press":"Escape"},{"expect":"role:button:Model Fake Fast, Low"}]'
yv state --full | jq -e --arg id "$(v effort_sid)" '.snapshot.sessions[] | select(.id == $id) | .model == "fake-fast" and .effort == "low"'
```

### permission-mode

Full access is saved on the session.

```sh
yv drive 'session:{{sid_think}}' --viewport desktop --steps '[{"click":"role:button:Ask first"},{"click":"role:menuitemradio:Full access"},{"expect":"role:button:Full access"}]'
yv state --expect '{"sessions":[{"id":"{{sid_think}}","permission":"full"}]}'
```

### switch-to-claude

Picking a Claude model moves this session to Claude, with a note in the thread
and no confirmation.

```sh
yv drive 'session:{{sid_edit}}' --viewport desktop --steps '[{"click":"role:button:Model Fake Fast"},{"click":"role:tab:Claude"},{"click":{"role":"menuitemradio","name":"Haiku 5.5","exact":true}},{"expect":"css:.thread","text":"Switched to Claude."},{"expect":"role:group:Confirm hand-off","count":0},{"expect":"role:button:Haiku 5.5","timeout":15000},{"shot":"switched"}]'
yv state --expect '{"sessions":[{"engine":"claude","title":"[edit] TEST-fix the greeting"}]}'
```

### switch-waits-for-the-turn

While a turn is waiting for approval, picking another engine's model
says to stop it first and changes nothing.

```sh
yv drive 'session:{{sid_cmd}}' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"click":"role:tab:Claude"},{"click":{"role":"menuitemradio","name":"Haiku 5.5","exact":true}},{"expect":"css:.run-panel","text":"Stop the running turn to switch."},{"shot":"blocked"},{"press":"Escape"}]'
yv state --expect '{"sessions":[{"id":"{{sid_cmd}}","engine":"codex","model":"fake-fast"}]}'
```

### hand-off-notes-link-both-sessions

Both sessions keep the same title, so each hand-off note opens the other
session: "Handed off from Codex." goes back to the source, "Handed off to
Claude." goes to the new one.

```sh
yv api '{"op":"session.handoff","sessionId":"{{sid_fail}}","engine":"claude","model":"claude-sonnet-5-5","effort":"low"}' --wait '{"op":"created"}' --save handoff_linked=sessionId
yv drive 'session:{{sid_fail}}' --viewport desktop --steps '[{"click":{"role":"button","name":"Open session","exact":true}},{"expect":"role:button:Sonnet 5.5","timeout":15000},{"expect":{"css":".note","hasText":"Handed off from Codex."}},{"click":{"role":"button","name":"Open session","exact":true}},{"expect":"role:button:Model Fake Fast"},{"expect":"css:.thread","text":"Handed off to Claude."},{"click":{"role":"button","name":"Open session","exact":true}},{"expect":"role:button:Sonnet 5.5"}]'
```

### hand-off-note-links-survive-a-deleted-sibling

A source handed off twice keeps each "Handed off to" note on the session that
hand-off made: after the first new session is deleted, the first note has no
link and the second still opens the second session. The source is the only
"TEST-plan the refactor" row on Fake Fast (the new sessions share its title).

```sh
yv api '{"op":"session.handoff","sessionId":"{{sid_think}}","engine":"claude","model":"claude-haiku-5-5","effort":"low"}' --wait '{"op":"created"}' --save handoff_first=sessionId
yv state --expect '{"sessions":[{"id":"{{handoff_first}}","status":"idle"}]}'
yv api '{"op":"session.handoff","sessionId":"{{sid_think}}","engine":"claude","model":"claude-sonnet-5-5","effort":"low"}' --wait '{"op":"created"}' --save handoff_second=sessionId
yv api '{"op":"session.delete","sessionId":"{{handoff_first}}"}' --wait '{"op":"session.deleted"}'
yv drive new --viewport desktop --steps '[{"click":{"css":".session-row:has-text(\"Fake Fast\")","hasText":"TEST-plan the refactor"}},{"expect":"css:.thread","text":"Handed off to Claude."},{"eval":"[...document.querySelectorAll(\".note\")].filter(n=>n.textContent.startsWith(\"Handed off to\")).map(n=>!!n.querySelector(\".note-link\")).join()","equals":"false,true"},{"click":{"role":"button","name":"Open session","exact":true}},{"expect":"role:button:Sonnet 5.5"}]'
```

### codex-speed-reaches-the-turn

Viewports: both
A Codex model with service tiers (Fake Fast: Fast, Ultrafast) shows a Speed
row in the model dropdown; Fake Deep has none. A speed picked in a
session survives a reload and goes to the engine with the next turn
(`serviceTierForTurn`, read back from the fake's turn log); switching to a
model without tiers drops it, so the next turn goes at Standard. On the New
session page the speed picked before Send reaches the first turn. Each
viewport uses a session of its own.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"text":"TEST-speed desktop"}' --wait '{"op":"created"}' --save speed_desktop=sessionId
yv drive 'session:{{speed_desktop}}' --viewport desktop --steps '[{"expect":"css:.thread","text":"Echo: TEST-speed desktop"},{"click":"role:button:Model Fake Fast"},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Standard"},{"shot":"speed-menu"},{"click":{"role":"button","name":"Fast","exact":true,"within":"role:group:Codex speed"}},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Fast"},{"press":"Escape"},{"reload":true},{"click":"role:button:Model Fake Fast"},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Fast"},{"press":"Escape"},{"fill":"label:Message","value":"TEST-fast turn desktop"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-fast turn desktop"},{"click":"role:button:Model Fake Fast"},{"click":{"role":"menuitemradio","name":"Fake Deep","exact":true}},{"press":"Escape"},{"click":"role:button:Model Fake Deep"},{"expect":{"css":".run-models [aria-checked=true]"},"text":"Fake Deep"},{"expect":"role:group:Codex speed","count":0},{"press":"Escape"},{"fill":"label:Message","value":"TEST-deep turn desktop"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-deep turn desktop"}]'
test "$(grep '"TEST-fast turn desktop"' "$(v fake)/turn-inputs.jsonl" | jq -r .serviceTierForTurn)" = priority
test "$(grep '"TEST-deep turn desktop"' "$(v fake)/turn-inputs.jsonl" | jq -r .serviceTierForTurn)" = null
```

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"text":"TEST-speed mobile"}' --wait '{"op":"created"}' --save speed_mobile=sessionId
yv drive 'session:{{speed_mobile}}' --viewport mobile --steps '[{"expect":"css:.thread","text":"Echo: TEST-speed mobile"},{"click":"role:button:Session setup"},{"click":"role:button:Model Fake Fast"},{"click":{"role":"button","name":"Ultrafast","exact":true,"within":"role:dialog:Model, account and effort"}},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Ultrafast"},{"shot":"speed-picked"},{"press":"Escape"},{"press":"Escape"},{"fill":"label:Message","value":"TEST-ultrafast turn mobile"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-ultrafast turn mobile"}]'
test "$(grep '"TEST-ultrafast turn mobile"' "$(v fake)/turn-inputs.jsonl" | jq -r .serviceTierForTurn)" = ultrafast
```

```sh
yv drive new --viewport desktop --steps '[{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":"role:menuitemradio:Fake Fast"},{"click":{"role":"button","name":"Ultrafast","exact":true,"within":"role:dialog:Model, account and effort"}},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Ultrafast"},{"press":"Escape"},{"click":"role:button:work"},{"fill":"role:textbox:Folder","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Message","value":"TEST-ultrafast start"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-ultrafast start"},{"click":"role:button:Model Fake Fast"},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Ultrafast"}]'
test "$(grep '"TEST-ultrafast start"' "$(v fake)/turn-inputs.jsonl" | jq -r .serviceTierForTurn)" = ultrafast
```

### claude-lists-what-claude-reports

Viewports: both
Claude's models are what Claude Code reports for the account (the fake
sidecar's `models`: Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5), not a list
built into yardd, which had no Fable. Fable 5.2 is offered and picking it saves
the session on `claude-fable-5-2`. Codex, in a Claude session, is one tab
away with all its models.

```sh
yv drive 'session:{{sid_claude}}' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"expect":"role:menuitemradio:Fable 5.2"},{"shot":"claude-models"},{"click":"role:tab:Codex"},{"expect":"css:.run-models [role=menuitemradio]","count":10},{"click":"role:tab:Claude"},{"click":"role:menuitemradio:Fable 5.2"},{"press":"Escape"},{"expect":"css:.model-trigger","text":"Fable 5.2"}]'
yv state --expect '{"sessions":[{"id":"{{sid_claude}}","model":"claude-fable-5-2"}]}'
yv drive 'session:{{sid_claude}}' --viewport mobile --steps '[{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"expect":{"css":".run-models [aria-checked=true]"},"text":"Fable 5.2"},{"shot":"claude-models"},{"click":"role:menuitemradio:Haiku 5.5"},{"press":"Escape"},{"expect":"css:.model-trigger","text":"Haiku 5.5"}]'
yv state --expect '{"sessions":[{"id":"{{sid_claude}}","model":"claude-haiku-5-5"}]}'
```

### effort-change-claude-mid-session (manual: not built, see ARCHITECTURE "Engines")

Changing a Claude session's effort mid-session goes through `applyFlagSettings`, which is not wired yet.

### switch-carries-the-work

A Claude session moved to Codex stays the same session, and the next message
reaches Codex together with the record of the work so far.

```sh
yv drive 'session:{{sid_claude}}' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":{"role":"menuitemradio","name":"Fake Fast","exact":true}},{"expect":"css:.thread","text":"Switched to Codex."},{"press":"Escape"},{"fill":"label:Message","value":"TEST-after switch"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo:","timeout":15000}]'
yv state --expect '{"sessions":[{"id":"{{sid_claude}}","engine":"codex"}]}'
grep "TEST-after switch" "$(v fake)/turn-inputs.jsonl" | grep "TEST-hello from Claude" | grep -q "handed off"
```

## Gotchas

- The model dropdown opens on the current engine's tab; picking a model of another engine, or another account, switches that session in place. Mates, automations and design sessions still hand off. Plan usage in the picker is covered in [usage](usage.md).
