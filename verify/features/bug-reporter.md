# Bug reporter

A floating bug button sits above the bottom bar on every page. Pressing it
captures the page as the owner sees it (html2canvas-pro paints the DOM,
scroll offsets included, without the button itself), then opens a small
popover: the screenshot, a drop zone that takes more images by drag and drop
or the file picker, a short text box, and Send. Send uploads the images and
gives the note, the page address and the time to the **Fixer** agent's one
conversation, where the app opens. The button can be dragged anywhere on
screen and remembers where in this browser (`localStorage`
`yard.bugReporter`); a right-click menu hides it or puts it back in the
corner, and Settings → Bug reporter shows it again. Reports go to the agent
called `Fixer` on this server, or one renamed since but whose instructions
still say it handles bug reports; without one the popover says so and Send
is disabled.

## Setup

```sh
yv iso up
yv iso seed
yv api '{"op":"agent.save","agent":{"name":"Fixer","engine":"codex","model":"fake-fast","effort":"low","permission":"full","instructions":"TEST-fixer"}}' --wait '{"op":"agent.saved"}' --save fixer_id=agent.id
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > /tmp/yv-bug-extra.png
```

## Cleanup

```sh
yv iso down
```

## Recipes

### report-from-a-session
Viewports: desktop
The button captures the page (a real, non-empty image), the popover takes a
note and one more image by the picker, and Send opens the Fixer agent's
conversation with the note and the images.

```sh
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"expect":"role:button:Report a bug"},{"click":"role:button:Report a bug"},{"expect":"role:dialog:Bug report","timeout":20000},{"eval":"(()=>{const i=document.querySelector(\".bug-shot img\");return !!i&&i.naturalWidth>100&&i.naturalHeight>100})()","equals":true},{"fill":"label:What went wrong?","value":"TEST-the message is cut off"},{"upload":"css:.bug-drop input[type=file]","files":["/tmp/yv-bug-extra.png"]},{"expect":{"css":".bug-shot"},"count":2},{"click":"role:button:Send report"},{"expect":"css:.thread","text":"TEST-the message is cut off","timeout":20000},{"expect":"role:button:Bug reporter","count":0},{"shot":"report-sent"}]'
```

### report-at-390
Viewports: mobile
The same report from a phone-width window.

```sh
yv drive 'session:{{sid_echo}}' --viewport mobile --steps '[{"click":"role:button:Report a bug"},{"expect":"role:dialog:Bug report","timeout":20000},{"expect":{"css":".bug-shot img"},"count":1},{"fill":"label:What went wrong?","value":"TEST-from the phone"},{"click":"role:button:Send report"},{"expect":"css:.thread","text":"TEST-from the phone","timeout":20000},{"shot":"report-sent"}]'
```

### hidden-and-shown-again
Viewports: desktop
The Settings switch hides the button everywhere and brings it back, kept in
the browser.

```sh
yv drive settings --viewport desktop --steps '[{"expect":"role:switch:Bug reporter"},{"click":"role:switch:Bug reporter"},{"goto":"session:{{sid_echo}}"},{"expect":"role:button:Report a bug","count":0},{"goto":"settings"},{"click":"role:switch:Bug reporter"},{"goto":"session:{{sid_echo}}"},{"expect":"role:button:Report a bug"}]'
```

### report-after-a-rename
Viewports: desktop
Renaming the bug-fix agent does not lose reports: with no agent called Fixer
left, an agent whose instructions say it handles bug reports gets the report.

```sh
yv api '{"op":"agent.delete","id":"{{fixer_id}}"}' --wait '{"op":"agent.deleted","id":"{{fixer_id}}"}'
yv api '{"op":"agent.save","agent":{"name":"TEST-Engineer","engine":"codex","model":"fake-fast","effort":"low","permission":"full","instructions":"You are the Crew engineer: you handle bug reports from the in-app reporter."}}' --wait '{"op":"agent.saved"}'
yv drive 'session:{{sid_echo}}' --viewport desktop --steps '[{"click":"role:button:Report a bug"},{"expect":"role:dialog:Bug report","timeout":20000},{"expect":"css:.bug-report-foot","text":"@TEST-Engineer"},{"fill":"label:What went wrong?","value":"TEST-renamed fixer"},{"click":"role:button:Send report"},{"expect":"css:.thread","text":"TEST-renamed fixer","timeout":20000},{"shot":"report-renamed"}]'
```

## Gotchas

- The screenshot is the page's DOM, not the OS window: a native dialog or a
  window stacked over the app is not in it.
- The headless browser paints the page for the capture; the real macOS
  WKWebView is not exercised here.
- A dragged position is remembered, but the CLI's `drag` step moves HTML5
  drops, not this pointer-driven button; the position math is covered by
  `bugReporter.test.ts` and the visible corner by the recipes here.

### reporter-removed
The retired screenshot control and its switch stay gone, even for a browser
with the legacy preference enabled.

```sh
yv drive 'session:{{sid_echo}}' --steps '[{"eval":"localStorage.setItem(\"yard.bugReporter\", JSON.stringify({on:true}))"},{"reload":true},{"expect":"label:Message"},{"expect":"role:button:Report a bug","count":0},{"expect":"css:[data-bug-reporter]","count":0},{"shot":"composer"}]'
yv drive settings --steps '[{"expect":"role:heading:Bottom bar"},{"expect":"role:switch:Bug reporter","count":0},{"expect":"role:button:Report a bug","count":0},{"shot":"settings"}]'
```
