import Foundation

struct ConnectorServer: Equatable, Sendable, Identifiable {
    enum Status: String, Sendable {
        case connected, needsAuth = "needs-auth", failed, pending, disabled

        var label: String {
            switch self {
            case .connected: "Connected"
            case .needsAuth: "Needs sign-in"
            case .failed: "Not working"
            case .pending: "Connecting"
            case .disabled: "Off"
            }
        }

        var rank: Int {
            switch self {
            case .connected: 0
            case .pending: 1
            case .needsAuth: 2
            case .failed: 3
            case .disabled: 4
            }
        }
    }

    var name: String
    var status: Status
    var source: String
    var tools: Int
    var error: String?
    var origin: String?
    var app: Bool
    var installUrl: URL?
    var id: String { name }

    init(name: String, status: Status = .connected, source: String = "user") {
        self.name = name
        self.status = status
        self.source = source
        tools = 0
        app = false
    }

    init?(_ j: JSON) {
        guard let name = j["name"].string else { return nil }
        self.init(name: name, status: Status(rawValue: j["status"].text) ?? .pending, source: j["source"].text)
        tools = j["tools"].int ?? 0
        error = j["error"].string
        origin = j["origin"].string
        app = j["app"].bool ?? false
        installUrl = j["installUrl"].string.flatMap(ConnectorRules.webPage)
    }

    var removable: Bool { !app && ["user", "config", "crew"].contains(source) }

    var shown: (name: String, via: String) {
        let via = ConnectorRules.sources[source] ?? source
        if let known = ConnectorRules.catalog.first(where: { $0.id == name.lowercased() && (origin == nil || $0.origin == origin) }) { return (known.name, via) }
        if name.hasPrefix("claude.ai ") { return (String(name.dropFirst(10)), "claude.ai") }
        let parts = name.split(separator: ":", maxSplits: 2).map(String.init)
        if parts.count == 3, parts[0] == "plugin" { return (parts[2], "\(parts[1]) plugin") }
        return (name, via)
    }
}

struct KnownService: Equatable, Sendable, Identifiable {
    var id: String
    var name: String
    var about: String
    var url: String?
    var note: String?
    var aliases: [String] = []
    var origin: String? { url.flatMap(ConnectorRules.origin) }
}

struct ConnectorAccount: Equatable, Hashable, Sendable, Identifiable {
    var engine: String
    var account = "default"
    var name = "Default"
    var engineName: String
    var signedOut = false
    var id: String { "\(engine)\n\(account)" }
    var isDefault: Bool { engine == "crew" || account == "default" }
    var label: String { isDefault ? engineName : "\(engineName) · \(name)" }
    var mark: Engine { Engine(rawValue: engine) ?? ConnectorRules.held.first { engineName.hasPrefix($0.name) } ?? .opencode }
}

struct ConnectorEntry: Equatable, Sendable {
    var account: ConnectorAccount
    var server: ConnectorServer

    var plugin: String? {
        guard account.engine == "claude", server.source == "plugin" else { return nil }
        let parts = server.name.split(separator: ":", maxSplits: 2).map(String.init)
        return parts.count == 3 && parts[0] == "plugin" ? parts[1] : nil
    }

    var removable: Bool { plugin != nil || server.removable }
}

struct ConnectorService: Equatable, Sendable, Identifiable {
    enum Section: Sendable { case needs, connected, available }

    var id: String
    var name: String
    var about = ""
    var known: KnownService?
    var entries: [ConnectorEntry] = []

    init(id: String, name: String, known: KnownService?) {
        self.id = id
        self.name = known?.name ?? name
        about = known?.about ?? ""
        self.known = known
    }

    init(named name: String) {
        let known = ConnectorRules.known(ConnectorServer(name: name))
        self.init(id: known?.id ?? ConnectorRules.serviceId(name), name: name, known: known)
    }

    var accounts: [ConnectorAccount] {
        var seen = Set<String>()
        return entries.map(\.account).filter { seen.insert($0.id).inserted }
    }

    var tools: Int { entries.map(\.server.tools).max() ?? 0 }
    var origin: String? { (entries.compactMap(\.server.origin).first ?? known?.origin).flatMap { URL(string: $0)?.host } }

