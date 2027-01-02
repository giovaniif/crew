# Crew for iPhone and iPad

Build operations, the server's existing Apple/EAS credentials, and TestFlight
setup: [docs/IOS_BUILDS.md](../docs/IOS_BUILDS.md). Read that before creating
new certificates or assuming the repository's secrets are the only source.

A native SwiftUI app (iOS 26, Liquid Glass) that talks to your yardd over its
WebSocket, the same protocol as the web page. It runs no engines on the phone
and stores no engine credentials.

- **Home** opens on Mates, with requests for attention first. Use the bottom
  bar to switch to Sessions. Automations are in the … menu. Search works within
  the list you are in.
  On iPad, the list sits beside the open conversation.
- **More** opens Connectors or Settings. The plus button makes what the tab
  shows: a mate, a session or an automation.
- **Chats** open from the phone's own copy, then fetch what is new. Tap
  Load earlier messages for more. A message sent without a connection waits and
  goes out on reconnect. Each turn groups thinking, tool output
  and changed files. Tap the activity summary to inspect a failed step.
  Approvals, queued messages and model controls stay in the conversation.
- **New session** shows the project name, model and permission. Recent picks are
  grouped by repository, and folders can still be browsed on the selected host.
- **Voice**: dictation (the mic in the reply box) and voice mode (the waveform
  button): it listens, sends after a pause, reads the answer aloud and listens
  again; talk over it or say "stop". Approvals are announced and answered on
  screen. Voice mode started on New session goes on in the session it opens.
- **Tasks** a mate works on are listed above the message box, each with Stop.
  Tap one to see its steps; Back returns to the chat. Slack threads are tasks
  too, without Stop: the mate's profile (tap its name) lists them all. A
  finished task's result comes back to the chat; **Reply** under it goes to that
  task. Approvals, questions and connector
  requests from every task are answered in the chat.
- **Agents** open their conversation or a first-message page. The app can create,
  edit and delete agents, and pick the connectors each may use.
- **Connectors** lists every service on a host by account: connect, retry, add
  your own server, remove (or turn off the Claude Code plugin it comes with),
  and choose which mates and automations may use it.
  A mate that asks for one shows a card in its chat. Slack apps open on the web.
- **Alerts** say what happened and, if you choose, who and what. Reply from one,
  or allow a command when the alert shows all of it.
- **Automations** can be created, edited, run on demand, or paused. Inspect the
  schedule, next and recent runs, and open a run as a session.
- **Workspace** opens Terminal or Processes from the session menu. Use SwiftTerm
  to create and attach to yardd's terminals, or inspect and stop processes.
- **Demo**: "Look around with demo sessions" on the connect screen shows the
  app with bundled sessions and no host.

## Code

