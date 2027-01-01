# Automations

Scheduled work: an automation is a prompt, a folder on a host, an engine,
model, effort and permission, a base branch and a schedule in the host's local
time. Each run is an ordinary session in its own worktree with `automation`
set in its metadata. Runs stay out of the sidebar; a finished run archives
itself; the Automations page is a list of rows, each with the schedule in words
and the next run, a mark for how the last run went (in words only when it is
working, waiting or failed), a strip of the recent runs on a wide window, Run
now and an enabled switch. Opening a row shows its runs (each opens its
session and has a pin) above its form; Delete is in the page's menu. Pinning a
run brings it back to the sidebar. Scheduled
runs skip while the previous one is still going and, when set, while the
engine's usage is above a limit.

## Setup

```sh
yv iso up
yv iso seed
yv api '{"op":"automation.save","automation":{"name":"TEST-Patrol","prompt":"TEST-say hello","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","permission":"ask","schedule":{"kind":"daily","time":"09:30"}}}' --wait '{"op":"automation.saved"}' --save auto_id=automation.id
```

## Cleanup

```sh
yv iso down
```

## Recipes

### list-shows-schedule-next-and-last

The seeded automation is listed with its schedule in words, a next run, and
the enabled switch on. Opening it says there are no runs yet. At 390 px Automations is in the sidebar drawer, and the heading is on screen.

```sh
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"expect":"role:heading:Automations"},{"expect":{"css":".page-row[role=group]","hasText":"TEST-Patrol"}},{"expect":{"css":".page-row[role=group]","hasText":"Daily at 09:30 · next "}},{"expect":"role:switch:Enabled: TEST-Patrol"},{"shot":"list"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"expect":"role:heading:TEST-Patrol"},{"expect":"role:region:Runs","text":"No runs yet."}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"expect":"role:heading:Automations","inViewport":true},{"expect":{"css":".page-row[role=group]","hasText":"Daily at 09:30 · next "}},{"shot":"list"}]'
```

### create-from-the-form

Fill the form and save: the new automation appears in the list and in the daemon. Each viewport creates its own.

Viewports: both, one automation each.

```sh
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":"role:button:New automation"},{"fill":"label:Automation name","value":"TEST-mobile one"},{"fill":"label:Prompt","value":"TEST-mobile prompt"},{"click":{"css":".chip","hasText":"work"}},{"fill":"css:.menu-search","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Time","value":"10:15"},{"shot":"form"},{"click":"role:button:Create automation"},{"expect":{"css":".page-row[role=group]","hasText":"TEST-mobile one"}},{"expect":{"css":".page-row[role=group]","hasText":"Daily at 10:15"}}]'
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":"role:button:New automation"},{"fill":"label:Automation name","value":"TEST-desktop one"},{"fill":"label:Prompt","value":"TEST-desktop prompt"},{"click":{"css":".chip","hasText":"work"}},{"fill":"css:.menu-search","value":"{{repo}}"},{"press":"Enter"},{"fill":"label:Time","value":"10:15"},{"shot":"form"},{"click":"role:button:Create automation"},{"expect":{"css":".page-row[role=group]","hasText":"TEST-desktop one"}},{"expect":{"css":".page-row[role=group]","hasText":"Daily at 10:15"}}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"name":"TEST-mobile one"},{"name":"TEST-desktop one"}]}'
```

### run-now-archives-and-lists-the-run

Run now starts a session; when it ends it is archived, so it is not in the
sidebar, but the automation's page lists it (named by its time, not the
automation's name again, with "Done" and how long it took) and opens it. The
row says nothing about a run that went well.

```sh
yv drive automations --viewport desktop --steps '[{"click":"role:button:Run now: TEST-Patrol"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"expect":"css:.automation-run","text":"Done","timeout":90000},{"eval":"document.querySelector(\".automation-run .page-row-title\").textContent.replace(/^\\d\\d:\\d\\d$/, \"time\")","equals":"time"},{"expect":{"css":".session-row","hasText":"TEST-Patrol ·"},"visible":false},{"shot":"runs"},{"click":"role:button:Back to Automations"},{"expect":"css:[role=group][aria-label=\"TEST-Patrol\"] .mark-done"},{"expect":{"css":"[role=group][aria-label=\"TEST-Patrol\"]","hasText":"Last"},"count":0},{"shot":"list"}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"id":"{{auto_id}}","lastRun":{"outcome":"started"}}]}' --save run_sid='automations[id={{auto_id}}].lastRun.sessionId'
yv state --expect '{"sessions":[{"id":"{{run_sid}}","title":"~TEST-Patrol · ","archived":true,"status":"idle"}]}'
yv drive automations --steps '[{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"expect":{"css":".automation-run","hasText":"TEST-Patrol"},"count":0},{"click":"css:.automation-run .page-row-title"},{"expect":"css:.thread","text":"Echo: TEST-say hello"}]'
```