    func entry(for account: ConnectorAccount) -> ConnectorEntry? {
        entries.filter { $0.account.id == account.id }.min { $0.server.status.rank < $1.server.status.rank }
    }

    func names(for account: ConnectorAccount) -> [String] {
        entries.filter { $0.account.id == account.id }.map(\.server.name)
    }

    var section: Section {
        let states = accounts.compactMap { entry(for: $0)?.server.status }
        if states.contains(.failed) { return .needs }
        return states.contains(.connected) || states.contains(.pending) ? .connected : .available
    }

    func summary(_ all: [ConnectorAccount]) -> String {
        let states = all.compactMap { a in entry(for: a).map { (a, $0.server.status) } }
        if states.contains(where: { $0.1 == .failed }) { return "Not working" }
        let on = states.filter { $0.1 == .connected }.map(\.0)
        if on.isEmpty { return states.contains { $0.1 == .needsAuth } ? "Needs sign-in" : about }
        if all.count == 1 { return tools > 0 ? "\(tools) \(tools == 1 ? "tool" : "tools")" : "Connected" }
        if on.count == all.count { return "All \(all.count) accounts" }
        return on.count == 1 ? on[0].label : "\(on.count) of \(all.count) accounts"
    }
}

struct ConnectorTarget: Equatable, Sendable {
    enum Kind: Equatable, Sendable { case auth, add(url: String), open(URL), retry }
    var kind: Kind
    var account: ConnectorAccount
    var server: String
    var signsIn: Bool {
        switch kind {
        case .auth, .add: true
        case .open, .retry: false
        }
    }
}

enum ConnectorRules {
    static let own: [Engine] = [.claude, .codex]
    static let held: [Engine] = [.opencode, .grok, .gemini, .antigravity]
    static let deniedByDefault = ["metabase", "claude.ai metabase"]

    static let sources = [
        "claudeai": "claude.ai", "plugin": "Plugin", "user": "Your config", "local": "This folder only", "project": "Project .mcp.json",
        "dynamic": "Added by an app", "managed": "Managed", "enterprise": "Managed", "agent": "Agent", "config": "config.toml",
        "chatgpt": "ChatGPT app", "crew": "Crew",
    ]

    static let known: [KnownService] = [
        KnownService(id: "linear", name: "Linear", about: "Issues, projects and cycles", url: "https://mcp.linear.app/mcp"),
        KnownService(id: "sentry", name: "Sentry", about: "Errors, releases and performance", url: "https://mcp.sentry.dev/mcp"),
        KnownService(id: "datadog", name: "Datadog", about: "Logs, metrics, monitors and traces",
                     url: "https://mcp.datadoghq.com/api/unstable/mcp-server/mcp", note: "US1 site"),
        KnownService(id: "posthog", name: "PostHog", about: "Product analytics and flags", url: "https://mcp.posthog.com/mcp"),
        KnownService(id: "notion", name: "Notion", about: "Pages, databases and comments", url: "https://mcp.notion.com/mcp"),
        KnownService(id: "atlassian", name: "Atlassian", about: "Jira and Confluence", url: "https://mcp.atlassian.com/v1/mcp", aliases: ["jira", "confluence"]),
        KnownService(id: "vercel", name: "Vercel", about: "Deployments and logs", url: "https://mcp.vercel.com"),
        KnownService(id: "github", name: "GitHub", about: "Repositories, issues and pull requests"),
        KnownService(id: "figma", name: "Figma", about: "Files, frames and design tokens"),
        KnownService(id: "gmail", name: "Gmail", about: "Read and draft email"),
        KnownService(id: "googledrive", name: "Google Drive", about: "Search and read your files", aliases: ["drive"]),
        KnownService(id: "metabase", name: "Metabase", about: "Questions and dashboards"),
        KnownService(id: "stripe", name: "Stripe", about: "Payments, customers and invoices"),
        KnownService(id: "supabase", name: "Supabase", about: "Databases, auth and storage"),
        KnownService(id: "cloudflare", name: "Cloudflare", about: "Workers, DNS and zones"),
        KnownService(id: "slack", name: "Slack", about: "Channels and messages"),
    ]
    static let catalog = known.filter { $0.url != nil }

    static func origin(_ url: String) -> String? {
        guard let parts = URLComponents(string: url), let scheme = parts.scheme, let host = parts.host else { return nil }
        return "\(scheme)://\(host)" + (parts.port.map { ":\($0)" } ?? "")
    }

