# Accounts

More than one login per engine and per host, for example a personal and a
company Claude Code subscription. Each engine has its **Default** account (the
login the CLI already has) plus added accounts, each with its own config
folder under yardd's data dir (`CLAUDE_CONFIG_DIR` for Claude Code,
`CODEX_HOME` for Codex). Settings, Accounts lists them per engine, one row per login with its usage,
with Add account, Sign in and Remove account (in the row's menu); the same
login on two hosts is one row. The model dropdown lists an engine's accounts
once there is more than one. A session keeps the account it was created with
(shown in its header and sidebar row); picking another one switches that same
session to it. The fakes keep login state per config folder and log
which folder a sidecar started under (`config=` in `sidecar.log`).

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

### add-account

Viewports: desktop
Adding a Claude Code account on this host lists it under Claude Code, not
logged in, and opens its sign-in at once. Closing that leaves the account there
with Sign in and a menu that removes it. Default keeps its own row.

```sh
yv drive subscriptions --viewport desktop --steps '[{"click":"role:button:Add Claude Code account"},{"fill":"label:Account name","value":"TEST-Work"},{"press":"Enter"},{"expect":"role:dialog:Log in to Claude Code (TEST-Work)"},{"press":"Escape"},{"expect":"role:group:Claude Code TEST-Work","text":"Needs sign-in"},{"expect":"role:button:Sign in to Claude Code TEST-Work"},{"expect":"role:button:More for Claude Code TEST-Work"},{"expect":"role:group:Claude Code Default","text":"me@example.com"},{"shot":"account-added"}]'
```

### empty-name-add-looks-disabled

Viewports: desktop
With the account name empty, Add and sign in is disabled and looks it (faded, like the
other disabled controls), so it does not read as a button that ignores the
click. Typing a name brings it back to full strength.

```sh
yv drive subscriptions --viewport desktop --steps '[{"click":"role:button:Add Claude Code account"},{"expect":{"css":".dialog .btn-primary","hasText":"Add and sign in"},"enabled":false},{"eval":"Number(getComputedStyle(document.querySelector(\".dialog .btn-primary\")).opacity) < 1","equals":true},{"shot":"empty-name"},{"fill":"label:Account name","value":"TEST-Faded"},{"expect":{"css":".dialog .btn-primary","hasText":"Add and sign in"},"enabled":true},{"eval":"getComputedStyle(document.querySelector(\".dialog .btn-primary\")).opacity","equals":"1"},{"shot":"named"}]'
```

### refused-add-account-keeps-the-form

Viewports: desktop
A name yardd refuses ("default", or one already in use) shows the error and
keeps the form with the name typed; a free name then adds the account and
opens its sign-in.

```sh
yv drive subscriptions --viewport desktop --allow-errors --steps '[{"click":"role:button:Add Claude Code account"},{"fill":"label:Account name","value":"default"},{"press":"Enter"},{"expect":"css:.dialog [role=alert]","text":"account named default already exists"},{"expect":"css:.banner-error","count":0},{"wait":500},{"expect":"label:Account name","value":"default"},{"shot":"refused"},{"fill":"label:Account name","value":"TEST-Second"},{"press":"Enter"},{"expect":"role:dialog:Log in to Claude Code (TEST-Second)"},{"expect":"label:Account name","count":0},{"press":"Escape"},{"expect":"role:group:Claude Code TEST-Second","text":"Needs sign-in"},{"shot":"added"}]'
```

### log-in-account

Viewports: desktop
Log in to the added account with its own dialog; the fake accepts `good-code`.
The account then shows as logged in under its own email and Default is
unchanged.

```sh
yv drive subscriptions --viewport desktop --steps '[{"click":"role:button:Sign in to Claude Code TEST-Work"},{"expect":"role:dialog:Log in to Claude Code (TEST-Work)","text":"On iso-host"},{"fill":"label:Code from the sign-in page","value":"good-code","timeout":15000},{"press":"Enter"},{"expect":"role:dialog","text":"Claude Code (TEST-Work) is logged in on iso-host","timeout":15000},{"expect":"role:group:Claude Code TEST-Work","text":"@","timeout":15000},{"expect":"role:button:Sign in to Claude Code TEST-Work","count":0},{"expect":"role:group:Claude Code Default","text":"me@example.com"}]'
test -f "$(v fake)/claude.log"
grep -q "auth login config=.*/accounts/" "$(v fake)/claude.log"
```

### pick-account-desktop

Viewports: desktop
Picking an account in the model dropdown and sending runs under that account;
header and sidebar identify it. In the running session another account is
made at once: the session stays and carries on there, and is moved back after.

```sh
yv drive 'new' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"click":"role:tab:Claude"},{"click":{"role":"menuitemradio","name":"TEST-Work"}},{"press":"Escape"},{"expect":"css:.model-trigger","text":"TEST-Work"},{"click":{"role":"button","name":"work","exact":true}},{"fill":"role:textbox:Folder","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Message","value":"TEST-account pick desktop"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-account pick desktop"},{"expect":"css:.session-account","text":"TEST-Work"},{"expect":"role:button:Model Opus 5.5"},{"click":"css:.model-trigger"},{"expect":{"css":"[role=menu][aria-label=\"Claude accounts\"] [aria-checked=true]"},"text":"TEST-Work"},{"click":{"role":"menuitemradio","name":"Default","within":"role:menu:Claude accounts"}},{"expect":{"css":".thread"},"text":"Switched to Claude."},{"expect":"role:group:Confirm hand-off","count":0},{"press":"Escape"},{"expect":"css:.session-account","text":"Default"},{"click":"css:.model-trigger"},{"click":{"role":"menuitemradio","name":"TEST-Work"}},{"press":"Escape"},{"expect":"css:.session-account","text":"TEST-Work"},{"shot":"session-on-account"}]'
grep -q "start .*config=.*/accounts/" "$(v fake)/sidecar.log"
yv state | jq -e '[.sessions[] | select(.title == "TEST-account pick desktop")] | length == 1'
```

### pick-account-mobile

Viewports: mobile
Picking an account in the model dropdown and sending runs under that account;
header and sidebar identify it. In the running session another account is
made at once: the session stays and carries on there, and is moved back after.

```sh
yv drive 'new' --viewport mobile --steps '[{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":"role:tab:Claude"},{"click":{"role":"menuitemradio","name":"TEST-Work"}},{"press":"Escape"},{"expect":"css:.model-trigger","text":"TEST-Work"},{"press":"Escape"},{"click":{"role":"button","name":"work","exact":true}},{"fill":"role:textbox:Folder","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Message","value":"TEST-account pick mobile"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-account pick mobile"},{"expect":"css:.session-account","text":"TEST-Work"},{"click":"role:button:Session setup"},{"expect":"role:button:Model Opus 5.5"},{"click":"css:.model-trigger"},{"expect":{"css":"[role=menu][aria-label=\"Claude accounts\"] [aria-checked=true]"},"text":"TEST-Work"},{"click":{"role":"menuitemradio","name":"Default","within":"role:menu:Claude accounts"}},{"expect":{"css":".thread"},"text":"Switched to Claude."},{"expect":"role:group:Confirm hand-off","count":0},{"press":"Escape"},{"press":"Escape"},{"expect":"css:.session-account","text":"Default"},{"press":"Escape"},{"press":"Escape"},{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":{"role":"menuitemradio","name":"TEST-Work"}},{"press":"Escape"},{"expect":"css:.session-account","text":"TEST-Work"},{"shot":"session-on-account"}]'
grep -q "start .*config=.*/accounts/" "$(v fake)/sidecar.log"
yv state | jq -e '[.sessions[] | select(.title == "TEST-account pick mobile")] | length == 1'
```

### default-has-no-account-row-without-a-choice

Viewports: desktop
An engine with one login shows no account rows in the dropdown, and the button
does not name it; an engine with two lists both.

```sh
yv drive 'new' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"expect":"role:menu:Claude accounts","text":"TEST-Work"},{"click":"role:tab:Codex"},{"expect":"role:menu:Codex accounts","count":0},{"expect":"role:menuitemradio:Fake Fast"},{"shot":"one-login"},{"click":"role:menuitemradio:Fake Fast"},{"press":"Escape"},{"eval":"document.querySelector(\".run-trigger-account\") === null","equals":true}]'
```

### pick-other-engine-account-switches-engine

Viewports: both
Choosing a Codex account moves the account and model together, and creates a Codex session with that account.

```sh
yv api '{"op":"account.add","engine":"codex","name":"TEST-Codex"}' --wait '{"op":"accounts"}'
yv drive 'new' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":{"role":"menuitemradio","name":"TEST-Codex"}},{"press":"Escape"},{"expect":"css:.model-trigger","text":"TEST-Codex"},{"expect":"role:button:Model Fake Fast"},{"click":{"role":"button","name":"work","exact":true}},{"fill":"role:textbox:Folder","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Message","value":"TEST-account pick codex"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-account pick codex"},{"expect":"css:.session-account","text":"TEST-Codex"},{"shot":"codex-account"}]'
yv drive 'new' --viewport mobile --steps '[{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":{"role":"menuitemradio","name":"TEST-Codex"}},{"press":"Escape"},{"expect":"css:.model-trigger","text":"TEST-Codex"},{"expect":"role:button:Model Fake Fast"},{"press":"Escape"},{"click":{"role":"button","name":"work","exact":true}},{"fill":"role:textbox:Folder","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Message","value":"TEST-account pick codex"},{"click":"role:button:Send"},{"expect":"css:.thread","text":"Echo: TEST-account pick codex"},{"expect":"css:.session-account","text":"TEST-Codex"},{"shot":"codex-account"}]'
yv state | jq -e '.sessions[] | select(.title == "TEST-account pick codex") | select(.engine == "codex")'
```

### remove-refused-while-in-use

Viewports: desktop
An account with sessions cannot be removed: yardd says so and the row stays.
(The refusal is also an API error, hence `--allow-errors`.)

```sh
yv drive subscriptions --viewport desktop --allow-errors --steps '[{"click":"role:button:More for Claude Code TEST-Work"},{"click":"role:menuitem:Remove account"},{"click":"role:menuitem:Click again to remove"},{"expect":"css:.banner-error","text":"session"},{"expect":"role:group:Claude Code TEST-Work"}]'
```

### refusal-names-the-sessions-archived-too

Viewports: both
The refusal names the sessions still on the account and marks an archived
one, which is not in the sidebar and so comes first, so the user knows what
to delete. The
confirming click closes the menu, so nothing keeps saying "Click again to
remove" beside the refusal. (Before #397: "1 session still use this
account. Delete it first.", nothing named.)

```sh
sid="$(yv state | jq -r '.sessions[] | select(.title == "TEST-account pick mobile") | .id')"
yv api "{\"op\":\"session.update\",\"sessionId\":\"$sid\",\"archived\":true}"
yv drive subscriptions --allow-errors --steps '[{"click":"role:button:More for Claude Code TEST-Work"},{"click":"role:menuitem:Remove account"},{"click":"role:menuitem:Click again to remove"},{"expect":"css:.banner-error","text":"2 sessions still use this account: \"TEST-account pick mobile\" (archived) and \"TEST-account pick desktop\". Delete them first."},{"expect":"role:menuitem:Click again to remove","count":0},{"eval":"document.querySelector(\".banner-error\").scrollIntoView(); 1"},{"shot":"refusal-names-sessions"}]'
yv api "{\"op\":\"session.update\",\"sessionId\":\"$sid\",\"archived\":false}"
```

### remove-account

Viewports: desktop
Once its sessions are deleted the account can be removed: the row goes, and
Default is untouched.

```sh
for t in "TEST-account pick desktop" "TEST-account pick mobile"; do
  sid="$(yv state | jq -r --arg t "$t" '.sessions[] | select(.title == $t) | .id')"
  yv api "{\"op\":\"session.delete\",\"sessionId\":\"$sid\"}" --wait '{"op":"session.deleted"}'
done
yv drive subscriptions --viewport desktop --steps '[{"click":"role:button:More for Claude Code TEST-Work"},{"click":"role:menuitem:Remove account"},{"click":"role:menuitem:Click again to remove"},{"expect":"role:group:Claude Code TEST-Work","count":0},{"expect":"role:group:Claude Code Default","text":"me@example.com"},{"shot":"account-removed"}]'
```

### double-click-on-remove-account-only-asks

Viewports: both
A double click on Remove account in an account's menu leaves "Click again to remove" up and
keeps the account (and its login). The ask is the same button, so the second
click of a double click lands on it; it used to answer it and the account was
deleted at once (#524, like #522 for Remove host). The eval sends what a
browser sends for a double click: two mousedown, mouseup, click runs at the
same point, the second with `detail: 2`. A separate second click still
removes (`remove-account`).

```sh
yv api '{"op":"account.add","engine":"codex","name":"TEST-dbl-acct"}' --wait '{"op":"accounts"}'
yv drive subscriptions --steps '[{"click": "role:button:More for Codex TEST-dbl-acct"}, {"eval": "(async () => { const b = [...document.querySelectorAll(\"[role=menuitem]\")].find((x) => x.textContent.trim() === \"Remove account\"); b.scrollIntoView({ block: \"center\" }); const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const click = (el, detail) => { for (const type of [\"mousedown\", \"mouseup\", \"click\"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0, clientX: x, clientY: y, detail })); }; click(b, 1); await new Promise((res) => setTimeout(res, 0)); const second = document.elementFromPoint(x, y).closest(\"button\"); const label = second ? second.textContent.trim() : \"none\"; second && click(second, 2); await new Promise((res) => setTimeout(res, 800)); return \"second click hit: \" + label; })()"}, {"expect": "role:menuitem:Click again to remove"}, {"shot": "double-click-remove-account"}, {"reload": true}, {"expect": "role:group:Codex TEST-dbl-acct"}]'
```

### add-account-stays-at-the-right

Viewports: both
Add account sits at the right of its engine's heading and every row's actions stay inside the row, with no overflow at either viewport.

```sh
yv drive subscriptions --steps '[{"expect":"role:button:Add OpenCode account"},{"expect":"role:button:Add Gemini account"},{"eval":"[...document.querySelectorAll(\".page-row-side\")].every(a => { const r=a.getBoundingClientRect(), p=a.closest(\".page-row\").getBoundingClientRect(); return r.left>=p.left && r.right<=p.right+1; }) && [...document.querySelectorAll(\"[aria-label^=Add][aria-label$=account]\")].every(a => { const r=a.getBoundingClientRect(), p=a.closest(\".page-group\").getBoundingClientRect(); return Math.abs(p.right - r.right) <= 24; })","equals":true},{"eval":"document.documentElement.scrollWidth <= document.documentElement.clientWidth","equals":true},{"shot":"engine-actions"}]'
```

### install-command-stays-at-the-right

An engine no host has installed moves to Not installed, with its install
command and a copy button inside the row. The iso cannot uninstall an
engine, so the page rewrites the next `engines` reply to say Grok is not
installed and drops the socket once to ask again.

```sh
yv drive subscriptions --steps '[{"expect":"role:button:Add OpenCode account"},{"eval":"(() => { const d = Object.getOwnPropertyDescriptor(MessageEvent.prototype, \"data\"); let closed = false; Object.defineProperty(MessageEvent.prototype, \"data\", { configurable: true, get() { const v = d.get.call(this); if (!closed && this.target instanceof WebSocket) { closed = true; this.target.close(); } if (typeof v !== \"string\") return v; let m; try { m = JSON.parse(v); } catch { return v; } if (m.op !== \"engines\") return v; m.engines.grok = { installed: false, loggedIn: false }; return JSON.stringify(m); } }); return true; })()"},{"expect":"role:region:Not installed","text":"Grok"},{"expect":"role:button:Copy the Grok install command"},{"expect":"css:.page-code","text":"grok"},{"eval":"(() => { const c=document.querySelector(\".page-code\").getBoundingClientRect(), p=document.querySelector(\".page-code\").closest(\".page-row\").getBoundingClientRect(); return c.left>=p.left && c.right<=p.right+1; })()","equals":true},{"shot":"install-command"}]'
```

### account-chip-shows-the-whole-name

Viewports: both
The model button names the account next to the model and effort when the
engine has more than one, and its title and accessible name carry all three. A
long account name ends in an ellipsis inside the button instead of pushing the
page or the Session setup sheet wider.

```sh
LONG='(() => { const b = document.querySelector(\"SCOPE .model-trigger\"), n = b.querySelector(\".run-trigger-account\"); n.textContent = \"TEST-averyverylongaccountname\".repeat(4); const box = document.querySelector(\"SCOPE\").getBoundingClientRect(); return n.scrollWidth > n.clientWidth && b.getBoundingClientRect().right <= box.right + 0.5 && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()'
yv drive 'session:{{sid_edit}}' --viewport desktop --steps '[{"expect":"css:.run-trigger-account","text":"Default"},{"eval":"(() => { const b = document.querySelector(\".composer .model-trigger\"); return [b.title, b.getAttribute(\"aria-label\")].join(\"|\"); })()","equals":"Fake Fast, Low, Default account|Model Fake Fast, Low, Default account"},{"shot":"account-chip"},{"eval":"'"${LONG//SCOPE/.composer}"'","equals":true}]'
yv drive 'session:{{sid_edit}}' --viewport mobile --steps '[{"click":"role:button:Session setup"},{"expect":"css:.setup-options .run-trigger-account","text":"Default"},{"shot":"account-chip"},{"eval":"'"${LONG//SCOPE/.setup-options}"'","equals":true}]'
```

### account-chip-chevron-keeps-its-size

Viewports: both
The button's chevron stays its full 12 px after a long account name, so the
button still reads as a menu. (The chevron was a flex item that could shrink,
and a long name squeezed it to a dot at 390 px.)

```sh
CHEV='(() => { const b = document.querySelector(\".model-trigger\"); b.querySelector(\".run-trigger-account\").textContent = \"TEST-averyverylongaccountname\".repeat(4); return Math.round(b.querySelector(\".run-trigger-chevron svg\").getBoundingClientRect().width); })()'
yv drive 'session:{{sid_edit}}' --viewport desktop --steps '[{"expect":"css:.run-trigger-account","text":"Default"},{"eval":"'"$CHEV"'","equals":12},{"shot":"account-chip-long"}]'
yv drive 'session:{{sid_edit}}' --viewport mobile --steps '[{"click":"role:button:Session setup"},{"expect":"css:.setup-options .run-trigger-account"},{"eval":"'"$CHEV"'","equals":12},{"shot":"account-chip-long"}]'
```

### long-account-name-fits-the-setup-sheet

Viewports: mobile
On a phone, an account name as long as yardd allows (40 characters) ends
in an ellipsis inside the Session setup sheet: every row of the sheet, the model button and
its chevron included, stays within its edges. (The sheet's grid column sized
to the name's full width, so one long name pushed every row and chevron past
the sheet's right edge and the name was cut off mid-word.)

```sh
yv drive subscriptions --viewport desktop --steps '[{"click":"role:button:Add Codex account"},{"fill":"label:Account name","value":"TEST-ACME WORLDWIDE ENGINEERING PLATFORM"},{"press":"Enter"},{"expect":"role:dialog:Log in to Codex (TEST-ACME WORLDWIDE ENGINEERING PLATFORM)"},{"press":"Escape"},{"expect":"role:group:Codex TEST-ACME WORLDWIDE ENGINEERING PLATFORM"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":{"role":"menuitemradio","name":"TEST-ACME WORLDWIDE ENGINEERING PLATFORM"}},{"press":"Escape"},{"expect":"css:.model-trigger","text":"TEST-ACME WORLDWIDE ENGINEERING PLATFORM"},{"expect":"role:dialog:Session setup"},{"shot":"long-account-sheet"},{"eval":"(() => { const sheet = document.querySelector(\".setup-options\").getBoundingClientRect(), n = document.querySelector(\".setup-options .run-trigger-account\"), chevron = document.querySelector(\".setup-options .run-trigger-chevron svg\").getBoundingClientRect(); return n.scrollWidth > n.clientWidth && chevron.right <= sheet.right + 0.5 && [...document.querySelectorAll(\".setup-options button\")].every((b) => b.getBoundingClientRect().right <= sheet.right + 0.5); })()","equals":true}]'
```

### long-account-name-wraps-in-the-login-banner

Viewports: mobile
On a phone, New session with an added account that is not logged in and
whose name has no spaces (40 characters, yardd's limit) wraps the name inside
the "isn't logged in" banner: the banner and its Log in button stay on
screen. (The banner's message did not wrap an unbroken name, so it pushed
the Log in button past the right edge of the screen.)

```sh
yv api '{"op":"account.add","engine":"codex","name":"TEST-ACME_WORLDWIDE_ENGINEERING_PLATFORM"}' --wait '{"op":"accounts"}'
yv drive subscriptions --viewport desktop --steps '[{"expect":"role:group:Codex TEST-ACME_WORLDWIDE_ENGINEERING_PLATFORM","text":"Needs sign-in"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"click":"role:tab:Codex"},{"click":{"role":"menuitemradio","name":"TEST-ACME_WORLDWIDE_ENGINEERING_PLATFORM"}},{"press":"Escape"},{"press":"Escape"},{"expect":"role:dialog:Session setup","count":0},{"expect":{"css":".new-inner .engine-notice","hasText":"TEST-ACME_WORLDWIDE_ENGINEERING_PLATFORM"},"text":"logged in on iso-host"},{"shot":"long-account-banner"},{"eval":"(() => { const n = document.querySelector(\".new-inner .engine-notice\").getBoundingClientRect(), b = document.querySelector(\".new-inner .engine-notice .btn-primary\").getBoundingClientRect(); return n.right <= innerWidth + 0.5 && b.left >= n.left && b.right <= n.right + 0.5; })()","equals":true}]'
```

### refusal-with-a-long-word-keeps-dismiss-on-screen

Viewports: both
A refusal that quotes a session title with no spaces wraps inside the error
banner: the page does not scroll sideways and Dismiss stays on screen, at
390 px too. (#425: the banner's text did not wrap an unbroken word, so at
390 px the layout grew to 397 px and Dismiss ended past the screen edge.)

```sh
yv api '{"op":"account.add","engine":"codex","name":"TEST-Unbroken"}' --wait '{"op":"accounts"}' --save uacct='accounts[name=TEST-Unbroken].id'
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{work}}","account":"{{uacct}}","text":"TEST-AnUnbrokenSessionTitleThatGoesOnAndOnWithoutAnySpacesAtAllForSeventyChars"}' --wait '{"op":"created"}'
yv drive subscriptions --allow-errors --steps '[{"click":"role:button:More for Codex TEST-Unbroken"},{"click":"role:menuitem:Remove account"},{"click":"role:menuitem:Click again to remove"},{"expect":"css:.banner-error","text":"still use"},{"shot":"long-word-refusal"},{"eval":"(() => { const w = document.documentElement.clientWidth, b = document.querySelector(\".banner-error\").getBoundingClientRect(), d = [...document.querySelectorAll(\".banner-error button\")].find((x) => x.textContent.trim() === \"Dismiss\").getBoundingClientRect(); return document.documentElement.scrollWidth <= w && b.right <= w + 0.5 && d.left >= b.left && d.right <= b.right + 0.5; })()","equals":true},{"click":"role:button:Dismiss"},{"expect":"css:.banner-error","count":0}]'
```

### long-account-name-keeps-its-state-under-the-name

Viewports: both
An added account whose name fills the line (40 characters, yardd's limit)
keeps its login state lined up under the name, with Sign in and its menu
inside the row (#423: at 390 px the state wrapped to the row's start).

```sh
yv api '{"op":"account.add","engine":"codex","name":"TEST-A very long company account name 40"}' --wait '{"op":"accounts"}'
yv drive subscriptions --steps '[{"expect":"role:group:Codex TEST-A very long company account name 40","text":"Needs sign-in"},{"eval":"document.querySelector(\"[aria-label^=\\\"Codex TEST-A very long\\\"]\").scrollIntoView({ block: \"center\" }); true","equals":true},{"shot":"long-account-row"},{"eval":"(() => { const row = document.querySelector(\"[aria-label^=\\\"Codex TEST-A very long\\\"]\"), box = row.getBoundingClientRect(), name = row.querySelector(\".page-row-title\").getBoundingClientRect(), state = row.querySelector(\".page-row-detail\").getBoundingClientRect(); return Math.abs(state.left - name.left) <= 1 && state.top >= name.bottom - 1 && [...row.querySelectorAll(\"button\")].every((e) => e.getBoundingClientRect().right <= box.right) && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()","equals":true}]'
```

## Gotchas

- Remove account deletes the account's folder, login included. Sign out keeps the account and ends only its login.
- The account of a session cannot be changed after it starts.
- The account had a dropdown of its own next to the model's until 2026-12-30; it is now part of the model dropdown.