### pinning-a-run-brings-it-back

Pinning a run from the automation's page puts it under Pinned in the sidebar, and its pin then says it is pinned.

```sh
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"click":"css:.automation-run [aria-label^=\"Pin run\"]"},{"expect":"css:.automation-run [aria-label$=\" is pinned\"]"},{"expect":"css:.list-head","text":"Pinned"},{"expect":{"css":".session-row","hasText":"TEST-Patrol ·"}},{"shot":"pinned"}]'
yv state --expect '{"sessions":[{"id":"{{run_sid}}","pinned":true}]}'
```

### run-time-is-how-long-it-ran

Viewports: both
A run's time on the Automations page is how long it ran, not how long since
it last changed: moving the run into a group a few seconds later (a pin, a
rename, a reply also count) leaves the fake's under-a-second run at 0-2 s.

```sh
yv drive new --viewport desktop --steps '[{"wait":4000}]'
yv api '{"op":"session.update","sessionId":"{{run_sid}}","group":"TEST-later"}' --wait '{"op":"session","session":{"id":"{{run_sid}}","group":"TEST-later"}}'
yv drive automations --steps '[{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"expect":"css:.automation-run"},{"eval":"[...document.querySelectorAll(\".automation-run-time\")].map((e) => e.textContent).filter((t) => !/^[0-2]s$/.test(t)).join(\", \") || \"all short\"","equals":"all short"},{"shot":"run-times"}]'
```

### grid-of-cards-and-the-run-strip

Viewports: both
Automations are rows of one list, one under the other and as wide as the page,
at both viewports. A row holds no run titles. With more than one run it shows a
strip of marks on a wide window (a phone opens the automation instead); the
newest mark is the last one, says how the run went in its tooltip and opens it.

```sh
yv api '{"op":"automation.run","id":"{{auto_id}}","force":true}' --wait '{"op":"automation.ran"}' --expect '{"op":"automation.ran","outcome":"started"}' >/dev/null
LIST='{"expect":{"css":".page-row[role=group]","hasText":"TEST-desktop one"}},{"eval":"(() => { const [a, b] = [...document.querySelectorAll(\".page-row[role=group]\")].map((e) => e.getBoundingClientRect()); return b.top >= a.bottom - 1 && a.left === b.left && a.width === b.width && a.right <= document.documentElement.clientWidth })()","equals":true},{"expect":{"css":".page-row[role=group]","hasText":"TEST-Patrol ·"},"count":0},{"shot":"rows"}'
yv drive automations --viewport desktop --steps '['"$LIST"',{"expect":"css:[role=group][aria-label=\"TEST-Patrol\"] .run-mark[title$=\" · Done\"]","count":2,"timeout":90000},{"shot":"strip"},{"click":"css:[role=group][aria-label=\"TEST-Patrol\"] .run-mark:last-child"},{"expect":"css:.thread","text":"Echo: TEST-say hello"}]'
yv drive automations --viewport mobile --steps '['"$LIST"',{"expect":"css:.run-mark","visible":false}]'
```

### edit-changes-the-schedule

Opening an automation shows its form with the saved values, and Save only once
something changed; saving a new time updates the words in the list.

```sh
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"expect":{"css":"input","value":"TEST-Patrol"}},{"expect":{"role":"button","name":"Save","exact":true},"count":0},{"fill":"label:Time","value":"07:45"},{"click":{"role":"button","name":"Save","exact":true}},{"expect":{"css":".page-row[role=group]","hasText":"Daily at 07:45"}}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"id":"{{auto_id}}","schedule":{"kind":"daily","time":"07:45"}}]}'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"shot":"edit"}]'
```

### edit-keeps-an-unlisted-model

