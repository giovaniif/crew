# Dropdown layout

Menus keep their options readable and reachable inside the viewport.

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

### composer-options-fit

Viewports: both
One dropdown holds the engine, the account, the model, the effort and the
speed. It fits the viewport down to 320 px, no label is cut, the arrow keys
move between models, and changing the effort or the speed keeps it open.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"click":"css:.model-trigger"},{"expect":"role:dialog:Model, account and effort","inViewport":true},{"eval":"[...document.querySelectorAll(\u0027[data-anchored-panel]\u0027)].every(p => { const r=p.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= document.documentElement.clientWidth && r.bottom <= innerHeight; })","equals":true},{"eval":"[...document.querySelectorAll(\u0027.run-panel button\u0027)].every(b => { const r=b.getBoundingClientRect(); const p=b.closest(\u0027.run-panel\u0027).getBoundingClientRect(); return r.left >= p.left && r.right <= p.right && b.scrollWidth <= b.clientWidth + 1; })","equals":true},{"eval":"document.querySelectorAll(\u0027[data-anchored-panel] .popover-heading\u0027).length","equals":0},{"shot":"run-picker"},{"press":"ArrowDown"},{"eval":"document.activeElement.matches(\u0027.run-models [role=menuitemradio][aria-checked=false]\u0027)","equals":true},{"click":{"role":"button","name":"High","exact":true,"within":"role:group:Effort"}},{"expect":"css:.model-trigger","text":"High"},{"click":{"role":"button","name":"Fast","exact":true,"within":"role:group:Codex speed"}},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Fast"},{"eval":"[...document.querySelectorAll(\u0027[data-anchored-panel]\u0027)].every(p => { const r=p.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= document.documentElement.clientWidth && r.bottom <= innerHeight; })","equals":true},{"shot":"speed"},{"click":{"role":"button","name":"Standard","exact":true,"within":"role:group:Codex speed"}},{"click":{"role":"button","name":"Low","exact":true,"within":"role:group:Effort"}},{"press":"Escape"},{"expect":"role:dialog:Model, account and effort","count":0}]'
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[{"resize":{"width":320,"height":568}},{"click":"role:button:Session setup"},{"click":"css:.model-trigger"},{"expect":"role:dialog:Model, account and effort","inViewport":true},{"eval":"[...document.querySelectorAll(\u0027[data-anchored-panel]\u0027)].every(p => { const r=p.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= document.documentElement.clientWidth && r.bottom <= innerHeight; })","equals":true},{"eval":"[...document.querySelectorAll(\u0027.run-panel button\u0027)].every(b => { const r=b.getBoundingClientRect(); const p=b.closest(\u0027.run-panel\u0027).getBoundingClientRect(); return r.left >= p.left && r.right <= p.right && b.scrollWidth <= b.clientWidth + 1; })","equals":true},{"eval":"document.querySelectorAll(\u0027[data-anchored-panel] .popover-heading\u0027).length","equals":0},{"resize":{"width":390,"height":844}},{"shot":"run-picker"},{"resize":{"width":320,"height":568}},{"press":"ArrowDown"},{"eval":"document.activeElement.matches(\u0027.run-models [role=menuitemradio][aria-checked=false]\u0027)","equals":true},{"click":{"role":"button","name":"High","exact":true,"within":"role:group:Effort"}},{"expect":"css:.model-trigger","text":"High"},{"click":{"role":"button","name":"Fast","exact":true,"within":"role:group:Codex speed"}},{"expect":{"css":"[aria-label=\"Codex speed\"] [aria-pressed=true]"},"text":"Fast"},{"eval":"[...document.querySelectorAll(\u0027[data-anchored-panel]\u0027)].every(p => { const r=p.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= document.documentElement.clientWidth && r.bottom <= innerHeight; })","equals":true},{"resize":{"width":390,"height":844}},{"shot":"speed"},{"resize":{"width":320,"height":568}},{"click":{"role":"button","name":"Standard","exact":true,"within":"role:group:Codex speed"}},{"click":{"role":"button","name":"Low","exact":true,"within":"role:group:Effort"}},{"press":"Escape"},{"expect":"role:dialog:Model, account and effort","count":0}]'
```

### workspace-tab-spacing

Viewports: both
Workspace tabs have separate hit areas and fit alongside the refresh action.

```sh
yv drive 'session:{{sid_edit}}' --viewport desktop --steps '[{"eval":"localStorage.setItem('"'"'yard.paneWidth'"'"','"'"'300'"'"') ?? true"},{"reload":true},{"expect":"role:button:Subagents","inViewport":true},{"eval":"(() => { const h=document.querySelector('"'"'.workspace-tabs'"'"'); const r=h.getBoundingClientRect(); const tabs=[...h.querySelectorAll('"'"'.tab'"'"')].map(b=>b.getBoundingClientRect()); return tabs.every((b,i)=>b.left>=r.left && b.right<=r.right && b.top===tabs[0].top && (!i || b.left-tabs[i-1].right>=4)); })()","equals":true},{"shot":"workspace-tabs"},{"click":"role:button:Processes"},{"expect":"role:button:Refresh processes","inViewport":true}]'
yv drive 'session:{{sid_edit}}' --viewport mobile --steps '[{"resize":{"width":320,"height":568}},{"click":"role:button:Workspace"},{"expect":"role:button:Subagents","inViewport":true},{"eval":"(() => { const h=document.querySelector('"'"'.workspace-tabs'"'"'); const r=h.getBoundingClientRect(); const tabs=[...h.querySelectorAll('"'"'.tab'"'"')].map(b=>b.getBoundingClientRect()); return tabs.every((b,i)=>b.left>=r.left && b.right<=r.right && b.top===tabs[0].top && (!i || b.left-tabs[i-1].right>=4)); })()","equals":true},{"resize":{"width":390,"height":844}},{"shot":"workspace-tabs"},{"resize":{"width":320,"height":568}},{"click":"role:button:Processes"},{"expect":"role:button:Refresh processes","inViewport":true}]'
```

### custom-schedule-options

Viewports: both
Scheduling uses app menus for the schedule and its fields.

```sh
yv drive 'new' --viewport desktop --steps '[{"click":"role:button:Automations"},{"click":"role:button:New automation"},{"expect":"css:select","count":0},{"click":"role:button:Schedule type"},{"click":"role:menuitemradio:Every week"},{"click":"role:button:Day of the week"},{"expect":"role:menuitemradio:Friday","inViewport":true},{"eval":"[...document.querySelectorAll('"'"'[data-anchored-panel]'"'"')].every(p => { const r=p.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= document.documentElement.clientWidth && r.bottom <= innerHeight; })","equals":true},{"shot":"day-options"},{"click":"role:menuitemradio:Friday"},{"expect":"role:button:Day of the week","text":"Friday"}]'
yv drive 'new' --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:Automations"},{"click":"role:button:New automation"},{"expect":"css:select","count":0},{"click":"role:button:Schedule type"},{"click":"role:menuitemradio:Every week"},{"click":"role:button:Day of the week"},{"expect":"role:menuitemradio:Friday","inViewport":true},{"eval":"[...document.querySelectorAll('"'"'[data-anchored-panel]'"'"')].every(p => { const r=p.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= document.documentElement.clientWidth && r.bottom <= innerHeight; })","equals":true},{"shot":"day-options"},{"click":"role:menuitemradio:Friday"},{"expect":"role:button:Day of the week","text":"Friday"}]'
```

### connector-host-and-refresh

Viewports: both
The connector host list uses an app menu, next to Check again (an icon button).

```sh
yv api '{"op":"host.add","name":"TEST-edge host","kind":"direct","url":"ws://127.0.0.1:9/ws"}' --wait '{"op":"hosts","hosts":[{"name":"TEST-edge host"}]}'
yv drive connectors --viewport desktop --steps '[{"expect":"role:heading:Connectors"},{"expect":"css:select","count":0},{"expect":"role:button:Check again"},{"eval":"(() => { const h=document.querySelector('"'"'.bar [aria-label=\"Connector host\"]'"'"').getBoundingClientRect(), r=document.querySelector('"'"'.bar [aria-label^=Check]'"'"').getBoundingClientRect(); return r.left>=h.right && Math.abs(r.top+r.height/2-h.top-h.height/2)<=2; })()","equals":true},{"click":"role:button:Connector host"},{"expect":"role:dialog:Connector host","inViewport":true},{"expect":"role:menuitemradio:TEST-edge host"},{"shot":"connector-host-menu"},{"click":"role:menuitemradio:TEST-edge host"},{"expect":"role:button:Connector host","text":"TEST-edge host"}]'
yv drive connectors --viewport mobile --steps '[{"expect":"role:heading:Connectors"},{"expect":"css:select","count":0},{"click":"role:button:Connector host"},{"expect":"role:dialog:Connector host","inViewport":true},{"expect":"role:menuitemradio:TEST-edge host"},{"shot":"connector-host-menu"},{"click":"role:menuitemradio:TEST-edge host"},{"expect":"role:button:Connector host","text":"TEST-edge host"}]'
```

### handover-nests-the-new-session

Viewports: both
Handover has the same model dropdown as the composer: another account or model under the same agent. The new
session appears below its parent in the sidebar, or in Archived sessions
when the parent was archived.

```sh
yv api '{"op":"account.add","engine":"codex","name":"TEST-Handover"}' --wait '{"op":"accounts"}'
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"click":"role:button:Actions for TEST-say hello"},{"click":"role:menuitem:Handover"},{"click":"css:.handover .model-trigger"},{"click":"role:menuitemradio:TEST-Handover"},{"press":"Escape"},{"expect":"role:dialog:Handover session","inViewport":true},{"shot":"handover"},{"click":{"role":"button","name":"Handover","exact":true}},{"expect":"css:.thread","text":"Handed off from Codex"},{"expect":{"role":"group","name":"Linked sessions for TEST-say hello"},"text":"TEST-Handover"},{"shot":"subsession"}]'
yv api '{"op":"session.update","sessionId":"{{sid_edit}}","archived":true}' --wait '{"op":"session","session":{"id":"{{sid_edit}}","archived":true}}'
yv drive new --viewport mobile --steps '[{"click":"role:button:Open sessions"},{"click":"role:button:New conversation options"},{"click":"role:menuitem:Archived sessions"},{"expect":"role:heading:Archived sessions"},{"click":"role:button:Actions for [edit] TEST-fix the greeting"},{"click":"role:menuitem:Handover"},{"click":"css:.handover .model-trigger"},{"click":"role:menuitemradio:Fake Deep"},{"press":"Escape"},{"expect":"role:dialog:Handover session","inViewport":true},{"shot":"handover"},{"click":{"role":"button","name":"Handover","exact":true}},{"expect":"css:.thread","text":"Handed off from Codex"},{"expect":"role:button:Session setup","text":"Fake Deep"},{"click":"role:button:Open sessions"},{"click":"role:button:New conversation options"},{"click":"role:menuitem:Archived sessions"},{"expect":"role:heading:Archived sessions"},{"expect":{"role":"group","name":"Linked sessions for [edit] TEST-fix the greeting"},"text":"Fake Deep"},{"wait":240},{"shot":"subsession"}]'
```

### filter-a-long-picker

Viewports: both
Search a language list, recover from no results, move to a match and return
focus to the original button on Escape.

```sh
yv drive settings --steps '[{"click":"role:tab:Voice"},{"click":"role:button:Spoken language"},{"fill":"label:Filter Spoken language","value":"TEST-absent"},{"expect":"css:.picker-empty","text":"No matching options"},{"fill":"label:Filter Spoken language","value":"portu"},{"expect":"role:menuitemradio","count":1},{"press":"ArrowDown"},{"eval":"document.activeElement.textContent","equals":"Português"},{"press":"Escape"},{"eval":"document.activeElement.getAttribute(\u0027aria-label\u0027)","equals":"Spoken language"}]'
```

### task-status-in-an-open-plan

Viewports: both
A status menu inside the phone’s native dialog stays interactive. Escape
dismisses the menu and keeps the plan open. Select a new status on each screen.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{plain}}","text":"[todo] TEST-Plan the migration"}' --wait '{"op":"created"}' --save todo=sessionId
yv drive 'session:{{todo}}' --viewport mobile --steps '[{"click":"css:.artifact-card-todo .artifact-open"},{"click":"role:button:Status for Write the migration"},{"expect":"role:menuitemradio:In progress","inViewport":true},{"press":"Escape"},{"expect":"role:menuitemradio:In progress","visible":false},{"click":"role:button:Status for Write the migration"},{"shot":"task-status"},{"click":"role:menuitemradio:Blocked"},{"expect":"role:button:Status for Write the migration","text":"Blocked"}]'
yv drive 'session:{{todo}}' --viewport desktop --steps '[{"click":"css:.artifact-card-todo .artifact-open"},{"click":"role:button:Status for Update the PDF"},{"expect":"role:menuitemradio:Done","inViewport":true},{"shot":"task-status"},{"click":"role:menuitemradio:Done"},{"expect":"role:button:Status for Update the PDF","text":"Done"}]'
```