| Folder       | What                                                                                                                                                                                                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Crew/Core`  | `JSON` (lenient decoding), `Models`, `Thread` (`applyEvent` ported from `apps/web/src/entities/session/model/applyEvent.ts`), `Transport` (the WebSocket), `Yard` (the store, like `apps/web/src/app/model/reducer.ts`), `Workspace` (changes, PR, processes and terminal replies), `Markdown` |
| `Crew/Voice` | `VoiceRules` (ported from `apps/web/src/entities/voice/lib/voice.ts`), `HostVoice` (the host's live voice), `SpeechIO` (microphone, recognizer, voice), `VoiceController` (the state machine's effects)                                                                                        |
| `Crew/UI`    | The screens                                                                                                                                                                                                                                                                                    |
| `Crew/Demo`  | `demo.json` and a pretend yardd for the demo and screenshots                                                                                                                                                                                                                                   |
| `CrewTests`  | Unit tests; `Fixtures/yardd-capture.json` is a snapshot and histories recorded from a yardd with scripted engines                                                                                                                                                                              |

Message shapes live in `apps/web/src/shared/api/protocol.ts` and yardd. When they change, change
`Core/Models.swift` and `Core/Thread.swift` too; the fixture test reads real
messages, so recapture it (a script that opens `/ws` on a `tools/verify/yv iso`
daemon, sends `session.open` for each session and saves the replies).

## Voice on the phone

When the host, or another host connected to it, has live voice (Settings shows
**Live voice** and can download it to the host the app is connected to) the microphone is streamed to the host as 16 kHz PCM and the words
come back while you talk; answers are read by a Crew voice from the host as
the agent writes them. `HostVoice` picks the host and carries the lines over
the app's own WebSocket. If it fails, the phone takes over in the middle, in
the language set for the host.

`SpeechIO` runs one `AVAudioEngine` for both directions. Without the host's
voice the microphone feeds
`SFSpeechRecognizer` (on-device when the phone supports it: private, no
one-minute limit). Answers are written by `AVSpeechSynthesizer` into buffers
and played through the same engine with **voice processing** on, so Apple's
echo cancellation keeps the phone from hearing itself and you can talk over
an answer. The transcript is also checked against what is being read (the
web's echo rule), and voice that writes no audio falls back to plain playback.

A recognition run gives one transcript that grows while it listens.
Words already used (an echo, text typed over) are counted, not indexed by
result; that is what kept voice mode from ever sending in WebKit browsers.

Speech and the microphone stop when the app goes to the background. Sessions
keep running on the host.

## Connect

1. Install the beta using the host page's TestFlight invitation.
2. For a private host, join its network (for example, Tailscale). A host on the
   internet behind a sign-in page needs no network of its own.
3. On the desktop, open **Hosts**: the iPhone card shows a QR code. Point the
   iPhone Camera at it and open the link. It is the host's own page with
   `?phone` (`https://<host>/?phone`, plus `&testflight=<invitation>` when the
   hub has one): Safari shows a small page whose **Open in Crew** button
   hands `crew://connect?host=<encoded-origin>` to the app, and you tap
   Connect. When the app is not installed yet, the same page explains how to
   get it from TestFlight. Or type the host's **HTTPS origin**, such as
   `https://yard.example.ts.net`, in the app.

   The code is an https link on purpose: the Camera offers nothing at all for a
   `crew://` code while the app is not installed, so the first scan used
   to look broken.

The card's address is each host's `YARD_ALLOW_ORIGIN` entries a phone can open
(HTTPS, not loopback), reported in the host's `mobile` state; the desktop
app's own page is on loopback, so remote hosts relay theirs to the hub. With
none, the card asks for the address. It also says which phone is connected
now, or when one was last seen: the app sends `mobile.connected` with its
device name on every connection, and yardd counts it live until the socket
closes (`mobile.json` keeps the last five phones).

The app checks `/health` and that a plain request reaches yardd at `/ws`, then opens `wss://<host>/ws` with the host's own
origin as `Origin`, which `YARD_ALLOW_ORIGIN` already lists for its web page.
The host is saved once the first snapshot arrives. A host that tracks phones
gets `mobile.connected`, and the desktop's phone shortcut goes away.

A dropped connection is retried after 0.25 s, then less often up to every 10 s.
When the phone changes network (`NetworkWatch`), or comes back to the front, the
app asks the host for a sign of life and reconnects if none comes, instead of
waiting for the old socket to time out. After 15 s in the background it reconnects
without asking. The app says **Offline** only after 4 s without a connection
while it is open (`Yard.away`), and until it is back, not on every retry. That
is the connection to the host the app is set up with; a server connected to that
host shows Offline as soon as the host reports it gone.

Opening an answer marks it read on every device (`session.seen`), and one read
elsewhere loses its mark here. A host on an older Crew does not keep this
(its sessions have no `seenAt`), so the app shows no Answered mark for it. `Core/RowState.swift` and the web's `rowState`
follow the same table, `packages/fixtures/row-states.json`, tested in both.

### A host behind a sign-in page

