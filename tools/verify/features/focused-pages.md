# Focused pages

Settings has one tab per subject (General, Accounts, Hosts, Voice, iPhone), a
usage bar runs along the bottom, and one dropdown picks model, account and
effort. Changing the account of a conversation switches that same session.

## Setup

```sh
yv iso up
yv iso seed
yv api '{"op":"account.add","engine":"claude","name":"TEST-Work"}' --wait '{"op":"accounts"}' --save work_acct='accounts[name=TEST-Work].id'
yv api '{"op":"account.add","engine":"codex","name":"TEST-Codex"}' --wait '{"op":"accounts"}' --save codex_acct='accounts[name=TEST-Codex].id'
yv api '{"op":"login.start","engine":"claude","account":"{{work_acct}}"}' --wait '{"op":"login"}'
yv api '{"op":"login.code","engine":"claude","account":"{{work_acct}}","code":"good-code"}' --wait '{"op":"engines","accounts":{"{{work_acct}}":{"loggedIn":true}}}' --timeout 20000
```

## Cleanup

```sh
yv iso down
```

## Recipes

### selected-host-tabs

Viewports: both
Settings keeps one thing per tab: Hosts has machines and no sign-ins, Accounts
has sign-ins and no machines. Neither page scrolls sideways.

```sh
FIT='{"eval":"document.documentElement.scrollWidth === document.documentElement.clientWidth && document.querySelector(\".main\").scrollWidth === document.querySelector(\".main\").clientWidth","equals":true}'
yv drive 'hosts' --steps '[{"expect":"role:region:iso-host","text":"New sessions wait while CPU is"},{"expect":"role:group:Claude Code Default","count":0},'"$FIT"',{"shot":"hosts"},{"click":"role:tab:Accounts"},{"expect":"role:group:Claude Code TEST-Work"},{"expect":"role:region:iso-host","count":0},'"$FIT"',{"shot":"accounts"}]'
```

### usage-bar-chips-and-card

