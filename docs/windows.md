# Crew on Windows

`Crew-Setup.exe` from the [latest release](https://github.com/giovaniif/crew/releases/latest) installs Crew for your user, with no administrator rights. It needs Windows 10 (2004 or newer) or 11, 64-bit. The installer is not signed with a Windows certificate yet, so SmartScreen may ask: **More info → Run anyway**.

The first window asks where Crew runs. Change it later from the Crew icon by the clock (Windows may keep it behind the **^** arrow): **Where Crew Runs…**. **Check for Updates…** is there too. It works even when the server does not answer.

## Updates

Crew looks for a new version when it opens and every 6 hours, downloads it, and installs it when you close the window. **Restart** in the notice installs it right away. A server you connect to is updated on the server.

## This PC

Crew and the agents run inside [WSL](https://learn.microsoft.com/windows/wsl/), Windows' own Linux, because yardd and the engines' tools are Unix programs.

1. Without WSL, click **Install Linux**. Windows asks for permission, may restart, and has you choose a Linux user name. Open Crew again after that.
2. Click **Use this PC**. Crew installs itself in your default Linux with [the script that sets up servers](../scripts/remote-install.sh) and opens.
3. Install the engines in Linux, not in Windows, and log in from Crew's **Settings → Accounts**: `npm install -g @anthropic-ai/claude-code`, `npm install -g @openai/codex`.

Projects are fastest inside Linux (`~/code`). Windows folders work too, as `/mnt/c/Users/you/code`.

Linux stays awake while the Crew window is open. After you close it, Windows may put Linux to sleep, and a running turn stops with it. For agents that work while the PC is off, use a server.

A new version of the app updates the Crew in Linux the next time it opens.

## A server

Type the address you open Crew at in a browser, such as `crew.example.com`. Nothing is installed in Linux. If something in front of the server asks for a sign-in, it asks in the window and stays signed in there.

Without a web address, choose **This PC** and add the server under **Hosts** ([remote hosts](remote-hosts.md)).

## Local tools

A Crew session on your server can use an MCP server running on your PC, such as the one in Figma desktop. Open the Crew icon by the clock, choose **Local Tools…**, and add a name and its address, such as `figma` and `http://127.0.0.1:3845/mcp`. In Figma, turn on its desktop MCP server first.

- Sessions see it as `pc-figma`. A session that was already running picks it up the next time its engine starts.
- It works only while Crew is open on the PC.
- Server names starting with `pc-` are Crew's: one you set up yourself with such a name is replaced.
- The list holds up to 16 tools. Every session you start gets all of them. Mates, automations and sessions answering Slack do not.
- Only MCP servers with an HTTP address on this PC. Ones that start from a command are not supported yet.
- A link a tool returns to `localhost` on your PC, such as an image, cannot be opened from the server.
