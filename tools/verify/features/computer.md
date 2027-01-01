# Computer

The screen the agents share, on its own page (sidebar, Computer) and in the
workspace of a session that may use it. You watch it, and **Take control**
hides it from the agents until **Give back**. The page shows this machine's
computer, or else a connected host's. When there is none, a Linux machine
offers to set one up, and a Mac alone asks for a Linux server.

The machine that runs these recipes may have no screen server, so the page is
told what its machine has, and a WebSocket that speaks just enough of the
screen protocol stands in for the screen. yardd's side is covered by its own tests.

## Setup

```sh
yv iso up
yv iso seed
```

## Recipes

### control-lost-says-so

Viewports: both
The connection drops while you are in control: the page stays off and says the
agents have the computer again, rather than going back to watching as if
nothing happened. Try again reconnects to watch, not in control.

```sh
yv drive new --steps '[{"eval":"(() => { const Real = window.WebSocket; window.screens = []; class Screen extends EventTarget { constructor(url) { super(); this.url = String(url); this.readyState = 0; this.binaryType = \"arraybuffer\"; this.protocol = \"\"; this.step = 0; this.onopen = this.onmessage = this.onerror = this.onclose = null; window.screens.push(this); setTimeout(() => { this.readyState = 1; this.tell(new Event(\"open\")); this.give([...new TextEncoder().encode(\"RFB 003.008\\n\")]); }, 50); } tell(event) { this[\"on\" + event.type]?.(event); this.dispatchEvent(event); } give(bytes) { this.tell(new MessageEvent(\"message\", { data: new Uint8Array(bytes).buffer })); } send() { this.step += 1; const next = this.step; setTimeout(() => { if (next === 1) this.give([1, 1]); if (next === 2) this.give([0, 0, 0, 0]); if (next === 3) this.give([0, 64, 0, 48, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 4, 84, 69, 83, 84]); }, 0); } close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.tell(new CloseEvent(\"close\", { code: 1000 })), 0); } } window.WebSocket = new Proxy(Real, { construct: (target, args) => String(args[0]).includes(\"/computer/screen\") ? new Screen(args[0]) : new target(...args) }); const parse = JSON.parse; JSON.parse = (...a) => { const m = parse(...a); if (m?.op === \"engines\" && !m.hostId) m.computer.missing = []; return m; }; const ask = new Real(location.origin.replace(\"http\", \"ws\") + \"/ws\"); ask.onopen = () => ask.send(JSON.stringify({ op: \"engines.status\" })); location.hash = \"#/computer\"; return true; })()"},{"click":"role:button:Take control"},{"expect":"role:button:Give back"},{"expect":"css:.computer-screen.in-control"},{"shot":"in-control"},{"eval":"(() => { window.screens.at(-1).close(); return window.screens.length; })()","equals":2},{"expect":"css:.computer-problem","text":"Your agents can see and use the computer again"},{"wait":500},{"eval":"window.screens.length","equals":2},{"shot":"control-lost"},{"click":"role:button:Try again"},{"expect":"role:button:Take control"},{"eval":"window.screens.at(-1).url.includes(\"control\")","equals":false}]'
```

### text-reaches-the-computer

Viewports: both
Text written in the box goes to the computer after you take control, though the
watch-only connection it replaces says goodbye a moment later.

```sh
yv drive new --steps '[{"eval":"(() => { const Real = window.WebSocket; window.screens = []; window.typed = \"\"; class Screen extends EventTarget { constructor(url) { super(); this.url = String(url); this.readyState = 0; this.binaryType = \"arraybuffer\"; this.protocol = \"\"; this.step = 0; this.onopen = this.onmessage = this.onerror = this.onclose = null; window.screens.push(this); setTimeout(() => { this.readyState = 1; this.tell(new Event(\"open\")); this.give([...new TextEncoder().encode(\"RFB 003.008\\n\")]); }, 50); } tell(event) { this[\"on\" + event.type]?.(event); this.dispatchEvent(event); } give(bytes) { this.tell(new MessageEvent(\"message\", { data: new Uint8Array(bytes).buffer })); } send(data) { if (this.readyState !== 1) return; const sent = new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength); for (let i = 0; this.step >= 3 && this.url.includes(\"control=true\") && i + 8 <= sent.length; i += 8) if (sent[i] === 4 && sent[i + 1] === 1) window.typed += String.fromCharCode(sent[i + 7]); this.step += 1; const next = this.step; setTimeout(() => { if (next === 1) this.give([1, 1]); if (next === 2) this.give([0, 0, 0, 0]); if (next === 3) this.give([0, 64, 0, 48, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 4, 84, 69, 83, 84]); }, 0); } close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.tell(new CloseEvent(\"close\", { code: 1000 })), 200); } } window.WebSocket = new Proxy(Real, { construct: (target, args) => String(args[0]).includes(\"/computer/screen\") ? new Screen(args[0]) : new target(...args) }); const parse = JSON.parse; JSON.parse = (...a) => { const m = parse(...a); if (m?.op === \"engines\" && !m.hostId) m.computer.missing = []; return m; }; const ask = new Real(location.origin.replace(\"http\", \"ws\") + \"/ws\"); ask.onopen = () => ask.send(JSON.stringify({ op: \"engines.status\" })); location.hash = \"#/computer\"; return true; })()"},{"click":"role:button:Take control"},{"expect":"role:button:Give back"},{"wait":600},{"fill":"label:Text to type on the computer","value":"TEST-typed"},{"click":"role:button:Type it"},{"eval":"window.typed","equals":"TEST-typed"},{"shot":"typed"}]'
```

### no-computer-has-a-next-step

Viewports: both
A Linux machine without a computer offers to set one up, in one click. Do not
click it here: it installs packages on the machine that runs the recipe.

```sh
yv drive new --steps '[{"eval":"(() => { const parse = JSON.parse; JSON.parse = (...a) => { const m = parse(...a); if (m?.op === \"engines\" && !m.hostId) m.computer = { missing: [\"Xvnc\"], system: \"linux\" }; return m; }; const ask = new WebSocket(location.origin.replace(\"http\", \"ws\") + \"/ws\"); ask.onopen = () => ask.send(JSON.stringify({ op: \"engines.status\" })); location.hash = \"#/computer\"; return true; })()"},{"expect":"role:button:Set up on iso-host"},{"shot":"offer"}]'
```

### a-mac-alone-asks-for-a-server

Viewports: both
A Mac with no hosts cannot run the computer, so the page names no packages and
leads to Hosts.

```sh
yv drive new --steps '[{"eval":"(() => { const parse = JSON.parse; JSON.parse = (...a) => { const m = parse(...a); if (m?.op === \"engines\" && !m.hostId) m.computer = { missing: [\"Xvnc\"], system: \"macos\" }; return m; }; const ask = new WebSocket(location.origin.replace(\"http\", \"ws\") + \"/ws\"); ask.onopen = () => ask.send(JSON.stringify({ op: \"engines.status\" })); location.hash = \"#/computer\"; return true; })()"},{"expect":"css:.computer-setup","text":"runs on Linux"},{"shot":"mac"},{"click":"role:button:Add a server"},{"eval":"location.hash","equals":"#/hosts"}]'
```

## Cleanup

```sh
yv iso down
```

## Gotchas

- A real screen, a site's sign-in and an agent using the computer are not
  covered here: they need Xvnc and Chromium on the machine and a model turn.
- Another host's screen through the hub, and the setup itself, are covered by
  `apps/daemon/tests/computer_hosts.rs` with stand-in programs.