Viewports: both
The usage bar is one short row with a chip per account: Default's 47%,
TEST-Work's 91%, Codex. A chip's card is contained by the viewport and closes
on Escape, restoring focus to the chip. Setup signs TEST-Work in: an account
that needs sign-in shows no percent (#358).

```sh
yv drive 'new' --viewport desktop --steps '[{"eval":"document.querySelector(\".usage-bar\").getBoundingClientRect().height <= 36","equals":true},{"expect":"role:button:Claude · Default usage","text":"47%"},{"expect":"role:button:Claude · TEST-Work usage","text":"91%"},{"expect":"role:button:Codex · Default usage"},{"click":"role:button:Claude · TEST-Work usage"},{"expect":"role:dialog:Claude · TEST-Work","text":"91%"},{"eval":"(() => { const r=document.querySelector(\".anchored-popover\").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()","equals":true},{"shot":"usage-card"},{"press":"Escape"},{"expect":"role:dialog:Claude · TEST-Work","count":0},{"eval":"document.activeElement?.getAttribute(\"aria-label\")","equals":"Claude · TEST-Work usage"}]'
yv drive 'new' --viewport mobile --steps '[{"eval":"document.querySelector(\".usage-bar\").getBoundingClientRect().height <= 40","equals":true},{"expect":"role:button:Claude · TEST-Work usage","text":"91%"},{"click":"role:button:Claude · TEST-Work usage"},{"expect":"role:dialog:Claude · TEST-Work","text":"91%"},{"eval":"(() => { const r=document.querySelector(\".anchored-popover\").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()","equals":true},{"shot":"usage-card"},{"press":"Escape"},{"expect":"role:dialog:Claude · TEST-Work","count":0},{"eval":"document.activeElement?.getAttribute(\"aria-label\")","equals":"Claude · TEST-Work usage"}]'
```

### usage-chip-marks-the-session-account

Viewports: both
In a session, the chip of the account it runs on is marked, so the meters
that matter for it are found at a glance; with no session (Settings) none is.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"expect":{"css":".usage-chip[aria-current=true]"},"text":"Codex Default"},{"expect":"css:.usage-chip[aria-current=true]","count":1},{"goto":"settings"},{"expect":"css:.usage-chip[aria-current=true]","count":0},{"shot":"session-account"}]'
yv drive 'session:{{sid_claude}}' --viewport mobile --steps '[{"expect":{"css":".usage-chip[aria-current=true]"},"text":"Claude Default"},{"shot":"session-account"}]'
```

### usage-bar-spans-the-main-column

Viewports: both
The usage bar runs the full width of the main column, under the page, and
leaves the sidebar's host rows alone.

```sh
yv drive 'new' --viewport desktop --steps '[{"eval":"(() => { const b = document.querySelector(\".usage-bar\").getBoundingClientRect(); const m = document.querySelector(\".main\").getBoundingClientRect(); return [b.left - m.left, b.right - m.right, m.bottom - b.bottom].map(Math.round).join(); })()","equals":"0,0,0"},{"expect":"css:.sidebar .usage-chip","count":0},{"shot":"usage-bar"}]'
yv drive 'new' --viewport mobile --steps '[{"eval":"(() => { const b = document.querySelector(\".usage-bar\").getBoundingClientRect(); return [b.left, b.right - innerWidth, innerHeight - b.bottom].map(Math.round).join(); })()","equals":"0,0,0"},{"shot":"usage-bar"}]'
```

### subscriptions-page

Viewports: both
Accounts appear once, with reset times (a time and a countdown). Reload preserves the route.

```sh
yv drive 'subscriptions' --steps '[{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"expect":"role:group:Claude Code TEST-Work","text":"91% used"},{"expect":"role:group:Claude Code Default","count":1},{"expect":"role:group:Codex Default","text":"34% used"},{"expect":"role:group:Claude Code Default","text":"Resets "},{"expect":"role:group:Claude Code Default","text":"· in "},{"eval":"document.documentElement.scrollWidth === document.documentElement.clientWidth && document.querySelector(\".main\").scrollWidth === document.querySelector(\".main\").clientWidth","equals":true},{"shot":"subscriptions"},{"reload":true},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"}]'
```

### account-picker-with-the-model

Viewports: both
The accounts sit above the models in the one model dropdown. Choosing a named
account updates the button, keeps the model and preserves the task draft.

```sh
yv drive 'new' --viewport desktop --steps '[{"fill":"label:Message","value":"TEST-keep this draft"},{"click":"css:.model-trigger"},{"expect":"role:menu:Claude accounts","text":"TEST-Work"},{"click":"role:menuitemradio:TEST-Work"},{"expect":"css:.model-trigger","text":"TEST-Work"},{"expect":"role:menuitemradio:Sonnet 5.5"},{"shot":"one-dropdown"},{"press":"Escape"},{"expect":"css:.model-trigger","count":1},{"expect":"label:Message","value":"TEST-keep this draft"},{"eval":"document.documentElement.scrollWidth === document.documentElement.clientWidth && document.querySelector(\".main\").scrollWidth === document.querySelector(\".main\").clientWidth","equals":true}]'
yv drive 'new' --viewport mobile --steps '[{"fill":"label:Message","value":"TEST-keep this draft"},{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"expect":"role:menu:Claude accounts","text":"TEST-Work"},{"click":"role:menuitemradio:TEST-Work"},{"expect":"css:.model-trigger","text":"TEST-Work"},{"expect":"role:menuitemradio:Sonnet 5.5"},{"shot":"one-dropdown"},{"press":"Escape"},{"expect":"css:.model-trigger","count":1},{"expect":"label:Message","value":"TEST-keep this draft"},{"eval":"document.documentElement.scrollWidth === document.documentElement.clientWidth && document.querySelector(\".main\").scrollWidth === document.querySelector(\".main\").clientWidth","equals":true}]'
```

### other-engine-account-and-fixed-session

Viewports: both
An account on another engine switches both together. Sending uses that account. In the
resulting session another account switches that same session.

```sh
yv drive 'new' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":{"role":"menuitemradio","name":"TEST-Codex"}},{"press":"Escape"},{"expect":"css:.model-trigger","text":"TEST-Codex"},{"expect":"role:button:Model Fake Fast"},{"click":{"role":"button","name":"work","exact":true}},{"fill":"role:textbox:Folder","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Message","value":"TEST-focused account"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-focused account"},{"click":"css:.model-trigger"},{"click":{"role":"menuitemradio","name":"Default","within":"role:menu:Codex accounts"}},{"expect":{"css":".thread"},"text":"Switched to Codex."},{"shot":"fixed-account"},{"press":"Escape"}]'
yv drive 'new' --viewport mobile --steps '[{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":{"role":"menuitemradio","name":"TEST-Codex"}},{"press":"Escape"},{"expect":"css:.model-trigger","text":"TEST-Codex"},{"expect":"role:button:Model Fake Fast"},{"press":"Escape"},{"click":{"role":"button","name":"work","exact":true}},{"fill":"role:textbox:Folder","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Message","value":"TEST-focused account"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-focused account"},{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":{"role":"menuitemradio","name":"Default","within":"role:menu:Codex accounts"}},{"expect":{"css":".thread"},"text":"Switched to Codex."},{"shot":"fixed-account"},{"press":"Escape"}]'
yv state | jq -e '[.sessions[] | select(.title == "TEST-focused account")] | length == 2 and all(.engine == "codex" and (.account // "default") == "default")'
```

### host-rows-line-up-with-the-page

Viewports: both
Every group on a Settings tab spans the page's column, edge to edge.

```sh
yv drive hosts --steps '[{"expect":"role:region:iso-host"},{"eval":"const c = document.querySelector(\".page-column\"), box = c.getBoundingClientRect(), pad = getComputedStyle(c), col = { left: box.left + parseFloat(pad.paddingLeft), right: box.right - parseFloat(pad.paddingRight) }; [...document.querySelectorAll(\".page-rows\")].every((e) => { const r = e.getBoundingClientRect(); return Math.abs(r.left - col.left) <= 1 && Math.abs(r.right - col.right) <= 1; })","equals":true},{"shot":"hosts"}]'
```

### offline-host-and-selection-fallback

Viewports: both
An unreachable host says why and what to do, keeps its menu, and removing it
leaves the local host alone on the page.

```sh
yv api '{"op":"host.add","name":"TEST-offline","kind":"ssh","destination":"test@unreachable.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-offline","status":"error"}]}'
yv drive 'hosts' --viewport desktop --steps '[{"expect":"role:region:TEST-offline","text":"Offline"},{"expect":{"css":".page-row","within":"role:region:TEST-offline"},"count":3},{"eval":"document.documentElement.scrollWidth === document.documentElement.clientWidth && document.querySelector(\".main\").scrollWidth === document.querySelector(\".main\").clientWidth","equals":true},{"shot":"offline-host"},{"click":"role:button:More for TEST-offline"},{"click":"role:menuitem:Remove host"},{"click":"role:menuitem:Click again to remove"},{"expect":"role:region:TEST-offline","count":0},{"expect":"role:region:iso-host"}]'
yv api '{"op":"host.add","name":"TEST-offline","kind":"ssh","destination":"test@unreachable.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-offline","status":"error"}]}'
yv drive 'hosts' --viewport mobile --steps '[{"expect":"role:region:TEST-offline","text":"Offline"},{"expect":{"css":".page-row","within":"role:region:TEST-offline"},"count":3},{"eval":"document.documentElement.scrollWidth === document.documentElement.clientWidth && document.querySelector(\".main\").scrollWidth === document.querySelector(\".main\").clientWidth","equals":true},{"shot":"offline-host"},{"click":"role:button:More for TEST-offline"},{"click":"role:menuitem:Remove host"},{"click":"role:menuitem:Click again to remove"},{"expect":"role:region:TEST-offline","count":0},{"expect":"role:region:iso-host"}]'
```

### workspace-widths-and-views

Viewports: desktop
Across eight pane widths the header stays one row and every control stays inside it. Terminal and Processes switch without discarding the shell.

```sh
yv drive 'session:{{sid_edit}}' --viewport desktop --steps '[{"eval":"(async () => { const pane=document.querySelector(\".pane\"); for (const width of [300,350,400,440,441,460,520,600]) { pane.style.setProperty(\"--pane-w\",width+\"px\"); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const bar=pane.querySelector(\".tabs\").getBoundingClientRect(); const controls=[...pane.querySelectorAll(\".tabs button,.tabs select\")].filter(b=>b.getClientRects().length); if (Math.round(bar.height)!==56 || controls.some(b=>{ const r=b.getBoundingClientRect(); return r.left<bar.left || r.right>bar.right+.5 || r.bottom>bar.bottom; })) return {badWidth:width}; } return true; })()","equals":true},{"eval":"document.querySelector(\".pane\").style.setProperty(\"--pane-w\",\"300px\"); true","equals":true},{"click":"role:button:Terminal"},{"expect":"label:Terminal input"},{"click":"role:button:Processes"},{"expect":"css:.proc-table"},{"click":"role:button:Terminal"},{"expect":"label:Terminal input"},{"shot":"workspace-tabs"}]'
```

### manage-accounts-opens-logins

Viewports: both
Manage accounts in the model dropdown opens Settings, Accounts and stays there
after a reload. On a phone the dropdown sits in the Session setup chip.

```sh
yv drive new --viewport desktop --steps '[{"click":"css:.model-trigger"},{"click":"role:button:Manage accounts"},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"expect":"role:region:Claude Code"},{"reload":true},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"shot":"manage-logins"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":"role:button:Manage accounts"},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"expect":"role:region:Claude Code"},{"reload":true},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"shot":"manage-logins"}]'
```

### sidebar-skips-duplicate-page-links

Viewports: desktop
Accounts and Hosts open from page navigation as well as from Settings. The
sidebar has no row of its own for them.

```sh
yv drive new --viewport desktop --steps '[{"expect":{"css":".sidebar button","hasText":"Hosts","exact":true},"count":0},{"expect":{"css":".sidebar button","hasText":"Accounts","exact":true},"count":0},{"press":"Meta+k"},{"fill":"role:combobox","value":"subscriptions"},{"press":"Enter"},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"}]'
```

### subscriptions-page-signed-out-account

Viewports: both
An account that needs sign-in shows Sign in, not its last usage, as the
sidebar usage popover does (#396). Sign in opens the sign-in dialog.

```sh
yv api '{"op":"account.add","engine":"claude","name":"TEST-Away"}' --wait '{"op":"accounts"}'
yv drive 'subscriptions' --steps '[{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"expect":"role:group:Claude Code TEST-Work","text":"91% used"},{"expect":"role:group:Claude Code TEST-Away","text":"Needs sign-in"},{"wait":1500},{"eval":"document.querySelector(\"[aria-label=\\\"Claude Code TEST-Away\\\"]\").querySelectorAll(\"[role=progressbar]\").length","equals":0},{"eval":"document.documentElement.scrollWidth === document.documentElement.clientWidth","equals":true},{"shot":"signed-out-account"},{"click":"role:button:Sign in to Claude Code TEST-Away"},{"expect":"role:dialog:Log in to Claude Code (TEST-Away)"}]'
```

## Gotchas

- On New session the popover follows the draft's account by design
  (`compact-usage-popover` expects Default there); elsewhere, with no account
  selected, it opens on the account the trigger reads (`leadRow` in
  `apps/web/src/features/usage-meters`, #323). Until 2026-11-21 it led with Default, and
  `compact-usage-popover` expected TEST-Work on New session with TEST-Work
  signed out (no percent since #358), so it failed for two reasons.
- Below 700 px the new-session composer folds the model dropdown and the
  permission picker into one `Session setup` chip (#290), so a recipe that
  opens the model dropdown on a phone clicks `role:button:Session setup`
  first. `manage-accounts-opens-logins` ran one step list at both viewports
  and timed out at mobile until 2026-11-20.
