# Hosts

The Hosts tab of Settings has one card per host: connection state, CPU, memory and disk against their totals, past overloads, the bottom bar switch and a menu to update Crew there or remove the host. A host that is down says why and what to do. Remotes are added over SSH or by their https address; their sessions join the same sidebar.

## Setup

```sh
yv iso up
yv iso seed
yv var set remote_port "$(yv iso up --name map-hosts-remote --host-name TEST-remote | jq -r .iso.port)"
yv var set remote_work "$(yv var get work --iso map-hosts-remote | jq -er .value)"
```

## Cleanup

```sh
yv iso down --name map-hosts-remote
# Recipes that fail stop before their own teardown; a remote left up breaks the next run.
yv iso down --name map-hosts-signin
yv iso down --name map-hosts-nomem
yv iso down
```

## Recipes

### hosts-page

Viewports: both
The Hosts tab shows each host as one card: its name, its state, CPU, memory and
disk against their totals, how often it was overloaded and whether the bottom
bar shows it. Sign-ins are on the Accounts tab, not repeated here.

```sh
yv drive 'hosts' --steps '[{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Hosts"},{"expect":"role:region:iso-host","text":"This machine"},{"expect":"role:region:iso-host","text":"Healthy"},{"expect":{"role":"progressbar","name":"CPU","within":"role:region:iso-host"}},{"expect":{"role":"progressbar","name":"Memory","within":"role:region:iso-host"}},{"expect":{"role":"progressbar","name":"Disk","within":"role:region:iso-host"}},{"expect":"role:region:iso-host","text":"None in 7 days"},{"expect":"role:button:More for iso-host","count":0},{"shot":"hosts"},{"click":"role:tab:Accounts"},{"expect":"role:group:Claude Code Default","text":"me@example.com"},{"expect":"role:group:Codex Default","text":"me@example.com"}]'
```

### empty-state-tile

With no remote host, the tab says what adding one gives. Add host opens a
dialog; Cancel, Escape and Close leave everything as it was.

```sh
yv drive 'hosts' --steps '[{"expect":"css:.page-note","text":"Add a server or another computer to run sessions there too"},{"click":"role:button:Add host"},{"expect":"role:dialog:Add a host","inViewport":true},{"expect":"css:.dialog .btn-primary","enabled":false},{"shot":"add-host"},{"click":"role:button:Cancel"},{"expect":"role:dialog:Add a host","count":0},{"click":"role:button:Add host"},{"press":"Escape"},{"expect":"role:dialog:Add a host","count":0},{"click":"role:button:Add host"},{"click":"role:button:Close"},{"expect":"role:dialog:Add a host","count":0}]'
```

### host-says-when-new-sessions-wait

Viewports: both
Under Overloads each host says when a new session waits instead of starting.
The page no longer repeats the session list: the sidebar has it, and a host
under pressure names its three heaviest sessions (see pressure).

```sh
yv drive 'hosts' --steps '[{"expect":"role:region:iso-host","text":"New sessions wait while CPU is"},{"expect":{"css":".main .page","hasText":"TEST-hello from Claude"},"count":0}]'
```

### add-direct-host

A direct host connects; its card and sidebar row appear.

```sh
yv api '{"op":"host.add","name":"TEST-remote","kind":"direct","url":"ws://127.0.0.1:{{remote_port}}/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-remote","status":"connected"}]}' --save remote_id='hosts[name=TEST-remote].id'
yv drive hosts --viewport desktop --steps '[{"expect":"role:region:TEST-remote"},{"expect":{"css":".host-status-chip","hasText":"TEST-remote"}}]'
```

### connected-host-names-its-route

Viewports: both
A connected host says how it is reached and how far away it is; this machine
says neither. An SSH host that is down shows no route. The move from SSH to a
host's own address, and back, needs a certificate and runs in
`apps/daemon/tests/direct_route.rs`.

```sh
yv drive hosts --steps '[{"expect":"role:region:TEST-remote","text":"Direct"},{"wait":4000},{"expect":"role:region:TEST-remote","text":" ms"},{"expect":"role:region:iso-host","text":"This machine"},{"eval":"/Direct|Over SSH/.test([...document.querySelectorAll(\"section\")].find((h) => h.textContent.includes(\"This machine\")).textContent)","equals":false},{"shot":"route"}]'
yv api '{"op":"host.add","name":"TEST-down-ssh","kind":"ssh","destination":"test@down-ssh.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-down-ssh","status":"error"}]}' --save down_id='hosts[name=TEST-down-ssh].id'
yv drive hosts --steps '[{"expect":"role:region:TEST-down-ssh","text":"Offline"},{"expect":{"css":"section","hasText":"Over SSH"},"count":0}]'
yv api '{"op":"host.remove","hostId":"{{down_id}}"}' --wait '{"op":"hosts"}'
```