Edit an automation whose saved model is not in the host's list (retired or renamed): the form keeps its engine and model, named by id, and saving a new name does not switch it to another engine. Both viewports, one save each.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Retired model","prompt":"TEST-retired","cwd":"{{repo}}","engine":"codex","model":"gpt-retired","effort":"low","permission":"ask","schedule":{"kind":"daily","time":"09:30"}}}' --wait '{"op":"automation.saved"}' --save retired_id=automation.id
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Retired model","exact":true}},{"wait":1000},{"expect":"css:.main .model-trigger","text":"gpt-retired"},{"fill":"label:Automation name","value":"TEST-Retired desktop"},{"shot":"edit"},{"click":{"role":"button","name":"Save","exact":true}},{"expect":{"css":".page-row[role=group]","hasText":"TEST-Retired desktop"}}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"id":"{{retired_id}}","name":"TEST-Retired desktop","engine":"codex","model":"gpt-retired","effort":"low"}]}'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Retired desktop","exact":true}},{"wait":1000},{"expect":"css:.main .model-trigger","text":"gpt-retired"},{"fill":"label:Automation name","value":"TEST-Retired mobile"},{"shot":"edit"},{"click":{"role":"button","name":"Save","exact":true}},{"expect":{"css":".page-row[role=group]","hasText":"TEST-Retired mobile"}}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"id":"{{retired_id}}","name":"TEST-Retired mobile","engine":"codex","model":"gpt-retired"}]}'
```

### disable-stops-the-schedule

Turning the switch off shows "off" as the next run and stores `enabled: false`; turning it back on schedules again.

```sh
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":"role:switch:Enabled: TEST-Patrol"},{"expect":"role:group:TEST-Patrol","text":" · off"}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"id":"{{auto_id}}","enabled":false,"nextRun":null}]}'
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":"role:switch:Enabled: TEST-Patrol"},{"expect":{"css":".page-row[role=group]","hasText":" · off"},"visible":false},{"expect":"role:group:TEST-Patrol","text":" · next "}]'
```

### reload-and-back-keep-the-page

A reload keeps the Automations page, and an automation's page with its saved values (not a blank "New automation" that would save a copy); Back from a run opened there returns to the page.

```sh
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"expect":"role:heading:Automations"},{"reload":true},{"expect":"role:heading:Automations"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"reload":true},{"expect":"role:heading:TEST-Patrol"},{"expect":{"css":"input","value":"TEST-Patrol"}},{"click":"role:button:Back to Automations"},{"expect":"role:heading:Automations"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"click":"css:.automation-run .page-row-title"},{"expect":"css:.thread","text":"Echo: TEST-say hello"},{"eval":"history.back()"},{"expect":"role:heading:TEST-Patrol"},{"eval":"history.back()"},{"expect":"role:heading:Automations"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"reload":true},{"expect":{"css":".page-row[role=group]","hasText":"TEST-Patrol"}},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"reload":true},{"expect":{"css":"input","value":"TEST-Patrol"}},{"shot":"edit-after-reload"}]'
```

### delete-removes-the-automation-and-frees-its-runs

Deleting asks once; the automation goes and its runs become ordinary (archived) sessions.

```sh
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Patrol","exact":true}},{"click":"role:button:More for this automation"},{"click":"role:menuitem:Delete automation"},{"click":"role:menuitem:Click again to delete"},{"expect":{"css":".page-row[role=group]","hasText":"TEST-Patrol"},"count":0}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"name":"TEST-mobile one"},{"name":"TEST-desktop one"}]}'
```

### claude-usage-limit-skips

A scheduled-style run (not Run now) of a Claude automation whose 5-hour limit is below Claude's usage (47% after seed) skips with the reason, like a Codex one does. Daemon only.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Claude capped","prompt":"TEST-capped","cwd":"{{repo}}","engine":"claude","model":"claude-haiku-5-5","effort":"low","permission":"ask","enabled":false,"maxFiveHour":10,"schedule":{"kind":"daily","time":"09:30"}}}' --wait '{"op":"automation.saved"}' --save claude_capped=automation.id
yv api '{"op":"automation.run","id":"{{claude_capped}}","force":false}' --wait '{"op":"automation.ran"}' --expect '{"op":"automation.ran","outcome":"skipped","reason":"~Claude 5-hour usage 47% is above 10%"}'
```

### usage-limits-read-the-engines-own-figures

