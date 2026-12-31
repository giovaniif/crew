# Connectors

The Connectors page (`#/connectors`, the plug row at the foot of the sidebar)
shows one row per service (Linear, Sentry, ...) across every engine account
on the selected host, however many accounts and sources list it: claude.ai
connectors, plugins, config files, project `.mcp.json`, for Codex ChatGPT
apps, and the set Crew holds itself for OpenCode, Grok and Gemini, which
cannot sign a server in. Rows stand in three groups. Needs you: an account
that is logged out, or a service that is not working on some account, with the
server's error and Retry. Connected: working on at least one account.
Available: listed but never signed in, then the catalog (Linear first) that
nobody lists yet. Add server, in the header, takes any other address.

A row has the service's mark (or its initial), one line on what it is for, and
where it is connected. "Connectors by account" narrows the page to one
account, and search matches names, descriptions and sources.

Connect signs the service in inside its row. With more than one account that
could have it, it asks which first, then walks them one after another: added
to the account's own config where it is missing, then the CLI's own sign-in
(a claude.ai connector opens claude.ai and connects by itself; a server that
redirects to a page on the host asks for that page's address to be pasted
back). A wrong address is refused with the CLI's reason and Try again. A
ChatGPT app links to chatgpt.com. A row opens the service's dialog: each
account's state with Connect, Retry and Remove (Turn off for a server that
comes with a Claude Code plugin), and which mates and automations may use it.
After a sign-in the account's running Claude sessions
dial the server again.

A session that needs a service it cannot reach asks for it with Crew's
`request_connector` tool: a connect card in the conversation, signed in there
or skipped, after which the agent goes on by itself.

A tool with a widget (`_meta.ui.resourceUri`) shows it in the thread under its
call, in a frame with `sandbox="allow-scripts"`, and keeps it in view when the
turn folds, between "Worked for" and the answer.

The fakes: Claude's `connectors` mode lists `claude.ai Datadog` (signs in 1 s
after Connect), `plugin:engineering:sentry` (pasted address with `code=`),
`chart` and a failed `plugin:engineering:gmail`; Codex lists `chart`,
`fake-oauth` (a real loopback redirect page) and the ChatGPT app GitHub. A
`[chart]` prompt makes either engine call `chart`'s `show_chart`
(tools/verify/fakes/mcp-chart). `tools/verify/fakes/mcp-oauth` is a remote MCP server that
signs in with OAuth, for the connectors Crew holds.

## Setup

```sh
D=$(mktemp -d /tmp/yv-fake-oauth-XXXXXX)
bun tools/verify/fakes/mcp-oauth --port-file "$D/port" > "$D/log" 2>&1 < /dev/null &
echo $! > "$D/pid"
for i in $(seq 100); do [ -s "$D/port" ] && break; sleep 0.1; done
yv iso up
yv iso seed
yv var set oauth_dir "$D"
yv var set oauth "http://127.0.0.1:$(cat "$D/port")"
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{plain}}","text":"[chart] TEST-p95 latency for checkout"}' --wait '{"op":"event","event":{"type":"turn_completed"}}'
yv api '{"op":"session.create","engine":"claude","model":"claude-haiku-5-5","effort":"low","cwd":"{{plain}}","text":"[chart] TEST-claude chart"}' --wait '{"op":"event","event":{"type":"turn_completed"}}'
```

## Cleanup

```sh
D=$(v oauth_dir)
yv iso down
kill "$(cat "$D/pid")" 2>/dev/null || true
rm -rf "$D"
```

## Recipes

### connectors-page

Viewports: both
The plug row opens the page. Needs you holds Gmail, Not working with its
error and Retry. Connected holds chart, on 2 of the 3
accounts; its dialog says it shows widgets. Available offers Datadog and Sentry (listed on Claude, signed out),
fake-oauth and the catalog (Linear first of those nobody lists), and the
header has Add server; GitHub, a ChatGPT app, links to ChatGPT.

```sh
yv drive connectors --steps '[{"expect":"role:heading:Connectors"},{"expect":"css:.page-group:has(h2:text-is(\"Connected\")) .service-line","count":1},{"expect":"css:.page-group:has(h2:text-is(\"Needs you\")) .service-line","count":1},{"expect":{"css":".page-group:has(h2:text-is(\"Needs you\")) .service-line","hasText":"Gmail"},"text":"No URL configured for this server"},{"expect":{"css":".service-line","hasText":"Gmail"},"text":"Not working"},{"expect":{"css":".page-group:has(h2:text-is(\"Connected\")) .service-line","hasText":"chart"},"text":"chart"},{"expect":{"css":".service-line","hasText":"chart"},"text":"2 of 3 accounts"},{"expect":"role:button:Connect Datadog"},{"expect":"role:button:Connect Sentry"},{"expect":"role:button:Connect Linear"},{"expect":"role:button:Connect fake-oauth"},{"expect":"role:link:Connect GitHub on ChatGPT"},{"expect":"role:button:Add server","enabled":true},{"eval":"document.documentElement.scrollWidth <= document.documentElement.clientWidth","equals":true},{"shot":"page"},{"click":"role:button:Details of chart"},{"expect":"role:dialog:chart","text":"shows widgets in the chat"}]'
```

