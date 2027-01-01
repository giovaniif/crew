# Layout

Crew is laid out for a desktop window: sessions sidebar, the session in
the middle, and the workspace pane (Terminal, Subagents and Processes) on the
right, hidden below 1100 px. The web version is also opened from phones over
the tailnet, so the main column must stay usable at 390 px: below 700 px the
sidebar is a drawer over the page, opened by the menu button ("Open sessions")
first in each page's bar, and closed by picking anything in it, tapping the
backdrop, or Escape.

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

### desktop-three-columns

Viewports: desktop
Sidebar, session and workspace pane are all visible at 1440 px.

```sh
yv drive 'session:{{sid_edit}}' --viewport desktop --steps '[{"expect":"role:navigation:Sessions"},{"expect":"role:heading:[edit] TEST-fix the greeting"},{"expect":"role:region:Workspace"},{"shot":"desktop"}]'
```

### the-mac-apps-sidebar-is-glass

Viewports: desktop
Only the Mac app puts a sidebar material behind the page: its shell applies the
system's sidebar material and the window is see-through, then tells the page
(`__CREW_GLASS__`) and the page adds `glass` at start. The sidebar (and
its rail when collapsed) then leaves the material to show through, while the
rest of the app paints its own colour, so it looks the same. A browser, another
platform's app, or an older shell never set the flag: the sidebar keeps the
page's colour there, exactly as before.

```sh
yv drive 'session:{{sid_echo}}' --steps '[{"eval":"document.documentElement.classList.contains(\"glass\")","equals":false},{"eval":"getComputedStyle(document.querySelector(\".sidebar\")).backgroundColor.startsWith(\"rgb(\")","equals":true},{"eval":"(document.documentElement.classList.add(\"glass\"), true)","equals":true},{"eval":"(() => { const s = getComputedStyle(document.querySelector(\".sidebar\")).backgroundColor; const m = getComputedStyle(document.querySelector(\".main\")).backgroundColor; const b = getComputedStyle(document.body).backgroundColor; return s.includes(\"/\") && s !== m && b === \"rgba(0, 0, 0, 0)\"; })()","equals":true},{"shot":"glass"},{"eval":"(document.documentElement.classList.remove(\"glass\"), getComputedStyle(document.querySelector(\".sidebar\")).backgroundColor.startsWith(\"rgb(\"))","equals":true}]'
```

### collapsed-rail-on-glass-is-bare-icons

Viewports: desktop
On the Mac's material the collapsed rail is a column of bare icons and faces,
not a stack of grey tiles: only the open page and the item under the pointer
get a fill, and that fill tints the material instead of covering it. Sections
part with a short hairline.

```sh
BARE='(() => { const items = [...document.querySelectorAll(".sidebar-rail .rail-item")]; const idle = items.filter((b) => !b.classList.contains("active") && !b.matches(":hover")); const active = document.querySelector(".sidebar-rail .rail-item.active"); const bg = getComputedStyle(active).backgroundColor; return items.length >= 8 && idle.length >= 7 && idle.every((b) => getComputedStyle(b).backgroundColor === "rgba(0, 0, 0, 0)") && bg !== "rgba(0, 0, 0, 0)" && /\/|rgba/.test(bg) && !bg.endsWith(", 1)"); })()'
HAIR='(() => { const places = getComputedStyle(document.querySelector(".sidebar-rail .rail-places")); return places.borderBottomWidth === "0px" && parseFloat(getComputedStyle(document.querySelector(".sidebar-rail .rail-places"), "::after").width) <= 24; })()'
yv drive 'session:{{sid_echo}}' --viewport desktop --steps "$(jq -nc --arg bare "$BARE" --arg hair "$HAIR" '[
  {click:"role:button:Collapse sessions sidebar"},
  {eval:"(() => { const h = document.documentElement; h.classList.add(\"glass\", \"mac-overlay\"); h.style.background = \"linear-gradient(170deg, #e7b27a, #7d8fa6 62%, #3d4651)\"; return true; })()",equals:true},
  {expect:{css:".sidebar-rail .rail-item.active[aria-label^=\"TEST-say hello\"]"},visible:true},
  {eval:$bare,equals:true},
  {eval:$hair,equals:true},
  {shot:"rail-glass"},
  {hover:{css:".sidebar-rail .rail-item[aria-label^=\"Automations\"]"}},
  {eval:"(() => { const bg = getComputedStyle(document.querySelector(\".sidebar-rail .rail-item:hover\")).backgroundColor; return bg !== \"rgba(0, 0, 0, 0)\" && !bg.endsWith(\", 1)\") && !bg.startsWith(\"rgb(\"); })()",equals:true},
  {shot:"rail-glass-hover"}]')"
```