Each engine's limits read its own usage, never Claude's. A Grok automation's credit limit reads Grok's allowance (23% weekly after seed): with the limit at 20% a scheduled-style run skips and names Grok. An OpenCode one reports no limits, so even a 10% limit never skips it (Claude is at 47%). Daemon only.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Grok capped","prompt":"TEST-capped","cwd":"{{repo}}","engine":"grok","model":"fake-small","effort":"low","permission":"ask","enabled":false,"maxWeek":20,"schedule":{"kind":"daily","time":"09:30"}}}' --wait '{"op":"automation.saved"}' --save grok_capped=automation.id
yv api '{"op":"automation.run","id":"{{grok_capped}}","force":false}' --wait '{"op":"automation.ran"}' --expect '{"op":"automation.ran","outcome":"skipped","reason":"Grok weekly usage 23% is above 20%"}'
yv api '{"op":"automation.save","automation":{"name":"TEST-OpenCode capped","prompt":"TEST-capped","cwd":"{{repo}}","engine":"opencode","model":"opencode/fake-free","effort":"","permission":"ask","enabled":false,"maxFiveHour":10,"maxWeek":10,"schedule":{"kind":"daily","time":"09:30"}}}' --wait '{"op":"automation.saved"}' --save oc_capped=automation.id
yv api '{"op":"automation.run","id":"{{oc_capped}}","force":false}' --wait '{"op":"automation.ran"}' --expect '{"op":"automation.ran","outcome":"started"}'
```

### usage-limits-say-when-they-cannot-apply

The form shows only the limits an engine has figures for and says why. The OpenCode automation has neither field, and the note reads "OpenCode Go usage is shown in the bottom bar. Scheduled runs do not use it." The Grok one has no 5-hour field, its second is "When credit usage is above", and the note says Grok reports no 5-hour window. Both viewports. Needs the automations from usage-limits-read-the-engines-own-figures.

```sh
OC='[{"click":{"role":"button","name":"TEST-OpenCode capped","exact":true}},{"expect":"role:region:Skip a run"},{"expect":"label:5-hour usage limit percent","count":0},{"expect":"label:Weekly usage limit percent","count":0},{"expect":{"css":".page-group-foot","hasText":"OpenCode Go usage is shown in the bottom bar. Scheduled runs do not use it."}},{"shot":"opencode-limits"},{"click":"role:button:Back to Automations"}]'
GROK='[{"click":{"role":"button","name":"TEST-Grok capped","exact":true}},{"expect":"label:5-hour usage limit percent","count":0},{"expect":"label:Credit usage limit percent","enabled":true,"value":"20"},{"expect":{"css":".page-group-foot","hasText":"Grok reports no 5-hour window"}},{"shot":"grok-limits"}]'
yv drive new --viewport desktop --steps "$(jq -nc --argjson a "$OC" --argjson b "$GROK" '[{"click":"role:button:Automations"}] + $a + $b')"
yv drive new --viewport mobile --steps "$(jq -nc --argjson a "$OC" --argjson b "$GROK" '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"}] + $a + $b')"
```

### run-now-failure-says-why-once

Run now on an automation whose folder has gone: the row says "Failed" and gives the reason once, not a second time as "Failed: …" under it. Both viewports, one Run now each.

```sh
mkdir -p "$(v work)/TEST-moved"
yv api '{"op":"automation.save","automation":{"name":"TEST-Moved","prompt":"TEST-moved","cwd":"{{work}}/TEST-moved","engine":"codex","model":"fake-fast","effort":"low","permission":"ask","enabled":false,"schedule":{"kind":"daily","time":"09:30"}}}' --wait '{"op":"automation.saved"}'
rmdir "$(v work)/TEST-moved"
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":"role:button:Run now: TEST-Moved"},{"expect":"role:group:TEST-Moved","text":"Failed · "},{"wait":1000},{"expect":{"css":".page-row[role=group]","hasText":"TEST-moved is not a folder"},"count":1},{"shot":"failed"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":"role:button:Run now: TEST-Moved"},{"wait":1000},{"expect":"role:group:TEST-Moved","text":"Failed · "},{"expect":{"css":".page-row[role=group]","hasText":"TEST-moved is not a folder"},"count":1},{"shot":"failed"}]'
```

### interval-and-weekly-schedules-from-the-form

The form's other two schedule types: "Every" shows Repeat every and its unit (no Time), "Every week" shows the day and a Time. The hint under the schedule reads the schedule in words before saving, the card reads the same after, and the daemon stores `interval` (every 2, hours) and `weekly` (day 5, 08:00). A 5-hour usage limit typed in the form is stored as `maxFiveHour`. Each viewport creates one (interval at 390 px, weekly at 1440 px).

Viewports: both, one automation each.

```sh
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":"role:button:New automation"},{"fill":"label:Automation name","value":"TEST-every two hours"},{"fill":"label:Prompt","value":"TEST-interval prompt"},{"click":{"css":".chip","hasText":"work"}},{"fill":"css:.menu-search","value":"{{repo}}"},{"press":"Enter"},{"click":"role:button:Schedule type"},{"click":{"role":"menuitemradio","name":"Every","exact":true}},{"expect":"label:Time","visible":false},{"fill":"label:Repeat every","value":"2"},{"click":"role:button:Repeat unit"},{"click":"role:menuitemradio:hours"},{"expect":{"css":".page-group-foot","hasText":"Every 2 hours, in"}},{"fill":"label:5-hour usage limit percent","value":"80"},{"shot":"interval-form"},{"click":"role:button:Create automation"},{"expect":{"css":".page-row[role=group]","hasText":"TEST-every two hours"}},{"expect":{"css":".page-row[role=group]","hasText":"Every 2 hours"}},{"shot":"interval-list"}]'
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":"role:button:New automation"},{"fill":"label:Automation name","value":"TEST-weekly friday"},{"fill":"label:Prompt","value":"TEST-weekly prompt"},{"click":{"css":".chip","hasText":"work"}},{"fill":"css:.menu-search","value":"{{repo}}"},{"press":"Enter"},{"click":"role:button:Schedule type"},{"click":"role:menuitemradio:Every week"},{"expect":"label:Repeat every","visible":false},{"click":"role:button:Day of the week"},{"click":"role:menuitemradio:Friday"},{"fill":"label:Time","value":"08:00"},{"expect":{"css":".page-group-foot","hasText":"Fridays at 08:00, in"}},{"shot":"weekly-form"},{"click":"role:button:Create automation"},{"expect":{"css":".page-row[role=group]","hasText":"TEST-weekly friday"}},{"expect":{"css":".page-row[role=group]","hasText":"Fridays at 08:00"}},{"shot":"weekly-list"}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"op":"automations","automations":[{"name":"TEST-every two hours","schedule":{"kind":"interval","every":2,"unit":"hours"},"maxFiveHour":80},{"name":"TEST-weekly friday","schedule":{"kind":"weekly","day":5,"time":"08:00"}}]}'
```

### a-working-run-dots-the-automations-button

While a run is working, the sidebar's Automations button carries a dot named "A run is working" (the run itself stays out of the sidebar), and its row says "Running · <elapsed>" behind a turning mark, and its page opens the run; Stop ends the run and the dot goes. At 390 px the button is in the drawer.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Long run","prompt":"[slow] TEST-long run","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","permission":"ask","enabled":false,"schedule":{"kind":"daily","time":"09:30"}}}' --wait '{"op":"automation.saved"}' --save long_id=automation.id
yv api '{"op":"automation.run","id":"{{long_id}}","force":true}' --wait '{"op":"automation.ran"}' --expect '{"op":"automation.ran","outcome":"started"}' --save long_sid=sessionId
yv state --expect '{"sessions":[{"id":"{{long_sid}}","status":"running"}]}'
yv drive new --viewport desktop --steps '[{"expect":{"css":".nav-row","hasText":"Automations"}},{"expect":"role:img:A run is working"},{"expect":{"css":".session-row","hasText":"TEST-Long run ·"},"visible":false},{"shot":"working"},{"click":"role:button:Automations"},{"expect":"role:group:TEST-Long run","text":"Running · "},{"expect":"css:[role=group][aria-label=\"TEST-Long run\"] .mark-working"},{"shot":"working-card"},{"click":{"role":"button","name":"TEST-Long run","exact":true}},{"expect":"css:.automation-run","text":"Running"},{"click":"css:.automation-run .page-row-title"},{"expect":"css:.thread","text":"TEST-long run"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"expect":"role:img:A run is working"},{"shot":"working"},{"click":"role:button:Automations"},{"expect":"role:group:TEST-Long run","text":"Running · "},{"shot":"working-card"}]'
yv api '{"op":"session.interrupt","sessionId":"{{long_sid}}"}'
yv state --expect '{"sessions":[{"id":"{{long_sid}}","status":"idle"}]}'
yv drive new --viewport desktop --steps '[{"expect":{"css":".nav-row","hasText":"Automations"}},{"expect":"role:img:A run is working","visible":false}]'
```