### all-accounts-render-together

Viewports: both
The all-accounts catalog stays in a loading state while a slow login is
still checking. It appears as one list when the last account answers. On
refresh, the completed list stays available while the accounts are checked.

```sh
yv iso up --name map-connectors-batch --env YARD_TEST_CLAUDE_CONNECTORS_MS=6000
trap 'yv iso down --name map-connectors-batch >/dev/null' EXIT
yv drive connectors --iso map-connectors-batch --out .verify/connectors-account-batch --steps '[{"expect":"role:button:Checking…"},{"wait":1000},{"shot":"while-checking"},{"expect":"role:link:Connect GitHub on ChatGPT","count":0},{"expect":"css:.service-line","count":0},{"expect":"text:Checking connectors…"},{"expect":"role:link:Connect GitHub on ChatGPT"},{"expect":{"css":".service-line","hasText":"Gmail"}},{"expect":"role:button:Check again","enabled":true},{"shot":"all-accounts-ready"},{"click":"role:button:Check again"},{"expect":"role:button:Checking…"},{"expect":{"css":".service-line","hasText":"Gmail"}},{"expect":"role:link:Connect GitHub on ChatGPT"},{"expect":"role:button:Check again","enabled":true}]'
```

### slow-engine-does-not-block-connectors

Viewports: both
Codex and Crew-held connectors are usable in their own account views
while Claude is still checking. Search still works within those views.

```sh
yv iso up --name map-connectors-slow --env YARD_TEST_CLAUDE_CONNECTORS_MS=6000
trap 'yv iso down --name map-connectors-slow >/dev/null' EXIT
yv drive connectors --iso map-connectors-slow --steps '[{"expect":"role:button:Checking…"},{"click":"role:button:Connectors by account"},{"click":{"role":"menuitemradio","name":"OpenCode · Grok · Gemini"}},{"expect":"role:button:Connect Linear"},{"click":"role:button:Connectors by account"},{"click":{"role":"menuitemradio","name":"Codex","exact":true}},{"fill":"label:Search connectors","value":"GitHub"},{"expect":"role:link:Connect GitHub on ChatGPT"},{"expect":"role:button:Checking…"},{"shot":"codex-ready-while-claude-checks"}]'
```

### one-account-at-a-time

Viewports: both
The account select narrows the page to one account. Codex has no Gmail and
no Datadog; the set Crew holds for OpenCode, Grok and Gemini starts
empty, with the catalog to connect. On a phone search and the select share one row.

```sh
yv drive connectors --steps '[{"click":"role:button:Connectors by account"},{"click":{"role":"menuitemradio","name":"Codex","exact":true}},{"expect":{"css":".service-line","hasText":"Gmail"},"count":0},{"expect":{"css":".page-group:has(h2:text-is(\"Connected\")) .service-line","hasText":"chart"}},{"expect":"role:button:Connect Datadog"},{"expect":"role:button:Connect fake-oauth"},{"click":"role:button:Connectors by account"},{"click":{"role":"menuitemradio","name":"Claude","exact":true}},{"expect":{"css":".service-line","hasText":"Gmail"},"text":"Not working"},{"expect":"role:button:Connect fake-oauth","count":0},{"click":"role:button:Connectors by account"},{"click":{"role":"menuitemradio","name":"OpenCode · Grok · Gemini"}},{"expect":"css:.page-group:has(h2:text-is(\"Connected\"))","count":0},{"expect":"css:.page-group:has(h2:text-is(\"Needs you\"))","count":0},{"expect":"role:button:Connect Linear"},{"eval":"(() => { const tops = [...document.querySelector(\".page-tools\").children].map((c) => { const r = c.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }); return tops.length === 2 && tops[0] === tops[1]; })()","equals":true},{"shot":"held-empty"},{"click":"role:button:Connectors by account"},{"click":{"role":"menuitemradio","name":"All accounts","exact":true}},{"expect":{"css":".page-group:has(h2:text-is(\"Connected\")) .service-line","hasText":"chart"}},{"expect":{"css":".page-group:has(h2:text-is(\"Needs you\")) .service-line","hasText":"Gmail"}}]'
```

### search

Viewports: both
Search matches a service's name, what it is for and where it comes from, and
says so when nothing matches.

```sh
yv drive connectors --steps '[{"fill":"label:Search connectors","value":"datadog"},{"expect":"css:.service-line","count":1},{"expect":"css:.service-line","text":"Datadog"},{"fill":"label:Search connectors","value":"engineering plugin"},{"expect":{"css":".service-line","hasText":"Gmail"}},{"expect":{"css":".service-line","hasText":"Sentry"}},{"expect":"css:.service-line","count":2},{"fill":"label:Search connectors","value":"no-such-service"},{"expect":"text:No connectors match your search.","visible":true},{"shot":"empty-search"},{"click":"role:button:Clear search"},{"expect":{"css":".page-group:has(h2:text-is(\"Connected\")) .service-line","hasText":"chart"}},{"expect":{"css":".page-group:has(h2:text-is(\"Needs you\")) .service-line","hasText":"Gmail"}}]'
```

### retry-a-failed-server