### narrow-hides-pane

Viewports: mobile
Below 1100 px the workspace pane is hidden and the composer stays on screen.

```sh
yv drive 'session:{{sid_edit}}' --viewport mobile --steps '[{"expect":"role:region:Workspace","visible":false},{"expect":"label:Message","inViewport":true}]'
```

### mac-overlay-titlebar

Viewports: desktop
The Mac shell's overlay leaves room for the native window controls over the
sidebar and keeps the conversation header at the top. The sidebar and its
collapsed rail both provide a blank drag surface above their buttons, with
space above and below the native controls. The rail is narrower than the
controls, so with it folded it starts below them: the strip above it has the
header's colour, height and bottom line, and covers the rail's edge, so no
line crosses the controls. The header's content starts clear of them (x 80). This
recipe exercises the web layout with the class the overlay shell enables.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[
  {"expect":"css:.sidebar .titlebar-drag","visible":false},
  {"eval":"(document.documentElement.classList.add(\"glass\", \"mac-overlay\"), true)","equals":true},
  {"resize":{"width":900,"height":600}},
  {"expect":"css:.sidebar .titlebar-drag[data-tauri-drag-region]","inViewport":true},
  {"eval":"(() => { const drag = document.querySelector(\".sidebar .titlebar-drag\").getBoundingClientRect(); const heading = document.querySelector(\".sidebar-heading\").getBoundingClientRect(); return drag.top === 0 && drag.height >= 38 && heading.top >= drag.bottom && document.querySelector(\".main .bar\").getBoundingClientRect().top === 0; })()","equals":true},
  {"expect":"css:.command-button","visible":false},
  {"click":"role:button:Collapse sessions sidebar"},
  {"expect":"css:.sidebar-rail .titlebar-drag[data-tauri-drag-region]","inViewport":true},
  {"eval":"(() => { const drag = document.querySelector(\".sidebar-rail .titlebar-drag\").getBoundingClientRect(); const button = document.querySelector(\".sidebar-rail button\").getBoundingClientRect(); const bar = document.querySelector(\".main .bar\").getBoundingClientRect(); const content = [...document.querySelector(\".main .bar\").children].find((e) => e.getBoundingClientRect().width > 0).getBoundingClientRect(); return drag.top === 0 && drag.height >= 38 && button.top >= drag.bottom && bar.top === 0 && bar.left >= drag.right && content.left >= 80; })()","equals":true},
  {"eval":"(() => { const strip = document.querySelector(\".sidebar-rail .titlebar-drag\"); const s = strip.getBoundingClientRect(); const rail = document.querySelector(\".sidebar-rail\").getBoundingClientRect(); const bar = document.querySelector(\".main .bar\"); const b = bar.getBoundingClientRect(); const look = getComputedStyle(strip); return s.bottom === b.bottom && s.right === rail.right && look.backgroundColor === getComputedStyle(document.querySelector(\".main\")).backgroundColor && look.borderBottom === getComputedStyle(bar).borderBottom; })()","equals":true},
  {"resize":{"width":1440,"height":900}},
  {"eval":"(() => { const rail = document.querySelector(\".sidebar-rail\").getBoundingClientRect(); const buttons = [...document.querySelectorAll(\".sidebar-rail button\")]; return buttons.length > 5 && buttons.every(button => { const r = button.getBoundingClientRect(); return Math.abs((r.left - rail.left) - (rail.right - r.right)) <= 1; }); })()","equals":true},
  {"shot":"mac-overlay-collapsed"},
  {"click":"role:button:Expand sessions sidebar"},
  {"expect":"role:navigation:Sessions","inViewport":true},
  {"shot":"mac-overlay-expanded"}
]'
```

### panels-and-menus-move

Viewports: desktop
Folding the sidebar, hiding the workspace and opening a menu pass through
places in between, and a closed menu leaves nothing behind in the page.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"eval":"window.__places = async (label, read) => { document.querySelector(`button[aria-label=\"${label}\"]`).click(); const seen = new Set(); const t = performance.now(); while (performance.now() - t < 500) { await new Promise(requestAnimationFrame); seen.add(read()); } return seen.size > 3; }; true","equals":true},{"eval":"__places(\"Collapse sessions sidebar\", () => document.querySelector(\".main\").getBoundingClientRect().left)","equals":true},{"eval":"__places(\"Expand sessions sidebar\", () => document.querySelector(\".main\").getBoundingClientRect().left)","equals":true},{"eval":"__places(\"Collapse workspace\", () => document.querySelector(\".pane\").getBoundingClientRect().left)","equals":true},{"eval":"__places(\"Expand workspace\", () => document.querySelector(\".pane\").getBoundingClientRect().left)","equals":true},{"eval":"__places(\"Session actions\", () => getComputedStyle(document.querySelector(\"[data-anchored-panel]\") ?? document.body).opacity)","equals":true},{"press":"Escape"},{"expect":"css:[data-leaving]","count":0},{"expect":"css:[data-anchored-panel]","count":0}]'
```

### desktop-sidebars-collapse-independently

Viewports: desktop
Each sidebar can give its space to the conversation independently. The open
Workspace tab and panel widths survive a toggle. The collapse preferences
survive reloads and do not prevent opening a panel on a narrower screen.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[
  {"eval":"localStorage.setItem(\"yard.sidebarWidth\", \"296\"); localStorage.setItem(\"yard.paneWidth\", \"360\"); true"},
  {"reload":true},
  {"click":"role:button:Processes"},
  {"click":"role:button:Collapse sessions sidebar"},
  {"expect":"css:#sidebar","visible":false},
  {"expect":"role:separator:Resize the sessions sidebar","visible":false},
  {"expect":"role:region:Workspace","inViewport":true},
  {"click":"role:button:Collapse workspace"},
  {"expect":"role:region:Workspace","visible":false},
  {"expect":"role:button:Expand sessions sidebar","inViewport":true},
  {"expect":"role:button:Expand workspace","inViewport":true},
  {"eval":"document.querySelector(\".thread\").clientWidth >= innerWidth - 48","equals":true},
  {"shot":"sidebars-collapsed"},
  {"click":"role:button:Expand workspace"},
  {"expect":"css:.workspace-tabs .tab[aria-pressed=true]","text":"Processes"},
  {"expect":"css:#sidebar","visible":false},
  {"eval":"document.querySelector(\".pane\").getBoundingClientRect().width","equals":360},
  {"click":"role:button:Collapse workspace"},
  {"reload":true},
  {"expect":"css:#sidebar","visible":false},
  {"expect":"role:region:Workspace","visible":false},
  {"resize":{"width":390,"height":844}},
  {"click":"role:button:Open sessions"},
  {"click":"role:button:Close sessions"},
  {"click":{"role":"button","name":"Workspace","exact":true}},
  {"expect":"role:region:Workspace","inViewport":true},
  {"resize":{"width":1440,"height":900}},
  {"expect":"role:region:Workspace","visible":false},
  {"expect":"css:#sidebar","visible":false},
  {"click":"role:button:Expand sessions sidebar"},
  {"expect":"role:region:Workspace","visible":false},
  {"expect":"css:button[aria-label=\"Collapse sessions sidebar\"]:focus"},
  {"eval":"document.querySelector(\".sidebar\").getBoundingClientRect().width","equals":296},
  {"click":"role:button:Expand workspace"},
  {"expect":"role:region:Workspace","inViewport":true},
  {"shot":"sidebars-expanded"}
]'
```