When `/health` or `/ws` answers 401, 403, a redirect or a web page instead of
yardd (which answers a plain `/ws` request with 400), the app opens the host's address in a web view with a storage of its own
(`SignInView`). After every page and cookie change it asks both again with
that page's cookies; once yardd answers both, the cookies go to the Keychain
(`HostLogin`, this device only) and the web view closes. They are sent only to
that host, over HTTPS, by the cookie's own domain and path rules, and neither
request follows a redirect, so they cannot leave with one. A renewed cookie on
the WebSocket handshake replaces the old one. When the sign-in ends, the
offline notice offers **Sign in**; **Forget** on a recent host deletes it.

A 401 that asks for a browser password prompt (HTTP Basic or Digest) shows an
error instead of the web view: those are not supported, and providers that
refuse web views, Google among them, will not sign in there.

`localhost` on the phone is the phone, and a desktop SSH forward is not
reachable from it. Use the existing privately reachable HTTPS deployment. Do
not put an unauthenticated yardd on the public internet.

Hosts offers the public TestFlight beta (https://testflight.apple.com/join/BygX29JY)
without configuration. `YARD_TESTFLIGHT_URL` on the hub replaces it, and `none`
removes it. Only invitation URLs on `testflight.apple.com/join/` are linked.

## Build and test on a Mac

Requires Xcode 27+ (the iOS 27 SDK, which App Store Connect requires), XcodeGen (`brew install xcodegen`), and Bun to bundle the local Mermaid renderer.

```sh
bash apps/mobile/scripts/prepare.sh
open apps/mobile/Crew.xcodeproj
# Choose an iPhone simulator, then Product > Test.
```

The generated project and plist are ignored; `project.yml` is the source of
truth. Launch arguments `-demo -screen <name>` open the demo on a screen
(`home`, `sessions`, `session:<id>`, `voice:<id>`, `work:<id>:<terminal|keys|processes>`, `new`, `settings`, `connect`,
`slack`, `slack:<team>/<channel>[/<thread ts>]`, `slack@:<team>/<channel>`);
`scripts/screenshots.sh` uses them.

The **iOS app** workflow builds, runs the unit tests on a simulator, then
takes light and dark iPhone screenshots and an iPad split-view screenshot of the demo (artifact
`Crew-iOS-screenshots`). This server has no Xcode, so that artifact is
how changes are seen from here:
`gh run download <run> --repo giovaniif/crew -n Crew-iOS-screenshots`.

## TestFlight

Run **iOS app → Run workflow → Upload a signed beta to TestFlight** from the
reviewed branch (see [the build guide](../docs/IOS_BUILDS.md)). The simulator
job must pass first. Build numbers use the run number and attempt.

## Device verification before distributing

CI cannot prove hardware microphone behavior. On a physical iPhone, check:

- First-run Speech Recognition and microphone prompts, refusal (the error
  offers Settings), dictation with words appearing as you speak, typing while
  dictating, and sending.
- Voice mode: the greeting, pause to send, the answer read aloud on the
  speaker, talking over it, "stop", the Stop and X buttons, an approval
  announced and answered on screen, a failed turn, a phone call interrupting.
- Background/foreground with a running turn; switching hosts; airplane mode.
- Photo and file attachments; approvals; queued messages and Edit.
- Notifications (Settings) for a session that finishes while another is open.

Speech recognition runs on the phone when it can; otherwise Apple's servers
see the audio. Only the text you send reaches yardd. Local notifications come
from the live socket and changes detected on reconnect. For background alerts,
use a TestFlight build with a [push-enabled hub](../docs/IOS_BUILDS.md#optional-apple-push-alerts).
In Settings turn on Notify me and allow alerts. Check that Apple push is on.
Alerts show decides what Apple relays: nothing but the kind of alert, the mate
name or session title (which can be the first line of a prompt), or also the
start of the reply, command, question or error.
Lock the phone, finish a turn on another device, and tap the alert to open
its chat. Repeat with a remote approval and a question. Check a cold launch,
a different open chat and a mate’s task. Repeat on each Alerts show level.
With previews on, reply from the lock screen and allow a command from it, then
try both in airplane mode: a second alert must say it did not go through. Confirm that the open
chat stays quiet while reading it and that turning alerts off stops delivery.