Retry on a Not working row asks the account to dial the server again and
lists the servers afresh. The fake's gmail has no URL, so it stays Not working
with the same error, and the click raises no error. The daemon's side is read
back: `mcp.reconnect` answers with a new `mcp` listing for the account.

```sh
yv drive connectors --steps '[{"expect":{"css":".service-line","hasText":"Gmail"},"text":"Not working"},{"click":{"css":".service-line:has-text(\"Gmail\") button","hasText":"Retry"}},{"wait":1500},{"expect":{"css":".service-line","hasText":"Gmail"},"text":"No URL configured for this server"},{"expect":{"css":".service-line:has-text(\"Gmail\") button","hasText":"Retry"}},{"shot":"retry-failed"}]'
yv api '{"op":"mcp.reconnect","engine":"claude","server":"plugin:engineering:gmail"}' --wait '{"op":"mcp","engine":"claude","servers":[{"name":"plugin:engineering:gmail","status":"failed"}]}'
```

### a-row-opens-its-dialog

Viewports: both
A row opens the service's dialog, inside the viewport at both sizes. It lists each account with how the service stands
there, and Escape closes it. An Available row opens one too, with Connect per
account.

```sh
yv drive connectors --steps '[{"click":"role:button:Details of chart"},{"expect":"role:dialog:chart","inViewport":true},{"expect":{"css":".dialog .page-row","hasText":"Claude"},"text":"Connected"},{"expect":{"css":".dialog .page-row","hasText":"Codex"},"text":"Connected"},{"expect":{"css":".dialog .page-row","hasText":"OpenCode · Grok · Gemini"},"text":"Held by Crew"},{"shot":"sheet"},{"press":"Escape"},{"expect":"role:dialog:chart","count":0},{"click":"role:button:Details of Datadog"},{"expect":"role:dialog:Datadog","inViewport":true},{"expect":"role:button:Connect Datadog for Claude"},{"expect":"role:button:Connect Datadog for Codex"},{"click":"role:button:Close"},{"expect":"role:dialog:Datadog","count":0}]'
```

### claude-sign-in

