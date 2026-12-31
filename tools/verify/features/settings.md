# Settings

The Settings page (`#/settings`, the gear row at the foot of the sidebar) has
five tabs. **General** holds what a new session starts with (see
launch-defaults) and the **Notifications** switch (see notifications).
**Accounts** (`#/subscriptions`) holds every engine sign-in with its usage (see
accounts and usage), **Hosts** (`#/hosts`) every machine (see hosts), **Voice**
the spoken language and models (see voice) and **iPhone** the app's setup (see
mobile).

Each host on the Hosts tab has a "Show in the bottom bar" switch, This Mac
included. A hidden host loses its status chip in the bottom bar and lends
nothing to the plan-usage strip; the choice is kept per browser
(`localStorage` `yard.sidebar.hiddenHosts`, a list of host ids). The Hosts tab,
the pickers and the session list still show every host.

The strip shows each engine and account once, from the shown hosts: an added
account gets a line with its name ("Claude · TEST-Work") above its meters, and
when two shown hosts report the same engine and account the one that reported
last wins (later reset time, then more used), else the first listed. Setup
gives the remote a Claude account TEST-Work and runs a scripted Claude session
under it, so only the remote has Claude TEST-Work limits (the fake reports 91%
for an added account) while This Mac has the seeded Default Claude (47%). The
remote does not read its limits in the background
(`YARD_CLAUDE_USAGE_EVERY_MS=0`), or it would report Default's 47% too.
Setup logs TEST-Work in on the remote (the fake takes `good-code`): an added
account reads logged out until then, and the popover shows a logged-out
account as "Sign in" instead of its limits.

## Setup

```sh
yv iso up
yv iso seed
yv var set remote_port "$(yv iso up --name map-settings-remote --host-name TEST-server --env YARD_CLAUDE_USAGE_EVERY_MS=0 | jq -r .iso.port)"
yv var set remote_work "$(yv var get work --iso map-settings-remote | jq -er .value)"
yv api '{"op":"host.add","name":"TEST-server","kind":"direct","url":"ws://127.0.0.1:{{remote_port}}/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-server","status":"connected"}]}' --save remote_id='hosts[name=TEST-server].id'
yv api '{"op":"account.add","engine":"claude","name":"TEST-Work","host":"{{remote_id}}"}' --wait '{"op":"accounts","hostId":"{{remote_id}}"}' --save work_acct='accounts[name=TEST-Work].id'
yv api '{"op":"login.start","engine":"claude","account":"{{work_acct}}","host":"{{remote_id}}"}' --wait '{"op":"login"}'
yv api '{"op":"login.code","engine":"claude","account":"{{work_acct}}","code":"good-code","host":"{{remote_id}}"}' --wait '{"op":"engines","hostId":"{{remote_id}}","accounts":{"{{work_acct}}":{"loggedIn":true}}}' --timeout 20000
yv api '{"op":"session.create","host":"{{remote_id}}","engine":"claude","account":"{{work_acct}}","model":"claude-haiku-5-5","effort":"medium","cwd":"{{remote_work}}","text":"TEST-work on the server"}' --wait '{"op":"usage","hostId":"{{remote_id}}","usage":{"accounts":{"{{work_acct}}":{"status":"allowed"}}}}' --timeout 30000
```

## Cleanup

```sh
yv iso down --name map-settings-remote
yv iso down
```

## Recipes

### settings-page

The gear row opens the page (marked active) on General. The tabs name every
part of the page, one is open at a time, and arrow keys move between them.
Hosts has a Show in bottom bar switch per host, all hosts shown at first. The
sidebar itself has no switch. On a phone the drawer closes once the page opens.

```sh
TABS='{"expect":{"role":"tab","name":"General","exact":true}},{"expect":"role:tab:Accounts"},{"expect":"role:tab:Hosts"},{"expect":"role:tab:Voice"},{"expect":"role:tab:iPhone"},{"expect":"role:switch:Notifications"},{"expect":"role:region:New sessions"},{"shot":"general"},{"click":{"role":"tab","name":"General","exact":true}},{"press":"ArrowRight"},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"press":"ArrowRight"},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Hosts"},{"expect":"role:switch:Notifications","count":0},{"expect":{"css":"[role=switch][aria-checked=true][aria-label=\"Show iso-host in bottom bar\"]"}},{"expect":{"css":"[role=switch][aria-checked=true][aria-label=\"Show TEST-server in bottom bar\"]"}},{"shot":"hosts"}'
yv drive settings --viewport desktop --steps '[{"expect":"role:heading:Settings"},{"expect":{"css":".nav-row.active","hasText":"Settings"}},'"$TABS"',{"expect":{"css":".sidebar [role=switch]"},"count":0},{"expect":{"css":".host-status-chip","hasText":"iso-host"}},{"expect":{"css":".host-status-chip","hasText":"TEST-server"}}]'
yv drive settings --viewport mobile --steps '[{"expect":"role:heading:Settings"},{"expect":{"css":".app.drawer-open"},"count":0},'"$TABS"',{"click":"role:button:Open sessions"},{"expect":{"css":".nav-row.active","hasText":"Settings"}},{"expect":{"css":".sidebar [role=switch]"},"count":0}]'
```