### manual-run-with-its-own-prompt

A manual automation never fires on its own: no next run, and its row reads "Manual · runs when started". `automation.run` with a `prompt` and a `title` starts a run titled `<name> <title> · <date>` that runs that prompt (not the saved one), shows under Runs on its page labelled with its time and tag (`09:28 #4242`), and stays out of the sidebar. This is how `tools/verify/yv loop run verify --pr N` starts a verifier (`Loop verify #N · …`). The form shows the schedule as "Only when started", with no Time.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Loop verify","prompt":"TEST-saved prompt","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","permission":"full","base":"main","skipWhileRunning":false,"schedule":{"kind":"manual"}}}' --wait '{"op":"automation.saved"}' --expect '{"op":"automation.saved","automation":{"schedule":{"kind":"manual"},"nextRun":null,"enabled":true}}' --save manual_id=automation.id
yv api '{"op":"automation.run","id":"{{manual_id}}","force":true,"prompt":"TEST-verify pull request 4242","title":"#4242"}' --wait '{"op":"automation.ran"}' --expect '{"op":"automation.ran","outcome":"started"}' --save manual_sid=sessionId
yv state --expect '{"sessions":[{"id":"{{manual_sid}}","title":"~TEST-Loop verify #4242 · "}]}'
yv drive new --viewport desktop --steps '[{"expect":{"css":".session-row","hasText":"TEST-say hello"}},{"expect":{"css":".session-row","hasText":"TEST-Loop verify"},"visible":false},{"click":"role:button:Automations"},{"expect":"role:group:TEST-Loop verify","text":"Manual · runs when started"},{"expect":"css:[role=group][aria-label=\"TEST-Loop verify\"] .mark-done","timeout":90000},{"shot":"manual-card"},{"click":{"role":"button","name":"TEST-Loop verify","exact":true}},{"expect":{"css":".automation-run","hasText":"#4242"}},{"shot":"manual-runs"},{"click":{"css":".automation-run","hasText":"#4242"}},{"expect":"css:.thread","text":"Echo: TEST-verify pull request 4242"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"expect":{"css":".session-row","hasText":"TEST-say hello"}},{"expect":{"css":".session-row","hasText":"TEST-Loop verify"},"visible":false},{"click":"role:button:Automations"},{"expect":"role:group:TEST-Loop verify","text":"Manual · runs when started"},{"click":{"role":"button","name":"TEST-Loop verify","exact":true}},{"expect":{"css":".automation-run","hasText":"#4242"}},{"shot":"manual-runs"},{"expect":"role:button:Schedule type","text":"Only when started"},{"expect":"label:Time","visible":false},{"shot":"manual-edit"}]'
```

### time-fields-fit-hh-mm

Viewports: both
The HH:MM fields (Window start, Window end, and a daily or weekly Time) are
sized for five characters, like Repeat every, so "between 21:00 and 09:00"
reads on one row at 390 px. (#401: they took a text input's default width,
about 260 px on a phone, and 09:00 wrapped onto a line of its own.)

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Window fit","prompt":"TEST-window fit","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","enabled":false,"schedule":{"kind":"interval","every":1,"unit":"hours"},"window":{"start":"21:00","end":"09:00"}}}' --wait '{"op":"automation.saved"}'
yv api '{"op":"automation.save","automation":{"name":"TEST-Daily fit","prompt":"TEST-daily fit","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","enabled":false,"schedule":{"kind":"daily","time":"09:00"}}}' --wait '{"op":"automation.saved"}'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Window fit","exact":true}},{"expect":"label:Window end","value":"09:00"},{"eval":"(() => { const s = document.querySelector(\"[aria-label=\u0027Window start\u0027]\").getBoundingClientRect(), e = document.querySelector(\"[aria-label=\u0027Window end\u0027]\").getBoundingClientRect(), n = document.querySelector(\"[aria-label=\u0027Repeat every\u0027]\").getBoundingClientRect(); return Math.abs(s.top - e.top) < 2 && s.width <= n.width + 0.5 && e.width <= n.width + 0.5 && e.right <= innerWidth; })()","equals":true},{"shot":"window-row"},{"click":"role:button:Back to Automations"},{"click":{"role":"button","name":"TEST-Daily fit","exact":true}},{"expect":"label:Time","value":"09:00"},{"eval":"document.querySelector(\"[aria-label=\u0027Time\u0027]\").getBoundingClientRect().width <= 80.5","equals":true},{"shot":"daily-time"}]'
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Window fit","exact":true}},{"expect":"label:Window end","value":"09:00"},{"eval":"(() => { const s = document.querySelector(\"[aria-label=\u0027Window start\u0027]\").getBoundingClientRect(), e = document.querySelector(\"[aria-label=\u0027Window end\u0027]\").getBoundingClientRect(), n = document.querySelector(\"[aria-label=\u0027Repeat every\u0027]\").getBoundingClientRect(); return Math.abs(s.top - e.top) < 2 && s.width <= n.width + 0.5 && e.width <= n.width + 0.5 && e.right <= innerWidth; })()","equals":true},{"shot":"window-row"},{"click":"role:button:Back to Automations"},{"click":{"role":"button","name":"TEST-Daily fit","exact":true}},{"expect":"label:Time","value":"09:00"},{"eval":"document.querySelector(\"[aria-label=\u0027Time\u0027]\").getBoundingClientRect().width <= 80.5","equals":true},{"shot":"daily-time"}]'
```