Viewports: desktop
Connect on Datadog asks which accounts first (it could be added to Codex and
to Crew's set too); with Claude alone it connects by itself and the row
says so until dismissed. Sentry asks for the address: Finish is muted until
one is typed (`.btn` once had no disabled style, #175), one without `code=`
is refused with Claude Code's reason, then the right one connects it. Both
rows then stand under Connected.

```sh
yv drive connectors --viewport desktop --allow-errors --steps '[{"click":"role:button:Connect Datadog"},{"expect":"css:.cx-flow","text":"Connect for"},{"shot":"pick-accounts"},{"click":{"css":".cx-flow label","hasText":"Codex"}},{"click":{"css":".cx-flow label","hasText":"OpenCode · Grok · Gemini"}},{"click":"role:button:Continue"},{"expect":{"css":".service-line","hasText":"Datadog"},"text":"Running sessions have it now"},{"shot":"datadog-connected"},{"click":{"css":".service-line:has-text(\"Datadog\") button","hasText":"Dismiss"}},{"expect":{"css":".page-group:has(h2:text-is(\"Connected\")) .service-line","hasText":"Datadog"},"text":"Claude"},{"click":"role:button:Connect Sentry"},{"click":{"css":".cx-flow label","hasText":"Codex"}},{"click":{"css":".cx-flow label","hasText":"OpenCode · Grok · Gemini"}},{"click":"role:button:Continue"},{"expect":"role:link:Open the sign-in page"},{"expect":{"css":".service-line","hasText":"Sentry"},"text":"paste that page"},{"expect":"role:button:Finish","enabled":false},{"eval":"(() => { const f = [...document.querySelectorAll(\"button.btn\")].find((b) => b.textContent.trim() === \"Finish\"); const live = [...document.querySelectorAll(\"button.btn\")].find((b) => b !== f && !b.disabled && b.getClientRects().length); return String(getComputedStyle(f).color !== getComputedStyle(live).color); })()","equals":"true"},{"shot":"sentry-paste"},{"fill":"label:Address of the page that did not load","value":"http://localhost:39999/callback"},{"click":"role:button:Finish"},{"expect":{"css":".service-line","hasText":"Sentry"},"text":"missing authorization code"},{"click":{"css":".service-line:has-text(\"Sentry\") button","hasText":"Try again"}},{"fill":"label:Address of the page that did not load","value":"http://localhost:39999/callback?code=TEST"},{"click":"role:button:Finish"},{"expect":{"css":".service-line","hasText":"Sentry"},"text":"Running sessions have it now"},{"click":{"css":".service-line:has-text(\"Sentry\") button","hasText":"Dismiss"}},{"expect":"css:.page-group:has(h2:text-is(\"Connected\")) .service-line","count":3},{"shot":"claude-signed-in"}]'
```

### codex-sign-in-pasted

Viewports: desktop
fake-oauth is on Codex alone, so Connect goes straight to its sign-in. Its
page redirects to a loopback page on the host; pasting that address finishes
it through yardd.

```sh
yv drive connectors --viewport desktop --steps '[{"click":"role:button:Connect fake-oauth"},{"expect":{"css":".service-line","hasText":"fake-oauth"},"text":"paste that page"},{"eval":"(() => { const a = [...document.querySelectorAll(\"a\")].find((x) => x.textContent.includes(\"Open the sign-in page\")); const cb = new URL(a.href).searchParams.get(\"redirect_uri\") + \"?code=TEST-code&state=s1\"; const i = document.querySelector(\"input[aria-label=\\\"Address of the page that did not load\\\"]\"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, \"value\").set.call(i, cb); i.dispatchEvent(new Event(\"input\", { bubbles: true })); return cb.startsWith(\"http://127.0.0.1:\"); })()","equals":true},{"click":"role:button:Finish"},{"expect":{"css":".service-line","hasText":"fake-oauth"},"text":"Running sessions have it now"},{"click":{"css":".service-line:has-text(\"fake-oauth\") button","hasText":"Dismiss"}},{"expect":{"css":".page-group:has(h2:text-is(\"Connected\")) .service-line","hasText":"fake-oauth"},"text":"Codex"},{"shot":"codex-signed-in"}]'
```

### connect-linear-on-two-accounts

Viewports: desktop
Linear is in nobody's config. Connect, with Claude and Codex ticked, adds it
to each and walks their sign-ins one after the other in the same row: Claude
(a pasted address), then Codex (its loopback page). The row then reads 2 of
3 accounts. In its dialog, Remove on Claude's row asks first (Confirm), then
takes it out of Claude's config; Codex keeps it.

```sh
yv drive connectors --viewport desktop --steps '[{"click":"role:button:Connect Linear"},{"click":{"css":".cx-flow label","hasText":"OpenCode · Grok · Gemini"}},{"click":"role:button:Continue"},{"expect":{"css":".service-line","hasText":"Linear"},"text":"Claude · 1 of 2"},{"expect":{"css":".service-line","hasText":"Linear"},"text":"paste that page"},{"fill":"label:Address of the page that did not load","value":"http://localhost:39998/callback?code=TEST"},{"click":"role:button:Finish"},{"expect":{"css":".service-line","hasText":"Linear"},"text":"Codex · 2 of 2"},{"expect":"role:link:Open the sign-in page"},{"eval":"(() => { const a = [...document.querySelectorAll(\"a\")].find((x) => x.textContent.includes(\"Open the sign-in page\")); const cb = new URL(a.href).searchParams.get(\"redirect_uri\") + \"?code=TEST-code&state=s1\"; const i = document.querySelector(\"input[aria-label=\\\"Address of the page that did not load\\\"]\"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, \"value\").set.call(i, cb); i.dispatchEvent(new Event(\"input\", { bubbles: true })); return cb.startsWith(\"http://127.0.0.1:\"); })()","equals":true},{"click":"role:button:Finish"},{"expect":{"css":".service-line","hasText":"Linear"},"text":"Running sessions have it now"},{"click":{"css":".service-line:has-text(\"Linear\") button","hasText":"Dismiss"}},{"expect":{"css":".service-line","hasText":"Linear"},"text":"2 of 3 accounts"},{"shot":"linear-two-accounts"},{"click":"role:button:Details of Linear"},{"expect":{"css":".dialog .page-row","hasText":"Claude"},"text":"Your config"},{"click":"role:button:Remove Linear from Claude"},{"click":"role:button:Confirm removing Linear from Claude"},{"expect":{"css":".dialog .page-row","hasText":"Claude"},"text":"Not added"},{"expect":{"css":".dialog .page-row","hasText":"Codex"},"text":"Connected"},{"shot":"linear-removed-from-claude"}]'
```

### double-click-on-remove-only-asks

Viewports: both
A double click on Remove in a connector's dialog leaves "Confirm" up and keeps
the connector. Remove turns into Confirm in the same button, so the second
click of a double click lands on it; it used to answer it and the connector
went at once (like #519 for a session's Delete). The eval sends what a browser
sends for a double click: two mousedown, mouseup, click runs at the same
point, the second with `detail: 2`. Runs after connect-linear-on-two-accounts,
which leaves Linear on Codex.

```sh
yv drive connectors --steps '[{"click":"role:button:Details of Linear"},{"expect":"role:button:Remove Linear from Codex"},{"eval":"(async () => { const b = [...document.querySelectorAll(\"button\")].find((x) => x.getAttribute(\"aria-label\") === \"Remove Linear from Codex\"); b.scrollIntoView({ block: \"center\" }); const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const click = (el, detail) => { for (const type of [\"mousedown\", \"mouseup\", \"click\"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0, clientX: x, clientY: y, detail })); }; click(b, 1); await new Promise((res) => setTimeout(res, 0)); const second = document.elementFromPoint(x, y).closest(\"button\"); const label = second ? second.textContent : \"none\"; second && click(second, 2); await new Promise((res) => setTimeout(res, 300)); return label + \"|\" + [...document.querySelectorAll(\".dialog .page-row\")].find((row) => row.textContent.includes(\"Codex\")).textContent.includes(\"Connected\"); })()","equals":"Confirm|true"},{"expect":"role:button:Confirm removing Linear from Codex"},{"shot":"confirm-still-up"}]'
```

### your-own-server

Viewports: both
Add server takes a name and an https address for one account. A plain
`http://` address is refused before anything is sent, with the button off;
Crew's own set also takes a server on the host itself. Cancel sends
nothing.

```sh
yv drive connectors --steps '[{"click":"role:button:Add server"},{"expect":"role:dialog:Add your own server","inViewport":true},{"expect":"role:button:Add and sign in","enabled":false},{"fill":"label:Connector name","value":"metabase"},{"fill":"label:Connector address","value":"http://metabase.local/mcp"},{"expect":"role:dialog:Add your own server","text":"https://"},{"expect":"role:button:Add and sign in","enabled":false},{"fill":"label:Connector address","value":"http://127.0.0.1:9/mcp"},{"expect":"role:button:Add and sign in","enabled":false},{"click":"role:button:Account for the new connector"},{"click":"role:menuitemradio:OpenCode · Grok · Gemini"},{"expect":"role:button:Add and sign in","enabled":true},{"shot":"own-server"},{"click":"role:button:Cancel"},{"expect":"role:dialog:Add your own server","count":0},{"expect":{"css":".service-line","hasText":"metabase"},"count":0}]'
```

### held-by-crew

Viewports: desktop
OpenCode, Grok and Gemini cannot sign a server in, so Crew holds
connectors for them. A server added to that set (the fake OAuth server from
Setup) stands under Available, signed out. Its sign-in is yardd's own: the
authorize page redirects to yardd's loopback page, which the isolated browser
may not open, so the recipe follows it with curl, as a browser on the host
would. The row then stands under Connected, its dialog has the server's 2 tools, held by
Crew, and the server saw one registration and one authorization.

```sh
yv api '{"op":"mcp.add","engine":"crew","name":"TEST-issues","url":"'"$(v oauth)"'/mcp"}' --wait '{"op":"mcp.change","engine":"crew","name":"TEST-issues","state":"done"}'
yv drive connectors --viewport desktop --steps '[{"expect":"role:button:Connect TEST-issues"},{"click":"role:button:Details of TEST-issues"},{"expect":{"css":".dialog .page-row","hasText":"OpenCode · Grok · Gemini"},"text":"Held by Crew"},{"shot":"held-signed-out"}]'
yv api '{"op":"mcp.auth","engine":"crew","server":"TEST-issues"}' --wait '{"op":"mcp.auth","engine":"crew","state":"open"}' --save held_auth=url
curl -sf -L "$(v held_auth)" | grep -q "TEST-issues is connected"
yv drive connectors --viewport desktop --steps '[{"expect":{"css":".page-group:has(h2:text-is(\"Connected\")) .service-line","hasText":"TEST-issues"},"text":"OpenCode · Grok · Gemini"},{"click":"role:button:Details of TEST-issues"},{"expect":"role:dialog:TEST-issues","text":"2 tools"},{"expect":{"css":".dialog .page-row","hasText":"OpenCode · Grok · Gemini"},"text":"Connected"},{"expect":"role:button:Remove TEST-issues from OpenCode · Grok · Gemini"},{"shot":"held-connected"}]'
test "$(curl -sf "$(v oauth)/state" | jq -c '[.registrations,.authorizations]')" = "[1,1]"
```

### connect-card-in-a-conversation

Viewports: desktop
A session that needs a service asks with Crew's `request_connector`
tool (the scripted engines call it from `[[tool …]]`). Its turn ends, the row
reads Needs connector, and the card stands under its answer with the reason.
Notion is in nobody's config: Connect adds it to the session's account and
signs it in there, in the card. The card folds to one line, the mark goes, and
the agent's next turn starts by itself with yardd's word that it is connected
(the fake echoes it).

```sh
yv api '{"op":"session.create","engine":"claude","model":"claude-haiku-5-5","effort":"low","cwd":"{{plain}}","text":"TEST-read the launch plan [[tool request_connector {\"service\":\"Notion\",\"reason\":\"To read the TEST-launch plan.\"}]]"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save sid_connect=sessionId
yv state --expect '{"sessions":[{"id":"{{sid_connect}}","status":"idle","needsConnector":[{"service":"Notion"}]}]}'
yv drive 'session:{{sid_connect}}' --viewport desktop --steps '[{"expect": "css:.connect", "text": "Connect Notion"}, {"expect": "css:.connect", "text": "To read the TEST-launch plan."}, {"expect": "css:.connect", "text": "Claude on"}, {"expect": {"css": ".session-row.active .row-status"}, "text": "Needs connector"}, {"shot": "asked"}, {"click": "role:button:Connect Notion"}, {"expect": "role:link:Open the sign-in page"}, {"shot": "signing-in"}, {"fill": "label:Address of the page that did not load", "value": "http://localhost:39997/callback?code=TEST"}, {"click": "role:button:Finish"}, {"expect": "css:.connect-line", "text": "Notion connected"}, {"expect": "css:.thread", "text": "Echo: Notion is connected now."}, {"expect": "css:.connect", "count": 0}, {"shot": "connected"}]'
yv state --expect '{"sessions":[{"id":"{{sid_connect}}","status":"idle","needsConnector":null}]}'
```

### connect-card-skipped

Viewports: both
Not now answers the card without connecting: it folds to a line that says so,
and the agent is told and goes on. A Codex session asks the same way.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{plain}}","text":"TEST-check the funnel [[tool request_connector {\"service\":\"PostHog\",\"reason\":\"To read the TEST-signup funnel.\"}]]"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save sid_skip=sessionId
yv drive 'session:{{sid_skip}}' --viewport mobile --steps '[{"expect": "css:.connect", "text": "Connect PostHog"}, {"expect": "css:.connect", "inViewport": true}, {"shot": "asked"}, {"click": "role:button:Not now"}, {"expect": "css:.connect-line", "text": "PostHog not connected. The agent was told."}, {"expect": "css:.thread", "text": "Echo: The user chose not to connect PostHog for now."}, {"shot": "skipped"}]'
yv drive 'session:{{sid_skip}}' --viewport desktop --steps '[{"expect": "css:.connect-line", "text": "PostHog not connected. The agent was told."}, {"expect": "css:.connect", "count": 0}]'
```

### github-says-it-connected

Viewports: both
Connecting GitHub moves its row from Available to Connected while the dialog
is open. The dialog stays and says so, with the warning that git could not be
set up (the fake gh has no user to name the commits after). Its menu
disconnects it after a second click.

```sh
for vp in desktop mobile; do
  yv drive connectors --viewport "$vp" --steps '[{"click":"role:button:Connect GitHub"},{"expect":"role:dialog:Connect GitHub","text":"AB12-CD34"},{"expect":{"css":"section","hasText":"Connected"},"text":"test-octo","timeout":20000},{"expect":"role:dialog:Connect GitHub","text":"GitHub is connected"},{"expect":"role:dialog:Connect GitHub","text":"git is not set up"},{"shot":"connected"},{"click":"role:button:Close"},{"expect":"role:dialog:Connect GitHub","count":0},{"eval":"(document.querySelector(\"[aria-label=\\\"GitHub actions\\\"]\").scrollIntoView({block:\"center\"}), true)","equals":true},{"wait":400},{"click":"role:button:GitHub actions"},{"expect":"role:menuitem:Change account"},{"click":"role:menuitem:Disconnect"},{"wait":600},{"click":"role:menuitem:Click again to disconnect"},{"expect":"role:button:Connect GitHub"}]'
done
```

### asked-for-on-the-page

Viewports: desktop
What a session waits on also stands on the Connectors page, so a request is
not lost in a thread nobody has open: the sidebar's Connectors row carries a
dot, and the service's row is under Needs you, with the
conversation that asked and a Connect of its own. Connecting it there tells
the session, as its own card would: its card folds to "connected" and the
agent goes on.

```sh
yv api '{"op":"session.create","engine":"claude","model":"claude-haiku-5-5","effort":"low","cwd":"{{plain}}","text":"TEST-check the deploy [[tool request_connector {\"service\":\"Vercel\",\"reason\":\"To read the TEST-deploy logs.\"}]]"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save sid_asked=sessionId
yv drive connectors --viewport desktop --steps '[{"expect":"css:.sidebar-foot [aria-label=\"A session asks for a connector\"]"},{"expect":{"css":".page-group:has(h2:text-is(\"Needs you\")) .service-line","hasText":"Vercel"},"text":"Asked for by"},{"expect":{"css":".service-line","hasText":"Vercel"},"text":"TEST-check the deploy"},{"shot":"asked-for"},{"click":"role:button:Connect Vercel"},{"click":{"css":".cx-flow label","hasText":"Codex"}},{"click":{"css":".cx-flow label","hasText":"OpenCode · Grok · Gemini"}},{"click":"role:button:Continue"},{"expect":"role:link:Open the sign-in page"},{"fill":"label:Address of the page that did not load","value":"http://localhost:39996/callback?code=TEST"},{"click":"role:button:Finish"},{"expect":{"css":".service-line","hasText":"Vercel"},"text":"Running sessions have it now"},{"expect":"css:.service-line:has-text(\"Vercel\") .service-ask","count":0},{"expect":"css:.sidebar-foot [aria-label=\"A session asks for a connector\"]","count":0},{"shot":"answered-from-the-page"}]'
yv drive 'session:{{sid_asked}}' --viewport desktop --steps '[{"expect": "css:.connect-line", "text": "Vercel connected"}, {"expect": "css:.thread", "text": "Echo: Vercel is connected now."}]'
```

### asked-for-while-another-account-has-it

Viewports: both
A session on Claude asks for Linear, which only Codex has. The service moves to
Needs you and has a Connect of its own, though it is connected elsewhere. Runs
after connect-linear-on-two-accounts, which leaves Linear on Codex.

```sh
yv api '{"op":"session.create","engine":"claude","model":"claude-haiku-5-5","effort":"low","cwd":"{{plain}}","text":"TEST-check the ticket [[tool request_connector {\"service\":\"Linear\",\"reason\":\"To read the TEST-ticket.\"}]]"}' --wait '{"op":"event","event":{"type":"turn_completed"}}' --save sid_elsewhere=sessionId
yv drive connectors --steps '[{"expect":{"css":".page-group:has(h2:text-is(\"Needs you\")) .service-line","hasText":"Linear"},"text":"TEST-check the ticket"},{"expect":"role:button:Connect Linear"},{"shot":"asked-elsewhere"},{"click":"role:button:Connect Linear"},{"expect":{"css":".service-line","hasText":"Linear"},"text":"Claude"}]'
yv api '{"op":"session.delete","sessionId":"{{sid_elsewhere}}"}' --wait '{"op":"session.deleted"}'
```

### search-finds-slack

Viewports: both
Searching for Slack shows its groups instead of saying nothing matches.

```sh
yv drive connectors --steps '[{"fill":"label:Search connectors","value":"slack"},{"expect":"role:heading:Mates in Slack"},{"expect":"text:No connectors match your search.","count":0},{"fill":"label:Search connectors","value":"zzz"},{"expect":"text:No connectors match your search."},{"expect":"role:heading:Mates in Slack","count":0}]'
```

### an-agent-asks-and-the-owner-allows

Viewports: desktop
An agent's connectors are the owner's to set, and a new agent starts with
none. chart is connected on its account but off for it, so its request reads
"Let TEST-Triage use chart?": Allow adds chart to the agent's list and tells
it to go on. The connector's dialog shows the same list from the other side,
under Who may use it: the switch is now on, and turning it off takes chart
away from the agent again.

```sh
yv api '{"op":"agent.save","agent":{"name":"TEST-Triage","engine":"claude","model":"claude-haiku-5-5","effort":"low","color":"blue","about":"TEST-triages alerts"},"ref":"cx-agent"}' --wait '{"op":"agent.saved"}' --save triage=agent.id
yv api '{"op":"agent.ask","agentId":"{{triage}}","text":"TEST-draw it [[tool request_connector {\"service\":\"chart\",\"reason\":\"To draw the TEST-latency chart.\"}]]"}' --wait '{"op":"event","event":{"type":"turn_completed"}}'
yv drive agents --viewport desktop --steps '[{"click":"role:button:Message TEST-Triage"},{"expect":"css:.connect","text":"Let TEST-Triage use chart?"},{"expect":"css:.connect","text":"off for this agent"},{"shot":"agent-asks"},{"click":"role:button:Allow"},{"expect":"css:.connect-line","text":"chart connected"},{"expect":"css:.thread","text":"Echo: chart is connected now."},{"shot":"agent-allowed"}]'
yv drive connectors --viewport desktop --steps '[{"click":"role:button:Details of chart"},{"expect":"role:dialog:chart","text":"Who may use it"},{"eval":"document.querySelector(\"[aria-label=\\\"TEST-Triage may use chart\\\"]\").getAttribute(\"aria-checked\")","equals":"true"},{"shot":"who-may-use-it"},{"click":{"role":"switch","name":"TEST-Triage may use chart"}},{"expect":"css:[aria-label=\"TEST-Triage may use chart\"][aria-checked=\"false\"]"}]'
```

### codex-chart

The `[chart]` session shows the chart under its call in a sandboxed frame,
outside the folded work, above "Here is the chart.".

```sh
yv drive 'session:TEST-p95 latency' --allow-errors --steps '[{"expect":"css:.thread","text":"Here is the chart."},{"expect":{"css":".fold-row"}},{"expect":"css:.widget iframe.widget-frame[sandbox=\"allow-scripts\"]"},{"expect":{"css":".widget iframe"},"inViewport":true},{"wait":1000},{"shot":"chart"}]'
```

### codex-notion-preview

Viewports: both
A hosted Notion widget waits for the user to open its preview. Its own frame
stays opaque while its Notion child frame can keep its HTTPS origin. The
widget can request load reporting and embed setup together after the user opens
the preview. If the setup callback omits the page ID, it uses the panel's page.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{plain}}","text":"[notion-panel] TEST-hosted Notion"}' --wait '{"op":"created"}' --save notion_sid=sessionId
yv drive 'session:{{notion_sid}}' --steps '[
  {"expect":"role:button:Open Notion preview"},
  {"expect":"css:iframe.widget-frame","count":0},
  {"click":"role:button:Open Notion preview"},
  {"expect":"css:iframe.widget-frame[src^=data][sandbox*=allow-same-origin]"},
  {"eval":"document.querySelector(\"iframe.widget-frame\").contentDocument === null","equals":true},
  {"expect":"css:iframe.widget-frame[style*=\"96px\"]"},
  {"expect":"css:.widget-status","count":0},
  {"shot":"notion-preview"}
]'
grep -F 'hosted widget tool notion.notion-report-page-load' "$(v fake)/codex.log"
grep -F 'hosted widget tool notion.notion-prepare-embed-session TEST-page' "$(v fake)/codex.log"
```

### claude-chart

The same for a Claude session.

```sh
yv drive 'session:TEST-claude chart' --allow-errors --steps '[{"expect":"css:.thread","text":"Here is the chart."},{"expect":{"css":".fold-row"}},{"expect":"css:.widget iframe.widget-frame[sandbox=\"allow-scripts\"]"},{"expect":{"css":".widget iframe"},"inViewport":true},{"wait":1000},{"shot":"chart"}]'
```

### widget-calls-and-sandbox (manual: `yv drive` cannot reach inside a frame)

Inside each chart, "More
points" goes through `widget.call` to the server and redraws with 12 points;
"Open docs" opens a new tab; the widget's `fetch` is blocked by its CSP and it
cannot read `window.parent.document` (SecurityError). Checked with a Playwright
script against `iso` on 2026-11-16; yardd's side is covered by
`apps/daemon/tests/connectors.rs`.

### many-services-stay-findable

Viewports: both
An account with many servers shows a row for each, with no pages to step
through: search is how one is found. A very long name stays inside its row
and the page does not scroll sideways.

```sh
yv iso up --name map-connectors-many
bun -e 'const fs=require("node:fs"); fs.writeFileSync(process.argv[1]+"/claude-mcp.txt", Array.from({length:21},(_,i)=>"TEST-service-"+String(i).padStart(2,"0")+(i===20?"-very-long-service-name".repeat(6):"")+" https://example.com/mcp").join("\n")+"\n")' "$(yv var get fake --iso map-connectors-many | jq -r .value)"
yv drive connectors --iso map-connectors-many --steps '[{"click":"role:button:Connectors by account"},{"click":{"role":"menuitemradio","name":"Claude","exact":true}},{"expect":{"css":".service-line","hasText":"TEST-service"},"count":21},{"expect":{"css":".service-line","hasText":"TEST-service-20"},"inViewport":false},{"fill":"label:Search connectors","value":"TEST-service-20"},{"expect":{"css":".service-line","hasText":"TEST-service"},"count":1},{"eval":"document.documentElement.scrollWidth <= document.documentElement.clientWidth","equals":true},{"eval":"(() => { const c = [...document.querySelectorAll(\".service-line\")].find((x) => x.textContent.includes(\"TEST-service-20\")).getBoundingClientRect(); return c.left >= 0 && c.right <= innerWidth; })()","equals":true},{"shot":"long-service-name"},{"fill":"label:Search connectors","value":""},{"expect":{"css":".service-line","hasText":"TEST-service"},"count":21},{"shot":"many-services"}]'
yv iso down --name map-connectors-many
```

### turn-off-a-plugins-server

Viewports: both
A server that comes with a Claude Code plugin is in nobody's config, so its
row offers Turn off instead of Remove. It asks first and says the whole plugin
goes, with its skills and its other connectors, on a line of its own, so the
button stays under the pointer (the desktop eval). Confirmed, the plugin
is off for that account: the broken Gmail row leaves Needs you, and Sentry,
from the same plugin, is only in the catalog. Runs last, since the fake's
plugin stays off.

```sh
yv drive connectors --viewport mobile --steps '[{"click": "role:button:Details of Gmail"}, {"expect": "role:dialog:Gmail", "inViewport": true}, {"click": "role:button:Turn off the engineering plugin for Claude"}, {"expect": "role:button:Confirm turning off the engineering plugin for Claude", "inViewport": true}, {"expect": {"css": "[role=dialog] .page-row", "hasText": "Claude"}, "text": "Turns off the whole engineering plugin"}, {"shot": "turn-off-asks"}, {"click": {"css": "[role=dialog] button[aria-label=Close]"}}, {"expect": {"css": ".service-line", "hasText": "Gmail"}, "text": "Not working"}]'
yv drive connectors --viewport desktop --steps '[{"click": "role:button:Details of Gmail"}, {"eval": "(() => { const b = [...document.querySelectorAll(\"button\")].find((x) => (x.getAttribute(\"aria-label\") || \"\").includes(\"the engineering plugin for Claude\")); window.turnOffTop = b.getBoundingClientRect().top; return true; })()", "equals": true}, {"click": "role:button:Turn off the engineering plugin for Claude"}, {"expect": {"css": "[role=dialog] .page-row", "hasText": "Claude"}, "text": "Turns off the whole engineering plugin"}, {"eval": "(() => { const b = [...document.querySelectorAll(\"button\")].find((x) => (x.getAttribute(\"aria-label\") || \"\").includes(\"the engineering plugin for Claude\")); return Math.abs(b.getBoundingClientRect().top - window.turnOffTop) < 1; })()", "equals": true}, {"shot": "turn-off-asks"}, {"click": "role:button:Confirm turning off the engineering plugin for Claude"}, {"expect": {"css": ".service-line", "hasText": "Gmail"}, "count": 0}, {"expect": "css:.page-group:has(h2:text-is(\"Needs you\"))", "count": 0}, {"shot": "plugin-off"}]'
```

## Gotchas

- A service's row is `.service-line` in every group; the group it stands in is `.page-group:has(h2:text-is("Connected"))` and the like.
- A row that is signing in stays in the group where Connect was clicked until its "Connected" line is dismissed, so a recipe dismisses it before counting groups.
- Connect on a catalog service ticks every account that could have it, Crew's set included; the sign-in recipes untick it, since adding the real address there would make yardd call the real service.
- claude-sign-in passes `--allow-errors`: the refused address is an `mcp.auth`
  failure on purpose.
- The chart recipes pass `--allow-errors`: the fake widget tries
  `fetch("https://example.com/")` on purpose, and the console error that the
  CSP blocked it is the proof the sandbox holds.
- Sign-ins persist in the fake's state for the life of the isolated yardd, so
  the sign-in recipes run once per `iso up`, in the order written.
- The isolated browser reaches only its own yardd, so held-by-crew follows the fake's authorize redirect with curl.
- Not run by the map: a real provider's OAuth, and a real OpenCode, Grok or Gemini turn calling a held connector's tool (`apps/daemon/tests/held.rs` covers the bridge on the scripted agents).