### sections-stay-in-settings

Viewports: both
Every tab opens with the others still there, the open one marked, its own
address, and the gear row still active. A reload stays on the tab, and nothing
scrolls sideways. `#/settings/connectors` still opens Connectors, which has its
own row in the sidebar.

```sh
yv drive settings --viewport desktop --steps '[{"click":"role:tab:Hosts"},{"expect":"css:[role=tab][aria-selected=true]","text":"Hosts"},{"eval":"location.hash","equals":"#/hosts"},{"expect":{"css":".nav-row.active","hasText":"Settings"}},{"click":"role:tab:Accounts"},{"expect":"css:[role=tab][aria-selected=true]","text":"Accounts"},{"eval":"location.hash","equals":"#/subscriptions"},{"expect":{"css":".nav-row.active","hasText":"Settings"}},{"click":"role:tab:iPhone"},{"expect":"css:[role=tab][aria-selected=true]","text":"iPhone"},{"eval":"location.hash","equals":"#/settings/phone"},{"expect":{"css":".nav-row.active","hasText":"Settings"}},{"click":"role:tab:Voice"},{"expect":"css:[role=tab][aria-selected=true]","text":"Voice"},{"eval":"location.hash","equals":"#/settings/voice"},{"expect":{"css":".nav-row.active","hasText":"Settings"}},{"reload":true},{"expect":"css:[role=tab][aria-selected=true]","text":"Voice"},{"expect":"role:tab","count":5},{"eval":"document.documentElement.scrollWidth<=document.documentElement.clientWidth","equals":true},{"shot":"sections"}]'
yv drive settings --viewport mobile --steps '[{"click":"role:tab:Hosts"},{"expect":"css:[role=tab][aria-selected=true]","text":"Hosts"},{"eval":"location.hash","equals":"#/hosts"},{"click":"role:tab:Accounts"},{"expect":"css:[role=tab][aria-selected=true]","text":"Accounts"},{"eval":"location.hash","equals":"#/subscriptions"},{"click":"role:tab:iPhone"},{"expect":"css:[role=tab][aria-selected=true]","text":"iPhone"},{"eval":"location.hash","equals":"#/settings/phone"},{"click":"role:tab:Voice"},{"expect":"css:[role=tab][aria-selected=true]","text":"Voice"},{"eval":"location.hash","equals":"#/settings/voice"},{"reload":true},{"expect":"css:[role=tab][aria-selected=true]","text":"Voice"},{"expect":"role:tab","count":5},{"eval":"document.documentElement.scrollWidth<=document.documentElement.clientWidth","equals":true},{"shot":"sections"}]'
yv drive settings --viewport desktop --steps '[{"eval":"(location.hash = \"#/settings/connectors\", true)","equals":true},{"expect":"role:heading:Connectors"},{"expect":{"css":".nav-row.active","hasText":"Connectors"}}]'
```

### hide-this-mac

Turning This Mac (here `iso-host`) off removes its chip from the bottom bar and
keeps the remote's; after a reload it is still off and still hidden. The Hosts
tab still lists it; turning it back on brings the chip back.

```sh
yv drive hosts --viewport desktop --steps '[{"click":"role:switch:Show iso-host in bottom bar"},{"expect":{"css":".host-status-chip","hasText":"iso-host"},"count":0},{"expect":{"css":".host-status-chip","hasText":"TEST-server"}},{"eval":"localStorage.getItem(\"yard.sidebar.hiddenHosts\")","equals":"[\"local\"]"},{"reload":true},{"expect":"role:heading:Settings"},{"expect":{"css":"[role=switch][aria-checked=false][aria-label=\"Show iso-host in bottom bar\"]"}},{"expect":{"css":".host-status-chip","hasText":"iso-host"},"count":0},{"expect":{"css":".host-status-chip","hasText":"TEST-server"}},{"expect":"role:region:iso-host"},{"shot":"this-mac-hidden"},{"click":"role:switch:Show iso-host in bottom bar"},{"expect":{"css":".host-status-chip","hasText":"iso-host"}}]'
yv drive hosts --viewport mobile --steps '[{"click":"role:switch:Show iso-host in bottom bar"},{"reload":true},{"expect":{"css":"[role=switch][aria-checked=false][aria-label=\"Show iso-host in bottom bar\"]"}},{"expect":{"css":".host-status-chip","hasText":"TEST-server"},"inViewport":true},{"expect":{"css":".host-status-chip","hasText":"iso-host"},"count":0},{"shot":"this-mac-hidden"}]'
```