### interval-active-window

An interval can be restricted to overnight hours and start days. Editing keeps
the saved hours and days, invalid equal boundaries disable Save, Save goes away
once nothing differs from what is saved, the row names the window, and enabled toggles preserve it. Clearing with null removes it.
Viewports: both.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Overnight","prompt":"TEST-overnight","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","enabled":false,"schedule":{"kind":"interval","every":1,"unit":"hours"},"window":{"start":"21:00","end":"09:00"}}}' --wait '{"op":"automation.saved"}' --expect '{"automation":{"window":{"start":"21:00","end":"09:00"},"nextRun":null}}' --save overnight_id=automation.id
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Overnight","exact":true}},{"expect":"label:Window start","value":"21:00"},{"expect":"label:Window end","value":"09:00"},{"click":"role:button:Window starts on Monday"},{"click":"role:button:Window starts on Tuesday"},{"click":"role:button:Window starts on Wednesday"},{"click":"role:button:Window starts on Thursday"},{"click":"role:button:Window starts on Friday"},{"shot":"window-form"},{"click":{"role":"button","name":"Save","exact":true}},{"expect":"role:group:TEST-Overnight","text":"Every hour · 21:00–09:00, Mon–Fri · off"},{"shot":"window-card"}]'
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":{"role":"button","name":"TEST-Overnight","exact":true}},{"expect":"label:Window start","value":"21:00"},{"expect":"label:Window end","value":"09:00"},{"expect":"css:button[aria-label=\"Window starts on Friday\"][aria-pressed=\"true\"]"},{"fill":"label:Window end","value":"21:00"},{"expect":"css:.page-save-note","text":"The window start and end must differ."},{"expect":{"role":"button","name":"Save","exact":true},"enabled":false},{"shot":"window-invalid"},{"fill":"label:Window end","value":"09:00"},{"shot":"window-form"},{"expect":{"role":"button","name":"Save","exact":true},"count":0},{"click":"role:button:Automations"},{"click":"role:switch:Enabled: TEST-Overnight"},{"expect":"role:group:TEST-Overnight","text":"Every hour · 21:00–09:00, Mon–Fri · next "},{"shot":"window-card"}]'
yv api '{"op":"automation.list"}' --wait '{"op":"automations"}' --expect '{"automations":[{"id":"{{overnight_id}}","enabled":true,"window":{"start":"21:00","end":"09:00","days":[1,2,3,4,5]}}]}'
yv api '{"op":"automation.save","automation":{"id":"{{overnight_id}}","window":null}}' --wait '{"op":"automation.saved"}' --expect '{"automation":{"window":null}}'
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"expect":{"css":"[role=group][aria-label=\"TEST-Overnight\"]","hasText":"21:00–09:00"},"count":0}]'
```

### a-run-waiting-for-approval-marks-the-button-amber

A run that stops for approval puts an amber dot named "A run needs approval" on the sidebar's Automations button, not the green "A run is working" one: runs stay out of the sidebar, so this dot is the only sign there that a run waits for the user. Stopping the run clears it (the fake Codex ignores the interrupt while it asks, so yardd ends the turn after its grace period: wait for the dot to go). At 390 px the button is in the drawer.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Asks first","prompt":"[cmd] TEST-asks first","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","permission":"ask","schedule":{"kind":"manual"}}}' --wait '{"op":"automation.saved"}' --save ask_id=automation.id
yv api '{"op":"automation.run","id":"{{ask_id}}","force":true}' --wait '{"op":"automation.ran"}' --expect '{"op":"automation.ran","outcome":"started"}' --save ask_sid=sessionId
yv drive new --viewport desktop --steps '[{"click":"role:button:Automations"},{"expect":"role:group:TEST-Asks first","timeout":30000,"text":"Needs approval"},{"expect":"role:img:A run needs approval"},{"expect":"css:.nav-row .dot.dot-needs_approval"},{"expect":"role:img:A run is working","visible":false},{"shot":"approval"}]'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"expect":"role:img:A run needs approval"},{"expect":"role:img:A run is working","visible":false},{"shot":"approval"}]'
yv api '{"op":"session.interrupt","sessionId":"{{ask_sid}}"}'
yv drive new --viewport desktop --steps '[{"expect":{"css":".nav-row","hasText":"Automations"}},{"expect":"role:img:A run needs approval","visible":false,"timeout":20000},{"expect":"role:img:A run is working","visible":false}]'
yv state --expect '{"sessions":[{"id":"{{ask_sid}}","status":"idle"}]}'
```