### mobile-panels-have-close-controls

Viewports: mobile
Close buttons return to the conversation, with focus back on the panel's opener.

```sh
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[
  {"click":"role:button:Open sessions"},
  {"wait":240},
  {"expect":"role:button:Close sessions","inViewport":true},
  {"shot":"sessions-drawer-close"},
  {"click":"role:button:Close sessions"},
  {"expect":"role:navigation:Sessions","visible":false},
  {"expect":"css:button[aria-label=\"Open sessions\"]:focus"},
  {"click":{"role":"button","name":"Workspace","exact":true}},
  {"click":"role:button:Processes"},
  {"expect":"role:button:Back to conversation","inViewport":true},
  {"shot":"workspace-close"},
  {"click":"role:button:Back to conversation"},
  {"expect":"role:region:Workspace","visible":false},
  {"expect":"css:button.workspace-toggle[aria-label=\"Workspace\"]:focus"},
  {"click":{"role":"button","name":"Workspace","exact":true}},
  {"expect":"css:.workspace-tabs .tab[aria-pressed=true]","text":"Processes"}
]'
```

### mobile-main-column-usable

Viewports: mobile
At 390 px the session column must be at least 300 px wide, so prompts and
answers are readable.

```sh
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[{"eval":"Math.round(document.querySelector(\".main\").getBoundingClientRect().width) >= 300","equals":true}]'
```

