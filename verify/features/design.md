# Design with Claude

A session on another engine (Codex, OpenCode, Grok, Gemini) can offer the
owner a Claude design sub-session with Crew's `design_with_claude` tool: a card
in its thread, "This is design work", with the brief the agent drafted, the
files it names, the Claude account to use (the one last used for design in
the repo, else the one with the most usage left; accounts that cannot design
are not offered) and two buttons. **Design with Claude** starts it; **Keep it
in Codex** closes the card and tells the agent to do the design itself.
**Edit** opens the brief. Nothing starts until the owner picks.

**New design with Claude** (the Claude mark next to Attach files in a
session's reply box, not in a mate's chat or a design session) opens the same
brief, empty: account, goal, screens, sizes (Desktop 1440 × 900, iPhone
390 × 844), directions (1 to 4) and files to read first.

A design session is a Claude session with `kind: "design"` under the session
that asked (`parent`): in its folder and branch, nested under it in the
sidebar ("Designs for …"). The asking session keeps working. The fake Claude
sidecar designs on every turn: a link (`https://claude.ai/artifact/TESTdesign1`),
two frames and a publish, then "Designed: <link>".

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

### offer-card
The agent's offer is a card with its brief, its files, an account and both
choices, at both viewports. Nothing has started.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"permission":"ask","text":"TEST-redesign billing [[tool design_with_claude {\"brief\":\"TEST-billing page: plans easy to compare, invoices with filters.\",\"screens\":[\"Billing overview\",\"Invoices\"],\"sizes\":[\"desktop\",\"iphone\"],\"directions\":3,\"files\":[\"src/routes/billing/BillingPage.tsx\"]}]]"}' --wait '{"op":"created"}' --save offer_sid=sessionId
yv drive 'session:{{offer_sid}}' --viewport both --steps '[{"expect":"role:group:Design with Claude","text":"This is design work"},{"expect":"role:group:Design with Claude","text":"Brief, drafted by Codex"},{"expect":"role:group:Design with Claude","text":"2 screens · Desktop and iPhone · 3 directions"},{"expect":"role:group:Design with Claude","text":"BillingPage.tsx"},{"expect":{"role":"button","name":"Design account"},"text":"Default"},{"expect":{"role":"button","name":"Design with Claude","exact":true}},{"expect":"role:button:Keep it in Codex"},{"shot":"offer"}]'
yv state --expect '{"sessions":[{"id":"{{offer_sid}}","status":"idle"}]}'
```

### edit-brief
Edit opens the brief with the agent's draft in it; Cancel leaves the card as it was.

```sh
yv drive 'session:{{offer_sid}}' --viewport both --steps '[{"click":{"role":"button","name":"Edit","exact":true,"within":"role:group:Design with Claude"}},{"expect":"role:dialog:Brief for Claude"},{"expect":"label:Goal","value":"TEST-billing page: plans easy to compare, invoices with filters."},{"expect":"label:Screens","value":"Billing overview\nInvoices"},{"expect":"role:radio:Default"},{"shot":"brief"},{"click":"role:button:Cancel"},{"expect":"role:dialog:Brief for Claude","visible":false},{"expect":"role:group:Design with Claude","text":"This is design work"}]'
```

### start-from-card
Design with Claude starts the design under the session: the card says so, the
design session is nested under it, and its first turn designs.

```sh
yv drive 'session:{{offer_sid}}' --viewport desktop --steps '[{"click":{"role":"button","name":"Design with Claude","exact":true}},{"expect":"css:.thread","text":"Claude design sub-session started."},{"expect":{"role":"group","name":"Designs for TEST-redesign billing"},"text":"TEST-billing page"},{"wait":2000},{"shot":"started"}]'
yv state --expect '{"sessions":[{"kind":"design","parent":"{{offer_sid}}","engine":"claude","design":{"url":"https://claude.ai/artifact/TESTdesign1","expected":6}}]}'
```

### keep-in-codex
Keep it in Codex closes the card, and the agent hears it as its next turn.

```sh
yv api '{"op":"session.create","engine":"codex","model":"fake-fast","effort":"low","cwd":"{{repo}}","worktree":true,"permission":"ask","text":"TEST-redesign settings [[tool design_with_claude {\"brief\":\"TEST-settings page\"}]]"}' --wait '{"op":"created"}' --save keep_sid=sessionId
yv drive 'session:{{keep_sid}}' --viewport mobile --steps '[{"click":"role:button:Keep it in Codex"},{"expect":"css:.thread","text":"Kept the design in Codex. The agent was told."},{"expect":"css:.thread","text":"Echo: The user chose to keep the design with you"},{"shot":"kept"}]'
```

### new-design-from-composer
New design with Claude in the reply box opens an empty brief; Start design
starts the design under the session.

```sh
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[{"click":"role:button:New design with Claude"},{"expect":"role:dialog:Brief for Claude"},{"expect":{"role":"button","name":"Start design"},"enabled":false},{"fill":"label:Goal","value":"TEST-a calmer greeting screen"},{"click":{"role":"button","name":"3","exact":true,"within":"role:dialog:Brief for Claude"}},{"shot":"composer-brief"},{"click":"role:button:Start design"},{"expect":"role:dialog:Brief for Claude","visible":false},{"expect":"css:.thread","text":"Started a Claude design sub-session."},{"wait":1500}]'
yv state --expect '{"sessions":[{"kind":"design","parent":"{{sid_echo}}","title":"TEST-a calmer greeting screen: design"}]}'
```

### not-in-design-sessions
A design session's reply box has no New design with Claude.

```sh
yv drive 'session:TEST-a calmer greeting screen: design' --viewport desktop --steps '[{"expect":"css:.thread","text":"Designed: https://claude.ai/artifact/TESTdesign1"},{"expect":"role:button:New design with Claude","count":0}]'
```

## Gotchas

- Not built yet: "Always do this for design" on the card, the full account
  picker with plan and login (D1b), the live design card (D3), review in Crew
  (D4) and hand back (D5).