### next-run-stays-in-view-with-a-window

A row's schedule line ends with when it runs next, the part that changes. An
interval with a window and start days makes the line long; it wraps inside the
row, so "next …" is whole at 1440 px and at 390 px. Viewports: both.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Night shift","prompt":"TEST-night shift","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","enabled":true,"schedule":{"kind":"interval","every":5,"unit":"minutes"},"window":{"start":"21:00","end":"09:00","days":[1,3,5]}}}' --wait '{"op":"automation.saved"}' --expect '{"automation":{"enabled":true,"window":{"start":"21:00","end":"09:00","days":[1,3,5]}}}'
yv drive automations --steps '[{"expect":"role:group:TEST-Night shift","text":"Every 5 minutes · 21:00–09:00, Mon, Wed, Fri · next "},{"eval":"(() => { const el = document.querySelector(\"[role=group][aria-label=\\\"TEST-Night shift\\\"] .page-row-detail\"); const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const i = n.data.indexOf(\"next \"); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, n.data.length); const b = r.getBoundingClientRect(), e = el.getBoundingClientRect(); return b.right <= e.right + 1 && b.bottom <= e.bottom + 1 ? \"next run in view\" : \"next run cut off\"; } } return \"no next run\"; })()","equals":"next run in view"},{"shot":"night-shift-row"}]'
```

### run-now-stays-put-after-the-first-run

Viewports: both
Run now does not move when its click adds the automation's first run, so a
second click or a double tap in the same spot starts another run instead of
opening something else. The strip of marks appears to its left.

```sh
for vp in desktop mobile; do
  yv api '{"op":"automation.save","automation":{"name":"TEST-Steady '$vp'","prompt":"TEST-steady","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","permission":"ask","schedule":{"kind":"manual"}}}' --wait '{"op":"automation.saved"}'
  yv drive automations --viewport $vp --steps '[{"expect":"role:group:TEST-Steady '$vp'"},{"expect":"css:[role=group][aria-label=\"TEST-Steady '$vp'\"] .mark-done","count":0},{"eval":"(() => { const b = document.querySelector(\"[aria-label=\\\"Run now: TEST-Steady '$vp'\\\"]\"); b.scrollIntoView({ block: \"center\" }); const r = b.getBoundingClientRect(); window.__runNow = [r.x + r.width / 2, r.y + r.height / 2]; return true })()","equals":true},{"click":"role:button:Run now: TEST-Steady '$vp'"},{"expect":"css:[role=group][aria-label=\"TEST-Steady '$vp'\"] .mark-done","timeout":90000},{"shot":"after-first-run"},{"eval":"document.elementFromPoint(...window.__runNow).closest(\"button\").getAttribute(\"aria-label\")","equals":"Run now: TEST-Steady '$vp'"}]'