### add-host-by-address

Viewports: both
Add host takes an https address in the same field as an SSH destination: the
machine's name comes from it and the SSH port goes away. A plain http address
is refused and the form keeps what was typed.

```sh
yv drive hosts --viewport mobile --steps '[{"click":"role:button:Add host"},{"click":{"role":"button","name":"Options","exact":true}},{"expect":"label:Remote port"},{"fill":"label:SSH destination or https address","value":"https://TEST-box.example.ts.net"},{"expect":{"css":".dialog .btn-primary"},"text":"Add test-box"},{"expect":"label:Remote port","count":0},{"shot":"address"}]'
yv drive hosts --viewport desktop --allow-errors --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"http://TEST-plain.invalid"},{"click":"role:button:Add test-plain"},{"expect":"css:.dialog [role=alert]","text":"starts with https://"},{"expect":"css:.banner-error","count":0},{"expect":"label:SSH destination or https address","value":"http://TEST-plain.invalid"},{"shot":"refused-http"}]'
yv api '{"op":"host.add","name":"TEST-address","kind":"direct","url":"https://TEST-box.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-address","status":"error"}]}' --save address_id='hosts[name=TEST-address].id'
yv drive hosts --steps '[{"expect":"role:region:TEST-address","text":"reach Crew at TEST-box.invalid"},{"shot":"address-down"}]'
yv api '{"op":"host.remove","hostId":"{{address_id}}"}' --wait '{"op":"hosts"}'
```

### remote-session

A session created on the remote runs there and shows in the hub's sidebar.

```sh
yv api '{"op":"session.create","host":"{{remote_id}}","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{remote_work}}","text":"TEST-on the remote"}' --wait '{"op":"created"}' --save rsid=sessionId
yv drive 'session:{{rsid}}' --steps '[{"expect":"css:.thread","text":"Echo: TEST-on the remote"}]'
yv state --iso map-hosts-remote --expect '{"sessions":[{"title":"TEST-on the remote","status":"idle"}]}'
```

### hosts-grid

Viewports: both
Every host card has the same width, one under the other, and its meters stay
inside it. Opening a host from its chip in the bottom bar scrolls to its card.

```sh
yv api '{"op":"host.add","name":"TEST-grid","kind":"direct","url":"ws://127.0.0.1:{{remote_port}}/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-grid","status":"connected"}]}' --save grid_id='hosts[name=TEST-grid].id'
yv drive 'hosts' --steps '[{"expect":"role:region:TEST-grid","text":"Healthy"},{"eval":"(() => { const rows=[...document.querySelectorAll(\".page-group\")]; const a=rows[0].getBoundingClientRect(), b=rows.at(-1).getBoundingClientRect(); return b.top>=a.bottom && Math.round(a.width)===Math.round(b.width) && [...document.querySelectorAll(\".host-meter\")].every((m) => m.getBoundingClientRect().right <= a.right); })()","equals":true},{"eval":"document.documentElement.scrollWidth <= document.documentElement.clientWidth","equals":true},{"shot":"two-hosts"}]'
yv api '{"op":"host.remove","hostId":"{{grid_id}}"}' --wait '{"op":"hosts"}'
```

### selecting-a-host-shows-its-details

Viewports: both
Opening the Hosts tab for one host (`#/hosts?host=<id>`, as its bottom bar chip and
the pressure banner do) brings that host's card into view, however many hosts
come before it.

```sh
for n in 1 2 3; do yv api '{"op":"host.add","name":"TEST-before-'"$n"'","kind":"ssh","destination":"test@before-'"$n"'.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-before-'"$n"'"}]}' --save before_$n='hosts[name=TEST-before-'"$n"'].id'; done
yv api '{"op":"host.add","name":"TEST-reveal","kind":"direct","url":"ws://127.0.0.1:{{remote_port}}/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-reveal","status":"connected"}]}' --save reveal_id='hosts[name=TEST-reveal].id'
yv drive settings --steps '[{"click":{"css":".host-status-chip","hasText":"TEST-reveal"}},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Hosts"},{"wait":500},{"expect":"role:heading:TEST-reveal","inViewport":true},{"shot":"revealed-host"}]'
for n in 1 2 3; do yv api '{"op":"host.remove","hostId":"{{before_'"$n"'}}"}' --wait '{"op":"hosts"}'; done
yv api '{"op":"host.remove","hostId":"{{reveal_id}}"}' --wait '{"op":"hosts"}'
```

