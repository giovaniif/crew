# Web version

The same Crew as a web page, in one container: yardd, the UI, the compiled Claude sidecar and pinned `codex`, `claude`, `gh` and `git`. Run it on a server and open it from any browser.

> **There is no sign-in.** Anyone who can reach the page can run any command in the container, as you, with your Claude, Codex and GitHub logins. Serve it only on a private network, such as a Tailscale tailnet, a VPN or a LAN you trust. Never put it on a public domain or open port.

## On Coolify

1. New resource > **Docker Compose**: either from the public repository `https://github.com/giovaniif/crew` (it picks up `docker-compose.yml` and can build the image itself), or **Empty Docker Compose** with the contents of [docker-compose.yml](docker-compose.yml) pasted (that pulls `ghcr.io/giovaniif/crew:latest`).
2. Set the service's domain to `https://<name>:47717`, for example `https://yard.example.com:47717`. The `:47717` tells Coolify's proxy which container port to route to; the page itself is served on 443.
3. Set `YARD_ALLOW_ORIGIN` to the URL you will open, without the port: `https://yard.example.com`. The WebSocket refuses every other browser origin, so the page shows "disconnected" until this matches. Several URLs can be listed, comma separated.
4. Set `PROJECTS` to the folder on the server that holds your projects, such as `/home/me/code`. It is mounted at the same path in the container, and the folder picker opens on it. Files there must be writable by uid 1000, the container's user.
5. Optional: `YARD_HOST_NAME` (the name the UI shows for the machine, default `crew`), `GH_TOKEN` (for the PR pane and `git` over HTTPS) and `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`, instead of logging in from the app).
6. Deploy and open the URL. The new-session page says when an engine isn't logged in; click **Log in** (or type `/login` in a session). Codex shows a link and a code to enter there; Claude Code shows a sign-in link whose page gives back a code to paste. The logins are saved in the home volume. **Settings → Accounts** shows each engine's state too.
7. Click **Connect GitHub** on **Connectors** (also on the new-session page), enter the code it shows on github.com, and cloning, pushing and pull requests work. Commits use your GitHub name and no-reply address unless git already has others. With `GH_TOKEN` set, that token is used instead and git gets no author from Crew: set one in the terminal with `git config --global user.name "…"` and `git config --global user.email "…"`.
8. To let agents use a site you are signed in to, open **Computer**, take control and sign in there. See [The computer](#the-computer).

## The computer

The image has a small Linux desktop with Chromium, a file manager and a terminal. **Computer** in the sidebar shows it live, and **Computer** at the top of a conversation opens it beside the chat. Click **Take control** to use it yourself, for example to sign in to a site: until you give it back, or the page closes or loses its connection, agents can neither see nor touch it. The browser stays signed in (its profile is in `/home/yard/.yard/computer`).

While you are in control, Cmd+V (Ctrl+V on Windows and Linux) types the text you copied on your own device. Line breaks become spaces, so a terminal does not run pasted lines by itself. To paste what was copied on that computer, use Ctrl+V from a Mac, or its right-click menu.

Agents get two sets of tools: the screen, mouse and keyboard (`crew-computer`), and Playwright on that same browser (`crew-browser`), which is quicker for web pages. They never get your password, but **an agent can do anything on a site you are signed in to there**, and a page it reads can try to talk it into something. Sign in only to what agents need, and keep those sessions on **Ask first**.

- Your own sessions get it. A mate or an automation gets it when **Computer** is ticked in its connectors. It is never used for a Slack teammate's message.
- There is one, and one session uses it at a time: another is told to try later, until the first one's turn ends or it has not touched the computer for five minutes.
- Each host has its own, used by the sessions that run there. **Computer** shows the one of the machine that serves the page, or a connected host's when that machine has none, such as a Mac; with several, pick one at the top.
- It starts when first used. Open windows do not survive a redeploy; sign-ins do.
- Outside the container, open **Computer** and click **Set up**. On Debian and Ubuntu it installs TigerVNC, openbox, tint2, a file manager, a terminal and a browser with `apt-get` (Google Chrome on Ubuntu, whose own Chromium is a snap that cannot use Crew's profile folder), and Node.js with `@playwright/mcp` in `~/.local/share/crew/computer`. About 1.2 GB. If `sudo` there asks for a password, the page shows one command to run instead. On other systems install `Xvnc`, `xkbcomp`, `openbox`, `tint2`, `pcmanfm`, `xterm`, `xdotool`, `scrot`, `curl` and Chromium yourself, then click **Set up** for the rest. A Mac cannot run it: add a Linux host.

## Dev servers

A dev server started in a session listens on the container's `localhost`. To open it from your own browser, give Crew a name per port:

1. Point a wildcard DNS name at the server, with a certificate that covers it. `https://crew-{port}.example.com` needs `*.example.com`.
2. Set `YARD_PREVIEW_URL=https://crew-{port}.example.com`. `YARD_ALLOW_ORIGIN` must be set too; its first address is the Crew page visitors are sent to.
3. Route those names, and only those, to container port 47718 (`YARD_PREVIEW_PORT`). With Traefik (Coolify), as labels of the `crew` service:

```yaml
labels:
  - traefik.enable=true
  - traefik.http.routers.crew-preview.rule=HostRegexp(`^crew-[0-9]+[.]example[.]com\z`)
  - traefik.http.routers.crew-preview.entrypoints=https
  - traefik.http.routers.crew-preview.tls=true
  - traefik.http.routers.crew-preview.priority=1000
  - traefik.http.routers.crew-preview.service=crew-preview
  - traefik.http.services.crew-preview.loadbalancer.server.port=47718
```

The port then shows in the workspace's **Tunnels** tab (a mate with no project gets the workspace while it runs one), and `localhost` links in a conversation open it. Port 47718 has no other page, so it needs no sign-in of its own: a browser it does not know is sent to Crew's page, and **whatever protects that page protects the dev servers**. Any port from 1024 up can be opened by typing its address, except Crew's own; when no session is running it, Crew asks before it sends anything there.

Keep the dev servers away from your sign-in:

- **Use a separate domain** for these names, not a neighbour of Crew's page. A sign-in proxy that sets its cookie for all of `example.com` makes your browser send it to `crew-5173.example.com` too, and so to whatever runs on that port.
- Headers that common sign-in proxies add about you (`X-Forwarded-*`, `X-Auth-*`, `Remote-*`, `CF-*`, `Tailscale-*`, `X-Amzn-Oidc-*`, `X-User`, `X-Email` and the like) and `Proxy-Authorization` do not reach a dev server. If your proxy uses other names, have it leave them off the dev-server addresses. `Authorization` does not either, since it may be your proxy's password; set `YARD_PREVIEW_AUTHORIZATION=pass` if your app needs it and your proxy does not use it.
- One dev server's page may link to another, but may not call it, load its files or show it in a frame.

A page that calls another port from the browser (`fetch("http://localhost:3000")`) still looks on your computer. Send those calls through the dev server's own proxy, such as Vite's `server.proxy`.

## rtk

The image and the release host installer (`scripts/remote-install.sh`) include [rtk](https://github.com/rtk-ai/rtk) (the Apache-2.0 `rtk-oss` edition, telemetry blocked), so command output takes fewer tokens. `scripts/install-host.sh`, which builds from a checkout, does not. The first time Crew starts an engine, it runs `rtk init` for it, but only with the rtk it installed (marked by an `rtk.crew` file beside it) or when `CREW_RTK=on` is set: once per account for Codex, Antigravity and Gemini CLI, and once for OpenCode, whose setup all its accounts share. Savings are still recorded per account.

| Engine | What rtk adds |
|---|---|
| Claude Code | nothing yet: rtk's hook rewrites commands before permission checks, so an `ask` rule such as `git push` would stop matching |
| Codex | a note in `AGENTS.md` asking the model to use `rtk`, and a hook that Codex runs only after you trust it (`codex`, then `/hooks`) |
| Antigravity | a plugin with a hook and rules |
| Gemini CLI, OpenCode | their hook or plugin |
| Grok | nothing: rtk does not support it |

Commands show as `rtk git status`, so your own permission rules and allowlists have to match that form.

**Settings → Savings** shows what it saved, per subscription. Crew gives each account its own record (`RTK_DB_PATH`, under the data folder).

Set `CREW_RTK=off` to stop Crew setting it up. Hosts and WSL installs keep that choice; `CREW_RTK=on` turns it back on there. To remove what was added, run `rtk init -g --uninstall` with the engine's flag.

## With Docker Compose

```bash
YARD_ALLOW_ORIGIN=http://localhost:47717 docker compose up -d
```

`docker-compose.yml` publishes the port on `127.0.0.1` only; reach it from elsewhere through an SSH forward or a private interface, never `0.0.0.0` on a public machine. `docker compose build` builds the image from this checkout instead of pulling it.

## The same server in the desktop app

The compose file publishes container port 47717 on the server's `127.0.0.1`, which is where the desktop app looks for Crew on an SSH host. Add the server in the app under **Settings → Hosts → Add host** (for example `me@server`) and it connects to this container: the app and the web page show the same sessions. With an https address in `YARD_ALLOW_ORIGIN` that your Mac can open, the app then talks to that address directly; you can also add the server by the address alone. Without that port the app finds nothing on the server and offers to install a second, separate Crew there. If you added the web version before this port existed, add `127.0.0.1:47717:47717` under `ports:` and redeploy.

Update the container by redeploying it; the app's **Update Crew** button refuses, since it only manages the Crew it installed.

## iPhone app

The iOS app connects to this same private HTTPS origin and uses the existing
WebSocket Origin check. Open **Settings → iPhone** for setup. It offers
Install with TestFlight for the public beta; `YARD_TESTFLIGHT_URL` replaces that
link (`none` removes it). The phone must have network access to the origin (a public address behind a
sign-in page, which the app shows, or a private one, for example through Tailscale); the desktop's SSH forward cannot be used from the phone.
See [apps/mobile/README.md](../apps/mobile/README.md) for the native app and signing setup.

## Projects

The container sees only its own disk. Projects get in one of three ways:

- `PROJECTS`: a folder on the server, bind-mounted at the same path. The usual choice, and what the folder picker lists first.
- The `/workspace` volume, when `PROJECTS` is unset: `git clone` into it from a session's terminal.
- Anywhere under `/home/yard`, which is also a volume.

Worktrees and sessions live in `/home/yard/.yard`. Both volumes survive redeploys; deleting them loses the logins and sessions.

## Notes

- The image is built by `.github/workflows/docker.yml` on every push to `main` (`latest` and the short commit). A new GitHub package is private: make it public in the package settings, or log Coolify in to `ghcr.io`, before pasting the compose file.
- The engine versions are build arguments: `docker build --build-arg CODEX_VERSION=... --build-arg CLAUDE_VERSION=... .`. They are pinned on purpose, since `codex app-server` is experimental.
- In the container yardd listens on `0.0.0.0` (`YARD_BIND`). Everywhere else it stays on loopback.
- The container runs as its own user, `yard`: its terminals, `gh` and git see only what you log in or mount there. To use a server as your own user from a browser, see "Also in a browser" in [remote-hosts.md](remote-hosts.md).
- Codex runs with no sandbox of its own in the container (`YARD_CODEX_SANDBOX=danger-full-access`): its Linux sandbox needs namespaces that an unprivileged container does not get, so every command would fail. The container is the boundary, and Codex still asks before what it thinks needs approval. Set `YARD_CODEX_SANDBOX=workspace-write` to go back to the desktop default, for example on a container you run with relaxed seccomp and AppArmor.
