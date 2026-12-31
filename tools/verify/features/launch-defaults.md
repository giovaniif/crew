# Launch defaults

Settings saves model/effort and host defaults for New sessions. Explicit
defaults beat last-used choices and survive reloads. Reset restores last-used
behavior. Configured offline session hosts stay selected; removed hosts fall
back. Switchy's defaults are gone: agents keep their own model (see agents).

## Setup

```sh
yv iso up
yv iso seed
yv var set remote_port "$(yv iso up --name map-launch-defaults-remote --host-name TEST-default-host | jq -r .iso.port)"
yv api '{"op":"host.add","name":"TEST-default-host","kind":"direct","url":"ws://127.0.0.1:{{remote_port}}/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-default-host","status":"connected"}]}' --save default_host='hosts[name=TEST-default-host].id'
```

## Cleanup

```sh
yv iso down
yv iso down --name map-launch-defaults-remote
```

## Recipes

### independent-defaults

Viewports: both
General starts on Last used, with no pickers to read. Always the same shows a
host and a model; each choice is kept as it is made, with no Save button, and
both Settings and New session show it after a reload. There is no Switchy row.

```sh
M_DESKTOP='[{"expect":"role:button:Model Fake Deep"}]'
M_MOBILE='[{"click":"role:button:Session setup"},{"expect":"role:button:Model Fake Deep"},{"press":"Escape"}]'
A='[{"eval":"localStorage.removeItem(\"yard.defaults.sessions\"); true"},{"reload":true},{"expect":"role:group:New sessions start with"},{"expect":{"css":".model-trigger","within":"role:region:New sessions"},"count":0},{"click":"role:button:Always the same"},{"click":{"css":".chip","within":"role:region:New sessions"}},{"expect":"css:.chip-popover","inViewport":true},{"click":{"css":".chip-popover .menu-item","hasText":"TEST-default-host"}},{"click":{"css":".model-trigger","within":"role:region:New sessions"}},{"click":"role:tab:Codex"},{"click":"role:menuitemradio:Fake Deep"},{"press":"Escape"},{"reload":true},{"expect":{"css":".chip","within":"role:region:New sessions"},"text":"TEST-default-host"},{"expect":{"css":".model-trigger","within":"role:region:New sessions"},"text":"Fake Deep"},{"expect":{"css":"[aria-pressed=true]","within":"role:group:New sessions start with"},"text":"Always the same"},{"expect":"text:Switchy","count":0},{"shot":"saved-defaults"},{"goto":"new"}]'
B='[{"expect":"role:button:TEST-default-host"},{"reload":true}]'
C='[{"expect":"role:button:TEST-default-host"},{"shot":"session-defaults"}]'
yv drive settings --viewport desktop --steps "$(jq -nc --argjson a "$A" --argjson b "$B" --argjson c "$C" --argjson m "$M_DESKTOP" '$a + $m + $b + $m + $c')"
yv drive settings --viewport mobile --steps "$(jq -nc --argjson a "$A" --argjson b "$B" --argjson c "$C" --argjson m "$M_MOBILE" '$a + $m + $b + $m + $c')"
```

### effort-menu-stays-on-screen

Viewports: both
The model dropdown opens fully on screen from the defaults row, effort
included. (The effort used to have a chip and a menu of its own, which hung
from the chip's left edge past a 390 px phone's right edge.)

```sh
yv drive settings --steps '[{"click":"role:button:Always the same"},{"click":{"css":".model-trigger","within":"role:region:New sessions"}},{"expect":"role:dialog:Model, account and effort","inViewport":true},{"expect":"role:group:Effort","inViewport":true},{"shot":"sessions-effort"},{"eval":"(() => { const r = document.querySelector(\".run-panel\").getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; })()","equals":true},{"press":"Escape"},{"click":"role:button:Last used"}]'
```

### reset-defaults

Viewports: both
Explicit defaults can be cleared.

```sh
yv drive settings --steps '[{"eval":"localStorage.setItem(\"yard.defaults.sessions\",JSON.stringify({host:\"local\",choice:{engine:\"codex\",model:\"fake-fast\",effort:\"low\"}})); true"},{"reload":true},{"click":"role:button:Last used"},{"eval":"localStorage.getItem(\"yard.defaults.sessions\")","equals":null},{"expect":{"css":".model-trigger","within":"role:region:New sessions"},"count":0},{"shot":"reset-defaults"}]'
```

### removed-default-host-keeps-the-model

Viewports: both
The saved default host was removed: New session falls back to this computer
but still starts on the saved default model and effort, as Settings shows.

```sh
yv api '{"op":"host.add","name":"TEST-removed-default","kind":"ssh","destination":"test@gone.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-removed-default"}]}' --save removed_host='hosts[name=TEST-removed-default].id'
yv api '{"op":"host.remove","hostId":"{{removed_host}}"}'
PICKS='[{"expect":"role:button:Model Fake Deep"},{"expect":"css:.model-trigger","text":"Xhigh"}]'
PRE='[{"eval":"localStorage.setItem(\"yard.defaults.sessions\",JSON.stringify({host:\"{{removed_host}}\",choice:{engine:\"codex\",model:\"fake-deep\",effort:\"xhigh\"}})); true"},{"reload":true},{"expect":{"css":".new-chips button","hasText":"iso-host"}}]'
POST='[{"shot":"new-session"},{"goto":"settings"},{"expect":{"css":".chip","within":"role:region:New sessions"},"text":"iso-host"},{"expect":{"css":".model-trigger","within":"role:region:New sessions"},"text":"Fake Deep"},{"shot":"settings"}]'
yv drive new --viewport desktop --steps "$(jq -nc --argjson pre "$PRE" --argjson picks "$PICKS" --argjson post "$POST" '$pre + $picks + $post')"
yv drive new --viewport mobile --steps "$(jq -nc --argjson pre "$PRE" --argjson picks "$PICKS" --argjson post "$POST" '$pre + [{"click":"role:button:Session setup"}] + $picks + [{"press":"Escape"}] + $post')"
```

### offline-host-skips-branch-loading

Viewports: both
A saved offline host and folder stay selected. Opening the composer waits for
the host before looking up branches and keeps the task draft available.

```sh
yv api '{"op":"host.add","name":"TEST-offline-default","kind":"ssh","destination":"test@offline.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-offline-default","status":"error"}]}' --save offline_default='hosts[name=TEST-offline-default].id'
yv drive new --steps '[{"eval":"localStorage.setItem(\"yard.host\",\"{{offline_default}}\"); localStorage.setItem(\"yard.cwd.{{offline_default}}\",\"/tmp/TEST-remembered-repo\"); true"},{"reload":true},{"expect":"role:button:TEST-offline-default"},{"expect":"role:button:TEST-remembered-repo"},{"fill":"label:Message","value":"TEST-draft for offline host"},{"expect":"role:button:Send","enabled":false},{"wait":350},{"expect":"css:.banner-error","count":0},{"shot":"new-session-offline"}]'
```

## Gotchas

- Since #290 every picker menu (host, model) is portaled to `<body>`
  through `AnchoredPopover`, so it is never inside the `New sessions` region
  whose chip opened it. Select an open menu by its own name or class
  (`role:dialog:Model, account and effort`, `.chip-popover`); only one is
  open at a time. Scoping it to the section made three recipes time out at both
  viewports until this was fixed.
- On a phone, New session keeps model and effort in the `Session setup` chip
  (#290). Recipes that read them there run one drive per viewport and open the
  chip on mobile.
