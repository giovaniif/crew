# Computer

The screen the agents share, on its own page (sidebar, Computer) and in the
workspace of a session that may use it. You watch it, and **Take control**
hides it from the agents until **Give back**. A machine without its programs
says what is missing.

The machine that runs these recipes may have no screen server, so each one
stands in for it inside the page: a WebSocket that speaks just enough of the
screen protocol to connect. yardd's side is covered by its own tests.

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
yv drive new --steps '[{"eval":"(() => { const Real = window.WebSocket; window.screens = []; class Screen extends EventTarget { constructor(url) { super(); this.url = String(url); this.readyState = 0; this.binaryType = \"arraybuffer\"; this.protocol = \"\"; this.step = 0; this.onopen = this.onmessage = this.onerror = this.onclose = null; window.screens.push(this); setTimeout(() => { this.readyState = 1; this.tell(new Event(\"open\")); this.give([...new TextEncoder().encode(\"RFB 003.008\\n\")]); }, 50); } tell(event) { this[\"on\" + event.type]?.(event); this.dispatchEvent(event); } give(bytes) { this.tell(new MessageEvent(\"message\", { data: new Uint8Array(bytes).buffer })); } send() { this.step += 1; const next = this.step; setTimeout(() => { if (next === 1) this.give([1, 1]); if (next === 2) this.give([0, 0, 0, 0]); if (next === 3) this.give([0, 64, 0, 48, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 4, 84, 69, 83, 84]); }, 0); } close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.tell(new CloseEvent(\"close\", { code: 1000 })), 0); } } window.WebSocket = new Proxy(Real, { construct: (target, args) => String(args[0]).includes(\"/computer/screen\") ? new Screen(args[0]) : new target(...args) }); location.hash = \"#/computer\"; return true; })()"},{"click":"role:button:Take control"},{"expect":"role:button:Give back"},{"expect":"css:.computer-screen.in-control"},{"shot":"in-control"},{"eval":"(() => { window.screens.at(-1).close(); return window.screens.length; })()","equals":2},{"expect":"css:.computer-problem","text":"Your agents can see and use the computer again"},{"wait":500},{"eval":"window.screens.length","equals":2},{"shot":"control-lost"},{"click":"role:button:Try again"},{"expect":"role:button:Take control"},{"eval":"window.screens.at(-1).url.includes(\"control\")","equals":false}]'
```

### text-reaches-the-computer

Viewports: both
Text written in the box goes to the computer after you take control, though the
watch-only connection it replaces says goodbye a moment later.

```sh
yv drive new --steps '[{"eval":"(() => { const Real = window.WebSocket; window.screens = []; window.typed = \"\"; class Screen extends EventTarget { constructor(url) { super(); this.url = String(url); this.readyState = 0; this.binaryType = \"arraybuffer\"; this.protocol = \"\"; this.step = 0; this.onopen = this.onmessage = this.onerror = this.onclose = null; window.screens.push(this); setTimeout(() => { this.readyState = 1; this.tell(new Event(\"open\")); this.give([...new TextEncoder().encode(\"RFB 003.008\\n\")]); }, 50); } tell(event) { this[\"on\" + event.type]?.(event); this.dispatchEvent(event); } give(bytes) { this.tell(new MessageEvent(\"message\", { data: new Uint8Array(bytes).buffer })); } send(data) { if (this.readyState !== 1) return; const sent = new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength); for (let i = 0; this.step >= 3 && this.url.includes(\"control=true\") && i + 8 <= sent.length; i += 8) if (sent[i] === 4 && sent[i + 1] === 1) window.typed += String.fromCharCode(sent[i + 7]); this.step += 1; const next = this.step; setTimeout(() => { if (next === 1) this.give([1, 1]); if (next === 2) this.give([0, 0, 0, 0]); if (next === 3) this.give([0, 64, 0, 48, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 4, 84, 69, 83, 84]); }, 0); } close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.tell(new CloseEvent(\"close\", { code: 1000 })), 200); } } window.WebSocket = new Proxy(Real, { construct: (target, args) => String(args[0]).includes(\"/computer/screen\") ? new Screen(args[0]) : new target(...args) }); location.hash = \"#/computer\"; return true; })()"},{"click":"role:button:Take control"},{"expect":"role:button:Give back"},{"wait":600},{"fill":"label:Text to type on the computer","value":"TEST-typed"},{"click":"role:button:Type it"},{"eval":"window.typed","equals":"TEST-typed"},{"shot":"typed"}]'
```

## Cleanup

```sh
yv iso down
```

## Gotchas

- A real screen, a site's sign-in and an agent using the computer are not
  covered here: they need Xvnc and Chromium on the machine and a model turn.
