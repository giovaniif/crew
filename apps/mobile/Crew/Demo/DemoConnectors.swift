import Foundation

@MainActor
final class DemoConnectors {
    private var servers: [String: [JSON]] = [
        "claude": [
            ["name": "linear", "status": "connected", "source": "user", "tools": 34, "origin": "https://mcp.linear.app"],
            ["name": "sentry", "status": "needs-auth", "source": "user", "tools": 0, "origin": "https://mcp.sentry.dev"],
            ["name": "claude.ai Figma", "status": "connected", "source": "claudeai", "tools": 12],
            ["name": "claude.ai Slack", "status": "connected", "source": "claudeai", "tools": 9],
            [
                "name": "plugin:datadog:mcp", "status": "failed", "source": "plugin", "tools": 0,
                "error": "getaddrinfo EAI_AGAIN not-setup",
            ],
        ],
        "codex": [
            ["name": "linear", "status": "connected", "source": "config", "tools": 34, "origin": "https://mcp.linear.app"],
            ["name": "github", "status": "connected", "source": "chatgpt", "tools": 21, "app": true],
            [
                "name": "warehouse", "status": "failed", "source": "config", "tools": 0,
                "error": "The server closed the connection before it answered.",
            ],
        ],
        "crew": [["name": "posthog", "status": "connected", "source": "crew", "tools": 17, "origin": "https://mcp.posthog.com"]],
    ]

    func handle(_ msg: JSON, deliver: (Double, JSON) -> Void) -> Bool {
        let op = msg["op"].text
        let engine = msg["engine"].text
        let server = msg["server"].string ?? msg["name"].text
        switch op {
        case "engines.status":
            let ready: JSON = ["installed": true, "loggedIn": true]
            deliver(0.1, ["op": "engines", "engines": [
                "claude": ready, "codex": ready, "opencode": ready, "gemini": ready, "grok": ["installed": false, "loggedIn": false],
            ], "accounts": [:]])
        case "mcp.reconnect":
            set(engine, server, ["name": .string(server), "status": "connected", "source": engine == "codex" ? "config" : "user", "tools": 6])
            deliver(0.6, listing(engine))
        case "mcp.status":
            deliver(0.3, listing(engine))
        case "mcp.add":
            set(engine, server, ["name": .string(server), "status": "needs-auth", "source": engine == "codex" ? "config" : "user", "tools": 0])
            deliver(0.4, change(engine, server))
        case "mcp.auth":
            set(engine, server, ["name": .string(server), "status": "connected", "source": engine == "codex" ? "config" : "user", "tools": 18])
            deliver(0.8, ["op": "mcp.auth", "engine": .string(engine), "account": "default", "server": .string(server), "state": "done"])
            deliver(0.9, listing(engine))
        case "mcp.remove":
            servers[engine]?.removeAll { $0["name"].text == server }
            deliver(0.4, change(engine, server))
            deliver(0.5, listing(engine))
        default: return false
        }
        return true
    }

    private func set(_ engine: String, _ name: String, _ value: JSON) {
        if let at = servers[engine]?.firstIndex(where: { $0["name"].text == name }) { servers[engine]?[at] = value }
        else { servers[engine, default: []].append(value) }
    }

    private func listing(_ engine: String) -> JSON {
        ["op": "mcp", "engine": .string(engine), "account": "default", "servers": .array(servers[engine] ?? [])]
    }

    private func change(_ engine: String, _ name: String) -> JSON {
        ["op": "mcp.change", "engine": .string(engine), "account": "default", "name": .string(name), "state": "done"]
    }
}