done
```

### open-linked-sessions-for-an-unpinned-run

Viewports: both
An archived automation run can open its linked parent from its own row menu
without pinning the run to the sidebar.

```sh
yv api '{"op":"automation.save","automation":{"name":"TEST-Run links","prompt":"TEST-check the changes","cwd":"{{repo}}","engine":"codex","model":"fake-fast","effort":"low","schedule":{"kind":"manual"}}}' --wait '{"op":"automation.saved"}' --save link_auto=automation.id
yv api '{"op":"automation.run","id":"{{link_auto}}","force":true}' --wait '{"op":"automation.ran","outcome":"started"}' --save link_run=sessionId
for i in $(seq 50); do
  yv state --expect '{"sessions":[{"id":"{{link_run}}","archived":true,"pinned":false}]}' >/dev/null && break
  sleep 0.2
done
yv api '{"op":"session.link","sessionId":"{{link_run}}","parent":"{{sid_claude}}"}' --wait '{"op":"session","session":{"id":"{{link_run}}","parent":"{{sid_claude}}"}}'
STEPS='[{"click":{"role":"button","name":"TEST-Run links","exact":true}},{"click":"role:button:Linked sessions for run"},{"expect":{"css":".session-link","hasText":"TEST-hello from Claude"},"text":"Parent"},{"shot":"linked-run"},{"click":{"css":".session-link","hasText":"TEST-hello from Claude"}},{"eval":"location.hash","equals":"#/s/{{sid_claude}}"}]'
for vp in desktop mobile; do
  yv drive automations --viewport "$vp" --out ".verify/linked-run-$vp" --steps "$STEPS"
done
yv drive automations --viewport mobile --steps '[{"click":{"role":"button","name":"TEST-Run links","exact":true}},{"click":"role:button:Linked sessions for run"},{"click":"role:menuitem:Unlink from parent"}]'
yv state --expect '{"sessions":[{"id":"{{link_run}}","archived":true,"pinned":false,"parent":null}]}'
```

## Gotchas

- Recipes share one isolated yardd and run in order: later recipes use the automation and run the earlier ones made.
- A drive at both viewports runs on the same data, so the create recipe uses one drive per viewport.
- `disable-stops-the-schedule` expects no card to read "· off" after its schedule once TEST-Patrol is back on, so a recipe before it must leave its own automations enabled (a daily slot will not fire during a run); recipes after it may add disabled ones.