### ssh-host-unreachable

An SSH host that cannot be reached reports an error instead of hanging.

```sh
yv api '{"op":"host.add","name":"TEST-ssh","kind":"ssh","destination":"test@unreachable.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-ssh","status":"error"}]}' --timeout 30000
yv drive hosts --viewport desktop --steps '[{"expect":"role:region:TEST-ssh","text":"Offline"},{"expect":"role:button:More for TEST-ssh"}]'
```

### remove-host

Viewports: desktop
The host's menu asks for a second click to remove it, and it stays gone after a
reload.

```sh
yv api '{"op":"host.add","name":"TEST-gone","kind":"ssh","destination":"test@gone.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-gone"}]}'
yv drive 'hosts' --viewport desktop --steps '[{"click":"role:button:More for TEST-gone"},{"expect":"css:[role=menuitem][title=\"Its sessions keep running there\"]"},{"click":"role:menuitem:Remove host"},{"click":"role:menuitem:Click again to remove"},{"expect":"role:region:TEST-gone","count":0},{"reload":true},{"expect":"role:region:TEST-gone","count":0}]'
```

### double-click-on-remove-host-only-asks

Viewports: both
A double click on Remove host leaves "Click again to remove" up and keeps the
host. The ask takes the button's own place, so the second click of a double
click lands on it; it used to answer it and the host went at once (#522, like
#519 for a session's Delete). The eval sends what a browser sends for a double
click: two mousedown, mouseup, click runs at the same point, the second with
`detail: 2`. A separate second click still removes (`remove-host` above).

```sh
yv api '{"op":"host.add","name":"TEST-dbl-host","kind":"ssh","destination":"test@dbl-host.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-dbl-host"}]}'
yv drive 'hosts' --steps '[{"click":"role:button:More for TEST-dbl-host"},{"expect":"role:menuitem:Remove host"},{"eval":"(async () => { const b = [...document.querySelectorAll(\"[role=menuitem]\")].find((x) => x.textContent.trim() === \"Remove host\"); b.scrollIntoView({ block: \"center\" }); const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const click = (el, detail) => { for (const type of [\"mousedown\", \"mouseup\", \"click\"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0, clientX: x, clientY: y, detail })); }; click(b, 1); await new Promise((res) => setTimeout(res, 0)); const second = document.elementFromPoint(x, y).closest(\"button\"); const label = second ? second.textContent.trim() : \"none\"; second && click(second, 2); await new Promise((res) => setTimeout(res, 800)); return \"second click hit: \" + label; })()"},{"expect":"role:region:TEST-dbl-host"},{"expect":"role:menuitem:Click again to remove"},{"shot":"double-click-remove-host"},{"reload":true},{"expect":"role:region:TEST-dbl-host"}]'
```

### phone-menu-stays-when-the-page-moves

Viewports: mobile
On a phone a host's More menu is a sheet at the bottom of the screen, so the
page moving behind it (a host going offline adds rows above) leaves it open.
On a desktop the menu hangs from its button and closes when the button moves.

```sh
yv drive hosts --viewport mobile --steps '[{"click":"role:button:More for TEST-dbl-host"},{"expect":"role:menuitem:Remove host"},{"eval":"(async () => { const box = [...document.querySelectorAll(\"*\")].find((e) => e.contains(document.querySelector(\".page-rows\")) && e.scrollHeight > e.clientHeight + 80 && getComputedStyle(e).overflowY === \"auto\"); const from = box.scrollTop; box.scrollTop = from > 60 ? from - 60 : from + 60; await new Promise((res) => setTimeout(res, 300)); return box.scrollTop !== from; })()","equals":true},{"expect":"role:menuitem:Remove host","inViewport":true},{"shot":"menu-stays"}]'
```

### refused-add-keeps-the-form

Viewports: desktop
A value yardd refuses (remote port 99999) shows the error and keeps the form
with what was typed; fixing the field and adding again closes it once the host
appears.

```sh
yv drive hosts --viewport desktop --allow-errors --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@TEST-devbox"},{"click":{"role":"button","name":"Options","exact":true}},{"fill":"label:Remote port","value":"99999"},{"click":"role:button:Add TEST-devbox"},{"expect":"css:.dialog [role=alert]","text":"remote port must be a number"},{"expect":"css:.banner-error","count":0},{"expect":"label:SSH destination or https address","value":"test@TEST-devbox"},{"expect":"label:Remote port","value":"99999"},{"shot":"refused"},{"fill":"label:Remote port","value":"2222"},{"click":"role:button:Add TEST-devbox"},{"expect":"role:region:TEST-devbox"},{"expect":"role:dialog:Add a host","count":0},{"shot":"added"}]'
```

### local-name-right-after-start

Viewports: desktop
Right after yardd starts, before its first stats sample (about 3 s), the
local host already shows its own name (`iso-host`, from YARD_HOST_NAME), not
"This Mac", in the sidebar's host row and the new-session host picker. The
daemon test `the_snapshot_names_this_machine_before_its_first_stats_sample`
pins the snapshot field without the timing.

```sh
yv iso restart
yv drive new --viewport desktop --steps '[{"expect":{"css":".host-status-chip .host-name","hasText":"iso-host"}},{"expect":{"css":".main button","hasText":"iso-host"}},{"expect":{"css":".host-status-chip .host-name","hasText":"This Mac"},"count":0}]'
```

### no-memory-limit-says-load-only

Viewports: both
When the memory limit is disabled the host explains the load rule alone.

```sh
yv iso up --name map-hosts-nomem --env YARD_MIN_FREE_GB=0 >/dev/null
yv drive 'hosts' --iso map-hosts-nomem --steps '[{"expect":"role:region:iso-host","text":"New sessions wait while CPU is"},{"expect":{"css":".page-row-detail","hasText":"GB of memory is free"},"count":0},{"shot":"load-only"}]'
yv iso down --name map-hosts-nomem
```

### ip-destination-keeps-the-whole-address

Viewports: both
An SSH destination that is an IP address names the host by the whole address,
not its first part: `test@100.64.0.7` offers "Add 100.64.0.7" and saves that
name, and a second host on the same tailnet (`test@100.64.0.8`) is added too,
not refused as "a host named 100 already exists". A host name still gives its
first label (`TEST-devbox` in refused-add-keeps-the-form).

```sh
yv drive hosts --viewport mobile --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@100.64.0.9"},{"expect":{"css":".dialog .btn-primary"},"text":"Add 100.64.0.9"},{"shot":"ip-label"}]'
yv drive hosts --viewport desktop --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@100.64.0.7"},{"click":"role:button:Add 100.64.0.7"},{"expect":"role:region:100.64.0.7"},{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@100.64.0.8"},{"click":"role:button:Add 100.64.0.8"},{"expect":"role:region:100.64.0.8"},{"expect":{"css":".host-status-chip","hasText":"100.64.0.8"}},{"expect":"css:.banner-error","count":0},{"shot":"two-ip-hosts"}]'
```

### long-name-fits-the-add-button

Viewports: both
A long host name keeps the Add button on one line inside the card, with
Cancel beside it: on a phone the label ends in an ellipsis, and the button's
accessible name stays whole. A Tailscale IPv6 destination names the host by
the whole 39-character address; at 390 px that label wrapped inside the 32 px
button, its second line cut off, and Cancel and Options dropped to their own
line. A custom name at the 40-character limit (Options → Name) with no spaces
ran past the card. On desktop the label still shows the whole name.

```sh
yv drive hosts --viewport mobile --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@fd7a:115c:a1e0:ab12:4843:cd96:6263:d71c"},{"expect":"role:button:Add fd7a:115c:a1e0:ab12:4843:cd96:6263:d71c"},{"eval":"(() => { const card = document.querySelector(\".dialog\").getBoundingClientRect(); const b = document.querySelector(\".dialog .btn-primary\"); const r = b.getBoundingClientRect(); const cancel = [...document.querySelectorAll(\".dialog button\")].find(x => x.textContent.trim() === \"Cancel\").getBoundingClientRect(); return b.scrollHeight <= b.clientHeight + 1 && r.right <= card.right && cancel.right <= card.right && Math.abs(cancel.top - r.top) < 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()","equals":true},{"shot":"ipv6-label"},{"click":{"role":"button","name":"Options","exact":true}},{"fill":{"css":"input[aria-label=Name]"},"value":"TEST-a-long-host-name-without-any-spaces"},{"eval":"(() => { const card = document.querySelector(\".dialog\").getBoundingClientRect(); const b = document.querySelector(\".dialog .btn-primary\"); const r = b.getBoundingClientRect(); const cancel = [...document.querySelectorAll(\".dialog button\")].find(x => x.textContent.trim() === \"Cancel\").getBoundingClientRect(); return b.scrollHeight <= b.clientHeight + 1 && r.right <= card.right && cancel.right <= card.right && Math.abs(cancel.top - r.top) < 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()","equals":true},{"shot":"long-name-label"},{"click":"role:button:Add TEST-a-long-host-name-without-any-spaces"},{"expect":"role:region:TEST-a-long-host-name-without-any-spaces"}]'
yv drive hosts --viewport desktop --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@fd7a:115c:a1e0:ab12:4843:cd96:6263:d71c"},{"eval":"(() => { const b = document.querySelector(\".dialog .btn-primary\"); return b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight + 1; })()","equals":true},{"shot":"ipv6-label-whole"},{"click":"role:button:Add fd7a:115c:a1e0:ab12:4843:cd96:6263:d71c"},{"expect":"role:region:fd7a:115c:a1e0:ab12:4843:cd96:6263:d71c"}]'
```

### long-derived-name-asks-for-a-shorter-one

Viewports: both
An SSH destination whose first DNS label is over 40 characters (a label may
be up to 63) derives a name yardd refuses. The form says so before sending:
Options opens with the Name field and "Use 40 characters or fewer." under it,
and Add stays disabled (also on Enter), so no "the host name must be at most
40 plain characters" banner pointing at a field the user could not see. A
shorter name under Options adds the host. One drive per viewport: both share
the daemon, so each adds its own name.

```sh
yv drive hosts --viewport mobile --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@build-machine-with-a-really-long-hostname-for-testing.tail914724.ts.net"},{"expect":{"css":"input[aria-label=Name]"},"visible":true},{"expect":"css:.dialog","text":"Use 40 characters or fewer."},{"expect":{"css":".dialog .btn-primary"},"enabled":false},{"press":"Enter"},{"wait":500},{"expect":"css:.banner-error","count":0},{"shot":"too-long"},{"fill":{"css":"input[aria-label=Name]"},"value":"TEST-build-phone"},{"expect":{"css":".dialog","hasText":"Use 40 characters or fewer."},"count":0},{"click":"role:button:Add TEST-build-phone"},{"expect":"role:region:TEST-build-phone"},{"expect":"css:.banner-error","count":0},{"shot":"added"}]'
yv drive hosts --viewport desktop --steps '[{"click":"role:button:Add host"},{"fill":"label:SSH destination or https address","value":"test@build-machine-with-a-really-long-hostname-for-testing.tail914724.ts.net"},{"expect":{"css":"input[aria-label=Name]"},"visible":true},{"expect":"css:.dialog","text":"Use 40 characters or fewer."},{"expect":{"css":".dialog .btn-primary"},"enabled":false},{"press":"Enter"},{"wait":500},{"expect":"css:.banner-error","count":0},{"shot":"too-long"},{"fill":{"css":"input[aria-label=Name]"},"value":"TEST-build-desktop"},{"expect":{"css":".dialog","hasText":"Use 40 characters or fewer."},"count":0},{"click":"role:button:Add TEST-build-desktop"},{"expect":"role:region:TEST-build-desktop"},{"expect":"css:.banner-error","count":0},{"shot":"added"}]'
```

### install-on-host (manual: needs a real SSH server)

"Install Crew" runs scripts/remote-install.sh over ssh; the daemon suite
covers it with a fake ssh and a file:// release.

### engine-status-keeps-cards-aligned

Viewports: both
A long address under a host's name cannot widen the page or push the state and
the menu out of the row.

```sh
yv api '{"op":"host.add","name":"TEST-long-address","kind":"ssh","destination":"test-a-very-long-user-name@a-very-long-machine-name.a-very-long-domain.invalid"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-long-address","status":"error"}]}' --timeout 30000 --save longaddr_id='hosts[name=TEST-long-address].id'
yv drive 'hosts' --steps '[{"expect":"role:region:TEST-long-address","text":"a-very-long-domain.invalid"},{"eval":"(() => { const row = [...document.querySelectorAll(\"h2\")].find((h) => h.textContent === \"TEST-long-address\").closest(\".page-row\"), box = row.getBoundingClientRect(); return [...row.querySelectorAll(\"button, .host-state\")].every((e) => e.getBoundingClientRect().right <= box.right) && document.documentElement.scrollWidth <= document.documentElement.clientWidth; })()","equals":true},{"shot":"long-address"}]'
yv api '{"op":"host.remove","hostId":"{{longaddr_id}}"}' --wait '{"op":"hosts"}'
```

### processes-say-the-host-is-offline

Viewports: desktop
A remote session's Processes tab, open when its host goes away, says the list
comes back when the host reconnects. Once, it kept saying "Nothing is running
for this session." (or kept a stale list, with Stop buttons that could only
fail), and a tab first opened offline said "Loading…" forever. Uses its own
remote so the area's TEST-remote stays up. While the host is up the tab lists
the shell of the terminal the workspace opens by default (terminal-first,
#290), so it is a live table, not "Nothing is running", that must go away.
The host goes down once the drive has seen that table (its `procs-up` shot),
not after a fixed time: under load the browser alone took longer than that.

```sh
gone_port="$(yv iso up --name map-hosts-gone --host-name TEST-gone | jq -r .iso.port)"
gone_work="$(yv var get work --iso map-hosts-gone | jq -er .value)"
yv api '{"op":"host.add","name":"TEST-gone","kind":"direct","url":"ws://127.0.0.1:'"$gone_port"'/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-gone","status":"connected"}]}' --save gone_id='hosts[name=TEST-gone].id'
yv api '{"op":"session.create","host":"{{gone_id}}","engine":"codex","model":"fake-fast","effort":"low","cwd":"'"$gone_work"'","text":"TEST-procs on a host that goes"}' --wait '{"op":"created"}' --save gone_sid=sessionId
gone_shots="$(mktemp -d)"
(for _ in $(seq 600); do [ -e "$gone_shots/procs-up-desktop.png" ] && break; sleep 0.1; done; yv iso down --name map-hosts-gone >/dev/null) &
yv drive 'session:{{gone_sid}}' --viewport desktop --allow-errors --out "$gone_shots" --steps '[{"expect":"css:.thread","text":"Echo: TEST-procs on a host that goes","timeout":15000},{"click":"role:button:Processes"},{"expect":"css:.proc-table","timeout":10000},{"shot":"procs-up"},{"expect":"css:.bar-host","text":"offline","timeout":20000},{"expect":{"role":"region","name":"Workspace"},"text":"Processes are available when this host reconnects.","timeout":5000},{"expect":"css:.proc-table","count":0},{"shot":"procs-offline"}]'
wait
```

### new-session-says-the-remembered-host-is-offline

Viewports: both
New session keeps a remembered remote host selected while it is offline, with
Send disabled, and says why next to the chips. Until 2026-11-21 Send was just
grey: the message could be typed but nothing said the host was offline. Uses
its own remote, taken down before the page opens.

```sh
later_port="$(yv iso up --name map-hosts-later --host-name TEST-later | jq -r .iso.port)"
yv api '{"op":"host.add","name":"TEST-later","kind":"direct","url":"ws://127.0.0.1:'"$later_port"'/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-later","status":"connected"}]}' --save later_id='hosts[name=TEST-later].id'
yv iso down --name map-hosts-later
yv drive new --steps '[{"eval":"(localStorage.setItem(\"yard.host\", \"{{later_id}}\"), true)","equals":true},{"reload":true},{"expect":{"css":".new-chips button","hasText":"TEST-later"}},{"fill":"label:Message","value":"TEST-wait for the host"},{"expect":{"role":"button","name":"Send","exact":true},"enabled":false},{"expect":"css:.new-chips","text":"TEST-later is offline"},{"shot":"remembered-host-offline"}]'
```

### sessions-stay-listed-while-their-host-is-down

Viewports: both
A page opened (a reload, another window) while a remote host is down still
lists that host's sessions, marked Offline, and opening one says the host is
offline. Until 2026-11-21 the sessions vanished from the sidebar until the
host came back: yardd only relayed a remote's sessions over a live link.
Uses its own remote so the area's TEST-remote stays up. Only a hub that saw
the host since it started knows its sessions.

```sh
away_port="$(yv iso up --name map-hosts-away --host-name TEST-away | jq -r .iso.port)"
away_work="$(yv var get work --iso map-hosts-away | jq -er .value)"
yv api '{"op":"host.add","name":"TEST-away","kind":"direct","url":"ws://127.0.0.1:'"$away_port"'/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-away","status":"connected"}]}' --save away_id='hosts[name=TEST-away].id'
yv api '{"op":"session.create","host":"{{away_id}}","engine":"codex","model":"fake-fast","effort":"low","cwd":"'"$away_work"'","text":"TEST-listed while away"}' --wait '{"op":"event","event":{"type":"turn_completed"}}'
yv iso down --name map-hosts-away
yv drive new --viewport desktop --steps '[{"expect":{"css":".session-row","hasText":"TEST-listed while away"},"text":"Offline","timeout":20000},{"click":{"css":".session-row","hasText":"TEST-listed while away"}},{"expect":"css:.offline-note","text":"is offline"},{"shot":"listed-while-away"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"expect":{"css":".session-row","hasText":"TEST-listed while away"},"text":"Offline","timeout":20000},{"shot":"listed-while-away"},{"click":{"css":".session-row","hasText":"TEST-listed while away"}},{"expect":"css:.offline-note","text":"is offline"}]'
```

### subscriptions-sign-in-opens-the-accounts-host

Viewports: both
Sign in on a signed-out account's row opens the sign-in for the host that
account lives on. Until
2026-11-25 it opened the host the Hosts page had selected (this machine), so
the account to sign in was not on screen (#430). Uses its own remote so the
account is on that host only.

```sh
signin_port="$(yv iso up --name map-hosts-signin --host-name TEST-signin | jq -r .iso.port)"
yv api '{"op":"host.add","name":"TEST-signin","kind":"direct","url":"ws://127.0.0.1:'"$signin_port"'/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-signin","status":"connected"}]}' --save signin_id='hosts[name=TEST-signin].id'
yv api '{"op":"account.add","host":"{{signin_id}}","engine":"claude","name":"TEST-Faraway"}' --wait '{"op":"accounts"}'
yv drive 'subscriptions' --steps '[{"expect":"role:group:Claude Code TEST-Faraway","text":"TEST-signin"},{"click":"role:button:Sign in to Claude Code TEST-Faraway"},{"expect":"role:dialog:Log in to Claude Code (TEST-Faraway)","text":"On TEST-signin"},{"shot":"signin-on-its-host"}]'
yv api '{"op":"host.remove","hostId":"{{signin_id}}"}' --wait '{"op":"hosts"}'
yv iso down --name map-hosts-signin
```

### handover-to-another-host

Viewports: both
Handover can continue on another host using a destination project. The
brief reaches the new session, the sidebar shows it under the pinned source,
and Linked sessions opens the original.

```sh
PORT=$(yv iso up --name map-hosts-handover --host-name TEST-handover | jq -er .iso.port)
trap 'yv iso down --name map-hosts-handover' EXIT
yv iso seed --name map-hosts-handover --profile empty
yv api '{"op":"host.add","name":"TEST-handover","kind":"direct","url":"ws://127.0.0.1:'"$PORT"'/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-handover","status":"connected"}]}' --save handover_host='hosts[name=TEST-handover].id'
for vp in desktop mobile; do
  prompt="TEST-Cross-host handover $vp"
  yv api "$(jq -nc --arg text "$prompt" '{op:"session.create",engine:"codex",model:"fake-fast",effort:"low",cwd:"{{repo}}",worktree:true,text:$text}')" --wait '{"op":"created"}' --save handover_source=sessionId
  for i in $(seq 50); do yv state --expect '{"sessions":[{"id":"{{handover_source}}","status":"idle"}]}' >/dev/null && break; sleep 0.2; done
  yv api '{"op":"session.update","sessionId":"{{handover_source}}","pinned":true}' --wait '{"op":"session","session":{"id":"{{handover_source}}","pinned":true}}'
  STEPS=$(jq -nc --arg prompt "$prompt" --arg vp "$vp" '
  (if $vp == "mobile" then [{click:"role:button:Open sessions"}] else [] end) +
  [{click:("role:button:Actions for " + $prompt)},{click:"role:menuitem:Handover…"},
   {shot:"handover"},{click:{role:"button",name:"Host",exact:true}},{click:"role:menuitemradio:TEST-handover"},
   {click:"role:button:Choose folder"},{click:"role:option:TEST-demo-app"},
   {expect:{role:"button",name:"Handover",exact:true},enabled:true},{shot:"destination"},
   {click:{role:"button",name:"Handover",exact:true}},{expect:"css:.thread",text:"on another host"}
  ] + (if $vp == "mobile" then [{click:"role:button:Open sessions"}] else [] end) +
  [{shot:"sidebar-continuation"},
   {expect:{css:(".session-children[aria-label=\"Linked sessions for " + $prompt + "\"] .session-row.active"),hasText:$prompt}},
   {click:"css:.session-item:has(.session-row.active) .row-more"},
   {click:"role:menuitem:Linked sessions…"},{expect:{css:".session-link",hasText:"Handover source"}},
   {shot:"linked"},{click:{css:".session-link",hasText:"Handover source"}},
   {eval:"location.hash",equals:"#/s/{{handover_source}}"}]')
  yv drive 'session:{{handover_source}}' --viewport "$vp" --out ".verify/host-handover-$vp" --steps "$STEPS"
done
yv api '{"op":"host.remove","hostId":"{{handover_host}}"}' --wait '{"op":"hosts"}'
```

### handover-round-trip-keeps-the-manual-parent

Viewports: both
A session sent back to its original host can be the original session's
manually chosen parent. The sidebar keeps that choice even if following every
automatic handover link would create a loop. Archived handovers keep their
existing independent rows on the Archived sessions page.

```sh
PORT=$(yv iso up --name map-hosts-roundtrip --host-name TEST-roundtrip | jq -er .iso.port)
trap 'yv iso down --name map-hosts-roundtrip' EXIT
yv iso seed --name map-hosts-roundtrip --profile empty
yv var set roundtrip_work "$(yv var get repo --iso map-hosts-roundtrip | jq -er .value)"
yv api '{"op":"host.add","name":"TEST-roundtrip","kind":"direct","url":"ws://127.0.0.1:'"$PORT"'/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-roundtrip","status":"connected"}]}' --save roundtrip_host='hosts[name=TEST-roundtrip].id'
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"text":"TEST-Original handover"}' --wait '{"op":"created"}' --save roundtrip_source=sessionId
for i in $(seq 60); do yv state --expect '{"sessions":[{"id":"{{roundtrip_source}}","status":"idle"}]}' >/dev/null && break; sleep 0.2; done
yv api '{"op":"session.handoff","sourceSessionId":"{{roundtrip_source}}","destination":{"host":"{{roundtrip_host}}","cwd":"{{roundtrip_work}}"},"engine":"codex","model":"fake-fast","effort":"low"}' --wait '{"op":"created"}' --save roundtrip_remote=sessionId
for i in $(seq 60); do yv state --expect '{"sessions":[{"id":"{{roundtrip_remote}}","status":"idle"}]}' >/dev/null && break; sleep 0.2; done
yv api '{"op":"session.handoff","sourceSessionId":"{{roundtrip_remote}}","destination":{"host":"local","cwd":"{{repo}}"},"engine":"codex","model":"fake-fast","effort":"low"}' --wait '{"op":"created"}' --save roundtrip_return=sessionId
yv api '{"op":"session.rename","sessionId":"{{roundtrip_return}}","title":"TEST-Returned handover"}' --wait '{"op":"session","session":{"id":"{{roundtrip_return}}","title":"TEST-Returned handover"}}'
yv api '{"op":"session.link","sessionId":"{{roundtrip_source}}","parent":"{{roundtrip_return}}"}' --wait '{"op":"session","session":{"id":"{{roundtrip_source}}","parent":"{{roundtrip_return}}"}}'
STEPS='[{"expect":{"role":"group","name":"Linked sessions for TEST-Returned handover"},"text":"TEST-Original handover"},{"shot":"manual-parent"}]'
yv drive new --viewport desktop --out .verify/handover-roundtrip-desktop --steps "$STEPS"
yv drive new --viewport mobile --out .verify/handover-roundtrip-mobile --steps "$(jq -nc --argjson steps "$STEPS" '[{click:"role:button:Open sessions"}] + $steps')"
yv api '{"op":"session.update","sessionId":"{{roundtrip_source}}","archived":true}' --wait '{"op":"session","session":{"id":"{{roundtrip_source}}","archived":true}}'
yv api '{"op":"session.update","sessionId":"{{roundtrip_remote}}","archived":true}' --wait '{"op":"session","session":{"id":"{{roundtrip_remote}}","archived":true}}'
ARCHIVED='[{"eval":"location.hash = \"#/sessions/archived\""},{"expect":"role:heading:Archived sessions"},{"expect":{"css":".archived-session-list > .session-item .session-row","hasText":"TEST-Original handover"},"count":2}]'
yv drive new --viewport desktop --steps "$ARCHIVED"
yv drive new --viewport mobile --steps "$ARCHIVED"
yv api '{"op":"host.remove","hostId":"{{roundtrip_host}}"}' --wait '{"op":"hosts"}'
```

## Gotchas

- Isolated environments replace `ssh` with `tools/verify/fakes/ssh`, which always fails like an unreachable host.