### mobile-hosts-page

Viewports: mobile
At 390 px the Hosts heading and the host card's stats must be readable.

```sh
yv drive hosts --viewport mobile --steps '[{"expect":{"css":"[role=tab][aria-selected=true]"},"inViewport":true,"text":"Hosts"},{"eval":"Math.round(document.querySelector(\".page-group\").getBoundingClientRect().width) >= 300","equals":true}]'
```

### mobile-drawer-opens-and-closes

Viewports: mobile
At 390 px the sidebar starts closed. The menu button opens it on screen;
Escape closes it, a tap on the backdrop beside it closes it, and picking a
session opens that session and closes it, leaving the session the full width.

```sh
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[{"expect":"role:navigation:Sessions","visible":false},{"click":"role:button:Open sessions"},{"wait":400},{"expect":"role:navigation:Sessions","inViewport":true},{"expect":"role:button:New session","inViewport":true},{"shot":"drawer-open"},{"press":"Escape"},{"expect":"role:navigation:Sessions","visible":false},{"click":"role:button:Open sessions"},{"wait":400},{"eval":"document.elementFromPoint(370, 400).className","equals":"drawer-backdrop"},{"eval":"document.elementFromPoint(370, 400).click() ?? 1","equals":1},{"expect":"role:navigation:Sessions","visible":false},{"click":"role:button:Open sessions"},{"click":{"css":".session-row","hasText":"[edit] TEST-fix the greeting"}},{"expect":"role:heading:[edit] TEST-fix the greeting"},{"expect":"role:navigation:Sessions","visible":false},{"eval":"Math.round(document.querySelector(\".main\").getBoundingClientRect().width)","equals":390},{"shot":"session-after-pick"}]'
```

### mobile-menu-on-every-page

Viewports: mobile
The menu button is on screen on the new-session, Hosts and Automations pages too.

```sh
yv drive new --viewport mobile --steps '[{"expect":"role:button:Open sessions","inViewport":true},{"goto":"hosts"},{"expect":"role:button:Open sessions","inViewport":true},{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"expect":"role:heading:Automations"},{"expect":"role:button:Open sessions","inViewport":true}]'
```

### mobile-delete-confirm-fits-the-bar

Viewports: mobile
At 390 px, Delete… in the header's Session actions menu asks in place: on a
session with its own worktree, two answers and Keep it. The sheet stays on the
screen, each answer is on one line and big enough to touch, and Keep it goes
back without deleting anything.

```sh
yv drive 'session:{{sid_edit}}' --viewport mobile --steps '[{"click":"role:button:Session actions"},{"click":"role:menuitem:Delete…"},{"expect":"role:menuitem:Delete session"},{"expect":"role:menuitem:Delete and remove worktree"},{"eval":"(() => { const menu = document.querySelector(\".anchored-popover\").getBoundingClientRect(); return document.documentElement.scrollWidth <= document.documentElement.clientWidth && menu.right <= document.documentElement.clientWidth && menu.bottom <= document.documentElement.clientHeight && [...document.querySelectorAll(\".delete-ask button\")].every((b) => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().height >= 44); })()","equals":true},{"shot":"delete-ask"},{"click":"role:menuitem:Keep it"},{"expect":"role:menuitem:Delete…"}]'
yv state --expect '{"sessions":[{"id":"{{sid_edit}}"}]}'
```

### mobile-delete-confirm-fits-the-bar-without-worktree