    static func webPage(_ text: String) -> URL? {
        guard let url = URL(string: text), ["https", "http"].contains(url.scheme?.lowercased() ?? ""), url.host != nil else { return nil }
        return url
    }

    static func serviceId(_ name: String) -> String {
        let squeezed = name.lowercased().unicodeScalars.filter { (97...122).contains($0.value) || (48...57).contains($0.value) }
        return squeezed.isEmpty ? name : String(String.UnicodeScalarView(squeezed))
    }

    static func known(_ server: ConnectorServer) -> KnownService? {
        if let origin = server.origin, let match = catalog.first(where: { $0.origin == origin }) { return match }
        let name = serviceId(server.shown.name)
        return known.first { ([$0.id] + $0.aliases).contains(name) } ?? known.first { name.contains($0.id) }
    }

    static func group(_ lists: [(account: ConnectorAccount, servers: [ConnectorServer])]) -> [ConnectorService] {
        var services: [String: ConnectorService] = [:]
        for (account, servers) in lists {
            for server in servers {
                let known = known(server)
                let name = server.shown.name
                let id = known?.id ?? serviceId(name)
                services[id, default: ConnectorService(id: id, name: name, known: known)].entries.append(ConnectorEntry(account: account, server: server))
            }
        }
        return services.values.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    static func target(_ service: ConnectorService, _ account: ConnectorAccount) -> ConnectorTarget? {
        guard !account.signedOut else { return nil }
        guard let server = service.entry(for: account)?.server else {
            guard let known = service.known, let url = known.url, ["claude", "codex", "crew"].contains(account.engine) else { return nil }
            return ConnectorTarget(kind: .add(url: url), account: account, server: known.id)
        }
        switch server.status {
        case .needsAuth:
            if server.app { return server.installUrl.map { ConnectorTarget(kind: .open($0), account: account, server: server.name) } }
            return ConnectorTarget(kind: .auth, account: account, server: server.name)
        case .failed: return ConnectorTarget(kind: .retry, account: account, server: server.name)
        case .connected, .pending, .disabled: return nil
        }
    }

    static func newServerProblem(_ name: String, _ url: String, onHost: Bool = false) -> String? {
        if name.wholeMatch(of: #/[A-Za-z0-9][A-Za-z0-9_-]{0,39}/#) == nil { return "Name it with letters, digits, - or _ (up to 40)." }
        if name.lowercased() == "crew" { return "That name is taken by Crew's own tools." }
        if onHost, url.count <= 300, url.wholeMatch(of: #/http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+([\/?#]\S*)?/#) != nil { return nil }
        if url.count > 300 || url.wholeMatch(of: #/https:\/\/[A-Za-z0-9.:-]+([\/?#]\S*)?/#) == nil { return "The address must be a full https:// URL." }
        return nil
    }

    static func shortError(_ text: String) -> String {
        let clean = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return clean.count > 220 ? String(clean.prefix(219)) + "…" : clean
    }

    static func isOn(_ picked: [String]?, _ name: String) -> Bool {
        picked?.contains(name) ?? !deniedByDefault.contains(name.lowercased())
    }

    static func pickable(_ servers: [ConnectorServer], _ picked: [String]?) -> [String] {
        let names = servers.filter { !$0.app }.map(\.name)
        return names + (picked ?? []).filter { !names.contains($0) }
    }

    static func setting(_ names: [String], on: Bool, picked: [String]?, all: [String]) -> [String] {
        let now = picked ?? all.filter { isOn(nil, $0) }
        return on ? now + names.filter { !now.contains($0) } : now.filter { !names.contains($0) }
    }

    static func matches(_ service: ConnectorService, _ query: String) -> Bool {
        let text = ([service.name, service.about] + service.entries.map { "\($0.server.name) \($0.server.shown.via)" }).joined(separator: " ").lowercased()
        return query.lowercased().split(whereSeparator: \.isWhitespace).allSatisfy { text.contains($0) }
    }

    static func account(engine: Engine, account: String) -> String {
        own.contains(engine) ? "\(engine.rawValue)\n\(account.isEmpty ? "default" : account)" : "crew\ndefault"
    }
}