### strip-from-shown-hosts

Viewports: both
The usage bar reads only shown hosts; the Accounts tab keeps all accounts discoverable even when every sidebar host is hidden. Hiding This Mac drops its report (Default's 47%) and keeps the remote's (TEST-Work, Codex); hiding every host leaves no bar; Accounts (route `subscriptions`) still has every window.

```sh
yv drive 'hosts' --viewport desktop --steps '[{"expect":"role:button:Claude · Default usage","text":"47%"},{"expect":"role:button:Claude · TEST-Work usage","text":"91%"},{"click":"role:switch:Show iso-host in bottom bar"},{"expect":{"css":".usage-chip","hasText":"47%"},"count":0},{"expect":"role:button:Claude · TEST-Work usage","text":"91%"},{"click":"role:button:Codex · Default usage"},{"expect":"role:dialog:Codex · Default","text":"12%"},{"shot":"usage-remote-only"},{"press":"Escape"},{"click":"role:switch:Show TEST-server in bottom bar"},{"expect":"css:.host-status-chip","count":0},{"expect":"css:.usage-bar","count":0},{"goto":"subscriptions"},{"expect":{"css":"[role=tab][aria-selected=true]"},"text":"Accounts"},{"expect":"role:group:Claude Code TEST-Work","text":"91% used"},{"expect":"role:group:Codex Default","text":"34%"}]'
yv drive 'hosts' --viewport mobile --steps '[{"click":"role:switch:Show iso-host in bottom bar"},{"expect":"role:button:Claude · TEST-Work usage","text":"91%"},{"expect":{"css":".usage-chip","hasText":"47%"},"count":0},{"click":"role:button:Codex · Default usage"},{"expect":"role:dialog:Codex · Default","text":"12%"},{"shot":"usage-remote-only"}]'
```

### sign-out-names-the-host

Viewports: both
A login that two hosts share has a **Sign out** per host in its menu, named
after the host, and the second click asks before it signs out there.

```sh
yv drive subscriptions --steps '[{"click":"role:button:More for Codex Default"},{"expect":"role:menuitem:Sign out on TEST-server"},{"click":"role:menuitem:Sign out on TEST-server"},{"expect":"role:menuitem:Click again to sign out"},{"shot":"asks"}]'
```

### long-host-name

Viewports: both
A 40-character host name (the most a name allows) stays inside its row on the
Hosts tab, and the row's menu stays whole next to it instead of being pushed
out (#160). The recipe adds an unreachable host for itself and removes it
afterwards.

```sh
yv api '{"op":"host.add","name":"TEST-build-farm-long-name-for-sidebar-01","kind":"direct","url":"ws://127.0.0.1:9/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-build-farm-long-name-for-sidebar-01"}]}' --save long_host='hosts[name=TEST-build-farm-long-name-for-sidebar-01].id'
yv drive hosts --steps '[{"expect":"role:region:TEST-build-farm-long-name-for-sidebar-01"},{"expect":"role:switch:Show TEST-build-farm-long-name-for-sidebar-01 in bottom bar"},{"eval":"(() => { const h = [...document.querySelectorAll(\"h2\")].find((e) => e.textContent.includes(\"TEST-build-farm\")); const row = h.closest(\".page-row\").getBoundingClientRect(); const t = h.getBoundingClientRect(); const more = h.closest(\".page-row\").querySelector(\"[aria-haspopup]\").getBoundingClientRect(); return [t.left >= row.left && t.right <= row.right, more.width > 0 && more.right <= row.right + 0.5, document.documentElement.scrollWidth === document.documentElement.clientWidth].join(); })()","equals":"true,true,true"},{"shot":"long-host-name"}]'
yv api '{"op":"host.remove","hostId":"{{long_host}}"}' --wait '{"op":"hosts"}'
```

## Gotchas

- Which of two hosts reported last is read from the reports themselves (reset
  times, then use); the fakes always report the same figures, so the tie-breaks
  are covered by `stripGroups` tests in `apps/web/src/entities/engine/lib/usage.test.ts`, not here.