Viewports: mobile
A session without its own worktree has one answer, Delete session. A long title
does not push anything off the screen (#214).

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","text":"TEST-a long first prompt that becomes the title of this session and keeps going"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save long_title=sessionId
yv drive 'session:{{long_title}}' --viewport mobile --steps '[{"click":"role:button:Session actions"},{"click":"role:menuitem:Delete…"},{"expect":"role:menuitem:Delete session"},{"expect":"role:menuitem:Delete and remove worktree","count":0},{"eval":"document.documentElement.scrollWidth <= document.documentElement.clientWidth","equals":true},{"shot":"delete-ask-no-worktree"}]'
yv state --expect '{"sessions":[{"id":"{{long_title}}"}]}'
```

### mobile-delete-ask-keeps-the-title

Viewports: mobile
At 390 px the ask is a sheet, so the header keeps the title whole and you see
which session you are deleting (#516: it shrank to "TES…"). Escape closes the
ask, and nothing was deleted. It works in the plain
folder: a turn still going in `{{repo}}` (from the recipe above) would
refuse a second session there.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{plain}}","text":"TEST-remove the old one"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save delete_ask=sessionId
yv drive 'session:{{delete_ask}}' --viewport mobile --steps '[{"expect":"role:button:Workspace","inViewport":true},{"expect":"role:button:Session actions","inViewport":true},{"click":"role:button:Session actions"},{"click":"role:menuitem:Delete…"},{"expect":"role:menuitem:Delete session"},{"eval":"(() => { const h = document.querySelector(\".main header.bar h1\"); return h.scrollWidth <= h.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()","equals":true},{"shot":"delete-ask-title"},{"press":"Escape"},{"expect":"role:menuitem:Delete session","count":0}]'
yv state --expect '{"sessions":[{"id":"{{delete_ask}}"}]}'
```

### enter-twice-on-delete-keeps-it

Viewports: both
The ask names the session and puts the focus on Keep it, so pressing Enter
twice on Delete… deletes nothing.

```sh
yv drive 'session:{{sid_edit}}' --steps '[{"click":"role:button:Session actions"},{"click":"role:menuitem:Delete…"},{"expect":"css:.delete-ask","text":"TEST-fix the greeting"},{"eval":"document.activeElement.textContent.trim()","equals":"Keep it"},{"shot":"keep-it"},{"press":"Enter"},{"expect":"role:menuitem:Delete…"}]'
yv state --expect '{"sessions":[{"id":"{{sid_edit}}"}]}'
```

### escape-closes-the-workspace-over-the-conversation

Viewports: mobile
Where the workspace covers the conversation, Escape goes back to it. A
terminal or a field with the focus keeps the key.

```sh
yv drive 'session:{{sid_edit}}' --viewport mobile --steps '[{"click":"role:button:Workspace"},{"expect":"css:.session.workspace-open"},{"wait":500},{"eval":"(() => { document.activeElement.blur(); return true; })()"},{"press":"Escape"},{"expect":"css:.session.workspace-open","count":0},{"expect":"label:Message"}]'
```

### double-click-on-delete-only-asks

A double click on Delete leaves the ask up and deletes nothing. The first
click on Delete… asks "Delete session" (and, in its own worktree, "Delete and
remove worktree"); the second lands where the pointer is, on the
ask it just opened. It used to answer it: a double click deleted the session,
and in a worktree session it hit "Delete and remove worktree" (#519). The
eval sends what a browser sends for a double click: two mousedown, mouseup,
click runs at the same point, the second with `detail: 2`, a task apart so
React has drawn the ask in between. A separate click on the ask (`detail` 1),
however soon, is an answer: `worktrees/delete-removes-clean-worktree` clicks
the choice right away and must still delete.
On a phone the ask puts "Keep it" where Delete… was, so that button ignores
the second click too; a click of its own closes the ask.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{plain}}","text":"TEST-keep me after a double click"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save dbl_plain=sessionId
yv drive 'session:{{dbl_plain}}' --steps '[{"click": "role:button:Session actions"}, {"wait": 400}, {"expect": "role:menuitem:Delete…"}, {"eval": "(async () => { const b = [...document.querySelectorAll(\".anchored-popover button\")].find((x) => x.textContent.trim() === \"Delete…\"); const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const click = (el, detail) => { for (const type of [\"mousedown\", \"mouseup\", \"click\"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0, clientX: x, clientY: y, detail })); }; click(b, 1); await new Promise((res) => setTimeout(res, 0)); const second = document.elementFromPoint(x, y).closest(\"button\"); const label = second ? second.textContent.trim() : \"none\"; second && click(second, 2); await new Promise((res) => setTimeout(res, 800)); return \"second click hit: \" + label; })()"}, {"expect": {"css": ".delete-ask"}}, {"shot": "double-click-delete"}, {"eval": "(() => { const b = [...document.querySelectorAll(\".delete-ask button\")].find((x) => x.textContent.trim() === \"Keep it\"); b.dispatchEvent(new MouseEvent(\"click\", { bubbles: true, cancelable: true, view: window, detail: 2 })); return \"sent\"; })()", "equals": "sent"}, {"wait": 300}, {"expect": {"css": ".delete-ask"}}, {"click": "role:menuitem:Keep it"}, {"expect": {"css": ".delete-ask"}, "count": 0}]'
yv state --expect '{"sessions":[{"id":"{{dbl_plain}}"}]}'
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"text":"TEST-keep my worktree after a double click"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save dbl_wt=sessionId
yv drive 'session:{{dbl_wt}}' --steps '[{"click": "role:button:Session actions"}, {"wait": 400}, {"expect": "role:menuitem:Delete…"}, {"eval": "(async () => { const b = [...document.querySelectorAll(\".anchored-popover button\")].find((x) => x.textContent.trim() === \"Delete…\"); const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const click = (el, detail) => { for (const type of [\"mousedown\", \"mouseup\", \"click\"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0, clientX: x, clientY: y, detail })); }; click(b, 1); await new Promise((res) => setTimeout(res, 0)); const second = document.elementFromPoint(x, y).closest(\"button\"); const label = second ? second.textContent.trim() : \"none\"; second && click(second, 2); await new Promise((res) => setTimeout(res, 800)); return \"second click hit: \" + label; })()"}, {"expect": {"css": ".delete-ask"}}, {"shot": "double-click-delete"}]'
yv state --expect '{"sessions":[{"id":"{{dbl_wt}}"}]}'
```

### send-stays-at-the-right

At 390 px the reply box's tools (attach, dictate, voice mode, model, permission)
fill the row, so Send moves to a second line. It stays at the right edge of
the box there, where it sits on one line and on the New session box.

```sh
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[{"expect":"label:Message"},{"eval":"(() => { const row = document.querySelector(\".composer-row\").getBoundingClientRect(); const send = document.querySelector(\".composer-row .send\").getBoundingClientRect(); return Math.round(row.right - send.right); })()","equals":0},{"shot":"reply-send"}]'
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"expect":"label:Message"},{"eval":"(() => { const row = document.querySelector(\".composer-row\").getBoundingClientRect(); const send = document.querySelector(\".composer-row .send\").getBoundingClientRect(); return Math.round(row.right - send.right); })()","equals":0}]'
yv drive new --steps '[{"expect":"label:Message"},{"eval":"(() => { const row = document.querySelector(\".composer-row\").getBoundingClientRect(); const send = document.querySelector(\".composer-row .send\").getBoundingClientRect(); return Math.round(row.right - send.right); })()","equals":0}]'
```

### new-session-send-shares-controls-row

Viewports: desktop
Send stays next to the composer controls as the New session box narrows.

```sh
yv drive new --viewport desktop --steps '[{"expect":"label:Message"},{"expect":"role:button:Send"},{"eval":"(async () => { const inner = document.querySelector(\".new-inner\"); const row = inner.querySelector(\".composer-row\"); const send = row.querySelector(\".send\"); for (let width = 300; width <= 580; width += 2) { inner.style.maxWidth = width + \"px\"; await new Promise(requestAnimationFrame); const lastControl = Math.max(...[...row.querySelectorAll(\"button:not(.send)\")].filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect().bottom)); if (send.getBoundingClientRect().top >= lastControl) return {width}; } return true; })()","equals":true},{"shot":"composer-controls"}]'
```

### desktop-sidebar-is-a-column

Viewports: desktop
At 1440 px nothing changes: no menu button, and the sidebar is a 248 px column
beside the session, not a drawer.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"expect":"role:button:Open sessions","visible":false},{"expect":"role:navigation:Sessions","inViewport":true},{"eval":"[Math.round(document.querySelector(\".sidebar\").getBoundingClientRect().width), getComputedStyle(document.querySelector(\".sidebar\")).position, Math.round(document.querySelector(\".main\").getBoundingClientRect().left)]","equals":[248,"static",248]}]'
```

