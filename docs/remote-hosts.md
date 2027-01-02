# Remote hosts

Sessions can run on another machine, such as a Linux server on your Tailscale network, and show up in the same sidebar with a cloud icon. The machine runs its own yardd on `127.0.0.1:47717`. The yardd on your Mac finds it over SSH. If that machine's Crew also has an https address, the Mac then connects straight to it and drops the tunnel; otherwise it stays on an `ssh -N -L` tunnel it starts and restarts itself. Either way your Mac draws the interface and only state crosses the network.

## From the app (recommended)

1. Make `ssh <destination>` work from your Mac without a prompt: a key in `~/.ssh/authorized_keys` or Tailscale SSH (`tailscale up --ssh` on the server). Accept the host key once by hand: `ssh <destination> true`.
2. In Crew, open **Settings → Hosts → Add host** and enter the destination, such as `me@devbox` or `me@devbox.tailnet.ts.net`.
3. If Crew isn't on that machine yet, the host card says so and offers **Install Crew on devbox**. It runs [scripts/remote-install.sh](../scripts/remote-install.sh) over SSH:
   - downloads the Linux build (x64 or arm64) from the [latest release](https://github.com/giovaniif/crew/releases/latest) into `~/.local/share/switchyard`;
   - runs yardd as a systemd user service with lingering, so it keeps running after you log out (or in the background where there is no user systemd);
   - checks that it answers, then reports whether `claude` and `codex` are installed and logged in there, with the command to run for each one that isn't.
4. Log the engines in on the server once, over SSH, if the card asks: `claude setup-token` (or run `claude` and log in) and `codex login --device-auth`.

A connected SSH host also offers **Update Crew**, which installs the latest build and restarts yardd. Sessions there survive the restart.

## The direct route

Crew never publishes a machine by itself. If you already serve its Crew over https for the browser or the iPhone app (`YARD_ALLOW_ORIGIN` names the address, see below and [web.md](web.md)), there is nothing to set up: the Mac learns the address over SSH, checks that the same Crew answers there, and moves over. **Settings → Hosts** shows **Direct** or **Over SSH** with the round trip.

- Both sides need a Crew version that knows how. With an older one on either side a host added over SSH stays on SSH.
- If the address stops answering, the host goes back to SSH within seconds and returns when the address works again.
- If your SSH settings reach the machine with a `ProxyCommand` (a second Tailscale running as a local proxy, say), the direct connection uses the same command. The command has to name the target with `%h` (or `%n`) and the port with `%p`, since the https address uses another port than SSH.
- A machine you only reach by address can be added with it: **Add host**, then `https://devbox.tailnet.ts.net`. Installing and updating Crew from the app needs SSH, so those hosts don't offer it.
- An https address gives access to everything Crew can do there, and Crew has no sign-in. Keep it on a private network such as your tailnet.

Hosts are saved in `hosts.json` in yardd's data folder (`~/.yard`).

## By hand

The installer also works on its own:

```bash
curl -fsSL https://raw.githubusercontent.com/giovaniif/crew/main/scripts/remote-install.sh | bash -s -- 47717
```

Or build from a checkout on the server with `scripts/install-host.sh` (needs Rust, Bun and git). It installs to the same place and writes the same service.

Logs: `journalctl --user -u yardd`. Stop it: `systemctl --user stop yardd`.

## Dictation and voice mode

**Settings → Voice → Live voice → Download** installs the quick one on a host:
words appear as you speak and answers are read in a natural voice as they are
written. It is 831 MB, runs on the CPU, and uses about 1.3 GB of memory while
in use (freed after 15 idle minutes). It needs a 64-bit Linux, Mac or Windows
host; the Mac app and the iPhone use it through the host they are connected
to. Nothing leaves the host.

Without it, where whisper is installed, the microphone is recorded by the page and turned into words on the host, by
whisper.cpp with a local model: nothing leaves the host and no account is
needed. `scripts/install-host.sh` installs it (`YARD_VOICE=0` skips it); on a
host installed before, run `scripts/install-whisper.sh` once (without a
checkout: `curl -fsSL https://raw.githubusercontent.com/giovaniif/crew/main/scripts/install-whisper.sh | bash`). It works for
every window connected to the host, the Mac app's included, and a Mac without
it uses a connected host that has it. Speech is taken as English unless
you pick another language in Settings, Voice, or
yardd's service sets `YARD_VOICE_LANGUAGE` (`pt`, `es`, … or `auto`, which
detects it but takes about twice as long).

With neither, the browser's own speech recognition is used where there is one.
Some browsers send the recording to their maker for that: Chrome does.

## Also in a browser, as your own user

The [web version](web.md) runs in a container as its own user, with its own logins and none of your tools. To use a server from a browser as your normal user instead, keep this install and put your reverse proxy in front of it:

- `YARD_BIND` takes a comma-separated list. Keep loopback, so SSH hosts still work, and add one address the proxy can reach, such as the gateway of the proxy's Docker network: `YARD_BIND=127.0.0.1,10.0.1.1`.
- `YARD_ALLOW_ORIGIN` names the page's URL, as in the container.
- Put both in a drop-in, such as `~/.config/systemd/user/yardd.service.d/web.conf`, so **Update Crew** (which rewrites `yardd.service`) keeps them.
- yardd has no sign-in, and it now runs as you. Firewall the port so only loopback and the proxy reach it: on Linux, any container can reach the host's address on a Docker network.

## What the host card tells you

| The card says | What it means |
|---|---|
| Can't find `devbox` | The name doesn't resolve from your Mac. Use the full Tailscale name. |
| SSH refused the login | `ssh` needs a password or the key isn't accepted. Fix it in Terminal first. |
| The host key is not trusted yet | Run `ssh <destination>` once and accept the key. |
| SSH works, but Crew isn't running | Install it from the card. |
| Connection lost. Reconnecting… | The link dropped; it retries at once, then with backoff up to 30 s. |
| Can't reach Crew at `address` | A host added by address doesn't answer. Check that it is on and on the same network. |