### workspace-tabs-fit-minimum-width

Viewports: desktop
At the minimum 300 px pane width, the header stays one row tall, its labels
stay on one line, and every control stays inside the pane. Both views
are directly selectable.

```sh
yv drive 'session:{{sid_edit}}' --viewport desktop --steps '[{"eval":"localStorage.setItem(\"yard.paneWidth\",\"300\") ?? true"},{"reload":true},{"expect":"role:region:Workspace"},{"shot":"minimum-pane"},{"eval":"(() => { const bar=document.querySelector(\".pane .tabs\").getBoundingClientRect(); const buttons=[...document.querySelectorAll(\".pane .tabs button\")].filter(b=>b.getClientRects().length); return Math.round(bar.height)===56 && buttons.every(b=>{const box=b.getBoundingClientRect();const r=document.createRange();r.selectNodeContents(b.querySelector(\".tab-label\")??b);return new Set([...r.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top))).size<=1 && box.left>=bar.left && box.right<=bar.right && box.bottom<=bar.bottom;}); })()","equals":true},{"expect":"role:button:Terminal","inViewport":true},{"expect":"role:button:Subagents","inViewport":true},{"expect":"role:button:Processes","inViewport":true},{"click":"role:button:Processes"},{"expect":"role:button:Refresh processes","inViewport":true}]'
```

### workspace-tabs-fit-tunnels-and-computer

Viewports: mobile
With dev-server tunnels on, an open file and the Computer tab join four others.
At every width a phone or a narrow pane has, and whichever tab is open, each tab
and its close button stay whole, apart from the others and inside the bar. The
same goes once the file is closed. The screen's connection is a stand-in that
never answers, so no desktop starts.

```sh
export YV_ISO=map-layout-tunnels
yv iso down --name map-layout-tunnels >/dev/null 2>&1 || true
yv iso up --name map-layout-tunnels --env 'YARD_PREVIEW_URL=http://crew-{port}.localhost,YARD_ALLOW_ORIGIN=http://crew.localhost' >/dev/null
yv iso seed --name map-layout-tunnels >/dev/null
printf 'org,domain\n1,example.com\n' > "$(v plain)/TEST-notes.csv"
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{plain}}","text":"TEST-tabs [TEST notes](TEST-notes.csv)"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save tabs_sid=sessionId
yv drive 'session:{{tabs_sid}}' --viewport mobile --steps '[{"eval": "(() => { const Real = window.WebSocket; class Screen extends EventTarget { constructor(url) { super(); this.url = String(url); this.readyState = 0; this.binaryType = \"arraybuffer\"; this.protocol = \"\"; this.onopen = this.onmessage = this.onerror = this.onclose = null; } send() {} close() { this.readyState = 3; const gone = new CloseEvent(\"close\", { code: 1000 }); setTimeout(() => { this.onclose?.(gone); this.dispatchEvent(gone); }, 0); } } window.WebSocket = new Proxy(Real, { construct: (target, args) => String(args[0]).includes(\"/computer/screen\") ? new Screen(args[0]) : new target(...args) }); return true; })()"}, {"resize": {"width": 700, "height": 844}}, {"click": {"css": ".prose button.file-link", "hasText": "TEST notes"}}, {"expect": "role:button:Close TEST-notes.csv"}, {"expect": "role:button:Tunnels"}, {"click": "role:button:Back to conversation"}, {"click": "role:button:Session actions"}, {"click": "role:menuitem:Computer"}, {"expect": "role:button:Close computer tab"}, {"eval": "(async () => { const pane = document.querySelector(\".pane\"); const bad = []; const tabs = [...pane.querySelectorAll(\".workspace-tabs [aria-pressed]\")].map(b => b.getAttribute(\"aria-label\")); for (const tab of tabs) { pane.querySelector(`.workspace-tabs [aria-label=\"${tab}\"]`).click(); for (const width of [320, 344, 360, 375, 390, 412, 430, 480, 560, 600, 640, 700]) { pane.style.width = width + \"px\"; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const bar = pane.querySelector(\".workspace-tabs\"); const edge = bar.getBoundingClientRect(); const boxes = [...bar.querySelectorAll(\"button\")].map(b => ({ name: b.getAttribute(\"aria-label\"), box: b.getBoundingClientRect() })).sort((a, b) => a.box.left - b.box.left); boxes.forEach(({ name, box }, i) => { if (box.width < 20 || box.left < edge.left || box.right > edge.right || (i && box.left < boxes[i - 1].box.right - 1)) bad.push(`${tab} open, ${width}: ${name}`); }); } } pane.style.width = \"\"; return bad; })()", "equals": []}, {"click": "role:button:Close TEST-notes.csv"}, {"expect": "role:button:Close TEST-notes.csv", "count": 0}, {"eval": "(async () => { const pane = document.querySelector(\".pane\"); const bad = []; const tabs = [...pane.querySelectorAll(\".workspace-tabs [aria-pressed]\")].map(b => b.getAttribute(\"aria-label\")); for (const tab of tabs) { pane.querySelector(`.workspace-tabs [aria-label=\"${tab}\"]`).click(); for (const width of [320, 344, 360, 375, 390, 412, 430, 480, 560, 600, 640, 700]) { pane.style.width = width + \"px\"; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const bar = pane.querySelector(\".workspace-tabs\"); const edge = bar.getBoundingClientRect(); const boxes = [...bar.querySelectorAll(\"button\")].map(b => ({ name: b.getAttribute(\"aria-label\"), box: b.getBoundingClientRect() })).sort((a, b) => a.box.left - b.box.left); boxes.forEach(({ name, box }, i) => { if (box.width < 20 || box.left < edge.left || box.right > edge.right || (i && box.left < boxes[i - 1].box.right - 1)) bad.push(`${tab} open, ${width}: ${name}`); }); } } pane.style.width = \"\"; return bad; })()", "equals": []}, {"resize": {"width": 390, "height": 844}}, {"click": "role:button:Close computer tab"}, {"expect": "role:button:Close computer tab", "count": 0}, {"click": "role:button:Tunnels"}, {"expect": "css:.workspace-tabs [aria-pressed=true]", "text": "Tunnels"}, {"shot": "tunnels-tab"}]'
yv iso down --name map-layout-tunnels
```

## Gotchas

- Below 700 px the sidebar is a closed drawer, so a recipe that clicks or reads something in it at mobile opens it first (`{"click":"role:button:Open sessions"}`); `yv drive`'s routes do that themselves. At both viewports with one step list, split the recipe per viewport: the menu button is hidden on desktop.
- On desktop, `yv drive`'s routes and `goto` steps reach a page by clicking the sidebar, and they do not expand a collapsed one: after `{"click":"role:button:Collapse sessions sidebar"}` a `goto` times out (`goto hosts` waited 30 s, 2026-11-20). Expand it first (`{"click":"role:button:Expand sessions sidebar"}`), or change pages with `{"eval":"(location.hash=\"#/hosts\", true)"}`. The collapse is kept in `localStorage` (`yard.sidebarCollapsed`), so a recipe that collapses it expands it again before it ends.
- Fixed 2026-11-16 (#8): there was no layout below ~700 px; the 248 px sidebar left the session column about 140 px wide at 390 px.
- The sidebar and drawer toggles move focus in a `requestAnimationFrame` after the click. An `eval` of `document.activeElement` straight after a step that is already satisfied (such as `{"expect":"role:region:Workspace","visible":false}` while it is hidden) can run before that frame. `desktop-sidebars-collapse-independently` failed 2 of 3 map runs that way on 2026-11-21, and `mobile-panels-have-close-controls` once (`activeElement` was not yet the button), while focus did land in every probe. Wait for focus instead: `{"expect":"css:button[aria-label=\"…\"]:focus"}`.
- The branch is on its own line under the title since 2026-12-24, so at 390 px it is no longer squeezed to "ya…" by the buttons (#249). `mobile-delete-ask-keeps-the-title` checks the title.
