import SwiftUI

struct ServiceTile: View {
    let service: ConnectorService
    var size: CGFloat = 40

    private static let colors: [String: UInt32] = [
        "linear": 0x5e6ad2, "datadog": 0x632ca6, "figma": 0xf24e1e, "googledrive": 0x4285f4, "gmail": 0xea4335, "atlassian": 0x0052cc,
        "metabase": 0x509ee3, "stripe": 0x635bff, "supabase": 0x2fb878, "cloudflare": 0xf38020,
    ]

    var body: some View {
        Group {
            if let known = service.known {
                Image("Marks/service-\(known.id)")
                    .resizable()
                    .renderingMode(.template)
                    .scaledToFit()
                    .frame(width: size * 0.54, height: size * 0.54)
                    .foregroundStyle(Self.colors[known.id].map(Self.color) ?? .primary)
            } else {
                Text(service.name.first { $0.isLetter || $0.isNumber }.map { String($0).uppercased() } ?? "?")
                    .font(.system(size: size * 0.44, weight: .semibold, design: .rounded))
                    .foregroundStyle(.secondary)
            }
        }
        .frame(width: size, height: size)
        .background(Color(uiColor: .secondarySystemBackground), in: .rect(cornerRadius: size * 0.28, style: .continuous))
        .accessibilityHidden(true)
    }

    private static func color(_ rgb: UInt32) -> Color {
        Color(uiColor: UIColor { style in
            let channel = { (shift: UInt32) in
                let value = CGFloat((rgb >> shift) & 255) / 255
                return style.userInterfaceStyle == .dark ? value + (1 - value) * 0.3 : value
            }
            return UIColor(red: channel(16), green: channel(8), blue: channel(0), alpha: 1)
        })
    }
}

struct ConnectorsView: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var host = "local"
    @State private var query = ""
    @State private var adding = false

    private var store: ConnectorStore { yard.connectors }
    private var accounts: [ConnectorAccount] { store.accounts(host) }
    private var online: Bool { yard.isOnline(host) }

    var body: some View {
        @Bindable var app = app
        NavigationStack(path: $app.connectorPath) {
            list
                .navigationTitle("Connectors")
                .navigationBarTitleDisplayMode(.inline)
                .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search connectors")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Close", systemImage: "xmark") { dismiss() }
                    }
                    ToolbarItem(placement: .primaryAction) {
                        Button("Add your own server", systemImage: "plus") { adding = true }
                            .disabled(!online)
                    }
                }
                .navigationDestination(for: String.self) { id in ServiceView(yard: yard, host: host, id: id) }
                .sheet(isPresented: $adding) { OwnServerView(yard: yard, host: host) { app.connectorPath = [$0] } }
        }
        .task(id: "\(host) \(online) \(accounts.map(\.id).joined())\(store.knowsEngines(host))") {
            if online { store.check(host, accounts) }
        }
    }

    private var list: some View {
        let asks = yard.connectorAsks(on: host)
        let all = store.services(host, among: accounts, asked: asks.map(\.ask.service)).filter { ConnectorRules.matches($0, query) }
        let asked = Set(asks.map { ConnectorService(named: $0.ask.service).id })
        let needs = all.filter { asked.contains($0.id) || $0.section == .needs }
        let rest = all.filter { service in !needs.contains { $0.id == service.id } }
        let checking = online && accounts.contains { store.listing(host, $0).map { $0.loading && $0.servers == nil } ?? !$0.signedOut }
        return List {
            if yard.hosts.count > 0 {
                Picker("Host", selection: $host) {
                    ForEach(["local"] + yard.hosts.map(\.id), id: \.self) { Text(yard.hostLabel($0)).tag($0) }
                }
                .pickerStyle(.menu)
            }
            if !online {
                notice("Connect to \(yard.hostLabel(host)) to view or change its connectors.", "wifi.slash")
            }
            ForEach(accounts.filter { $0.signedOut || problem($0) != nil }) { account in
                notice(account.signedOut ? "\(account.label) is logged out on \(yard.hostLabel(host)). Log in there to see its connectors." : "\(account.label): \(problem(account) ?? "")",
                       "exclamationmark.triangle")
            }
            section("Needs you", needs) { service in
                let who = asks.filter { ConnectorService(named: $0.ask.service).id == service.id }.map { yard.agentOf($0.session)?.name ?? $0.session.displayTitle }
                return who.isEmpty ? nil : "Asked for by \(who.joined(separator: ", "))"
            }
            section("Connected", rest.filter { $0.section == .connected })
            if checking {
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Checking connectors…").foregroundStyle(.secondary)
                }
                .listRowSeparator(.hidden)
            }
            section("Available", rest.filter { $0.section == .available })
            if query.isEmpty, host == "local", !yard.demo, let page = slackConnectorsURL(yard.host) {
                Section("Messaging") {
                    Link(destination: page) {
                        LabeledContent("Slack for your mates") { Image(systemName: "arrow.up.right") }
                    }
                }
            }
            if all.isEmpty { ContentUnavailableView.search(text: query).listRowSeparator(.hidden) }
        }
        .crewList()
        .refreshable { store.check(host, accounts, again: true) }
        .accessibilityIdentifier("connectors-list")
    }

    private func problem(_ account: ConnectorAccount) -> String? {
        store.listing(host, account).flatMap { $0.servers == nil ? $0.error : nil }
    }

    private func notice(_ text: String, _ symbol: String) -> some View {
        Label(text, systemImage: symbol)
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .listRowSeparator(.hidden)
    }

    @ViewBuilder private func section(_ title: String, _ services: [ConnectorService], note: @escaping (ConnectorService) -> String? = { _ in nil }) -> some View {
        if !services.isEmpty {
            Section(title) {
                ForEach(services.prefix(60)) { service in
                    NavigationLink(value: service.id) {
                        HStack(spacing: 12) {
                            ServiceTile(service: service)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(service.name).font(.body.weight(.semibold))
                                Text(note(service) ?? service.summary(accounts))
                                    .font(.subheadline)
                                    .foregroundStyle(service.section == .needs && note(service) == nil ? Color.yardBad : .secondary)
                                    .lineLimit(1)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                    .accessibilityIdentifier("connector-\(service.id)")
                }
                if services.count > 60 {
                    Text("\(services.count - 60) more. Search to find one.").font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
    }
}

struct ServiceView: View {
    let yard: Yard
    let host: String
    let id: String
    @State private var removing: ConnectorEntry?
    @State private var saving: String?
    @State private var problem: String?

    private var store: ConnectorStore { yard.connectors }

    var body: some View {
        let accounts = store.accounts(host)
        let service = store.services(host, among: accounts, asked: yard.connectorAsks(on: host).map(\.ask.service)).first { $0.id == id }
            ?? ConnectorService(named: id)
        let flow = store.flow(host, id)
        List {
            header(service)
            if let flow {
                Section { ConnectFlowView(yard: yard, host: host, flow: flow) }
                    .listRowSeparator(.hidden)
            }
            Section {
                ForEach(accounts) { account in row(account, service, busy: flow?.running == true) }
                let targets = accounts.compactMap { store.target(host, service, $0) }.filter(\.signsIn)
                if targets.count > 1, flow?.running != true {
                    Button("Connect on all \(targets.count) accounts") { store.connect(host, service, targets) }
                        .font(.body.weight(.semibold))
                        .disabled(!yard.isOnline(host))
                }
            } header: {
                Text("Accounts on \(yard.hostLabel(host))")
            } footer: {
                Text("Each account signs in on its own. A session uses the account it runs on.")
            }
            whoMayUse(service)
            if let problem { Text(problem).foregroundStyle(Color.yardBad) }
        }
        .crewList()
        .navigationTitle(service.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Button("Check again", systemImage: "arrow.clockwise") { store.check(host, accounts, again: true) }
                .disabled(!yard.isOnline(host))
        }
        .confirmationDialog(removing?.plugin.map { "Turn off the \($0) plugin?" } ?? "Remove \(service.name)?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                            titleVisibility: .visible, presenting: removing) { entry in
            Button(entry.plugin == nil ? "Remove from \(entry.account.label)" : "Turn off for \(entry.account.label)", role: .destructive) { store.remove(host, entry.account, entry.server.name) }
                .disabled(!yard.isOnline(host))
        } message: { entry in
            Text(entry.plugin == nil ? "Sessions on this account lose it." : "Sessions on this account lose the whole plugin, its skills and other connectors too.")
        }
    }

    private func header(_ service: ConnectorService) -> some View {
        HStack(spacing: 14) {
            ServiceTile(service: service, size: 56)
            VStack(alignment: .leading, spacing: 3) {
                Text(service.name).font(.title2.weight(.bold))
                let facts = [service.about, [service.origin, service.known?.note, service.tools > 0 ? "\(service.tools) tools" : nil].compactMap { $0 }.joined(separator: " · ")]
                ForEach(facts.filter { !$0.isEmpty }, id: \.self) { Text($0).font(.subheadline).foregroundStyle(.secondary) }
            }
        }
        .padding(.vertical, 6)
        .listRowSeparator(.hidden)
    }

    private func row(_ account: ConnectorAccount, _ service: ConnectorService, busy: Bool) -> some View {
        let entry = service.entry(for: account)
        let target = store.target(host, service, account)
        let isRemoving = entry.map { store.isRemoving(host, account, $0.server.name) } ?? false
        return HStack(spacing: 12) {
            EngineMark(engine: account.mark, size: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text(account.label).font(.body.weight(.medium))
                Text(account.signedOut ? "Logged out" : entry.map { "\($0.server.status.label) · \($0.server.shown.via)" } ?? "Not added")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                if let error = entry.flatMap({ store.problem(host, account, $0.server.name) ?? ($0.server.status == .failed ? $0.server.error : nil) }) {
                    Text(ConnectorRules.shortError(error)).font(.footnote).foregroundStyle(Color.yardBad)
                }
            }
            Spacer(minLength: 8)
            if isRemoving || store.listing(host, account)?.loading == true {
                ProgressView()
            } else if let target {
                action(target, service).disabled(busy || !yard.isOnline(host))
            } else if entry?.server.status == .connected {
                Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.yardOk).accessibilityHidden(true)
            }
        }
        .padding(.vertical, 4)
        .swipeActions(edge: .trailing) {
            if let entry, entry.removable, yard.isOnline(host) { takeOut(entry).tint(.yardBad) }
        }
        .contextMenu {
            if let entry, entry.removable, yard.isOnline(host) { takeOut(entry, role: .destructive) }
        }
    }

    private func takeOut(_ entry: ConnectorEntry, role: ButtonRole? = nil) -> some View {
        Button(entry.plugin == nil ? "Remove" : "Turn off", systemImage: entry.plugin == nil ? "trash" : "power", role: role) { removing = entry }
    }

    @ViewBuilder private func action(_ target: ConnectorTarget, _ service: ConnectorService) -> some View {
        switch target.kind {
        case .auth, .add:
            Button("Connect") { store.connect(host, service, [target]) }
                .buttonStyle(.glassProminent)
                .accessibilityLabel("Connect \(service.name) for \(target.account.label)")
        case .open(let url):
            Link("Connect on ChatGPT", destination: url).buttonStyle(.glass)
        case .retry:
            Button("Retry") { store.reconnect(host, target.account, target.server) }.buttonStyle(.glass)
        }
    }

    @ViewBuilder private func whoMayUse(_ service: ConnectorService) -> some View {
        let agents = yard.agents.filter { $0.host == host && !$0.setup }
        let automations = yard.automations[host] ?? []
        if !service.entries.isEmpty, !agents.isEmpty || !automations.isEmpty {
            Section {
                ForEach(agents) { agent in
                    let names = names(service, agent.engine, agent.account)
                    toggle(agent.id, agent.name, names, on: names.contains { ConnectorRules.isOn(agent.mcp, $0) }) {
                        await yard.setConnector(names, on: $0, for: agent)
                    } icon: {
                        AgentAvatar(id: agent.id, color: agent.color, face: agent.face, size: 28)
                    }
                }
                ForEach(automations) { automation in
                    let names = names(service, automation.engine, automation.account)
                    toggle(automation.id, automation.name, names, on: names.contains { ConnectorRules.isOn(automation.mcp, $0) }) {
                        await yard.setConnector(names, on: $0, for: automation, host: host)
                    } icon: {
                        Image(systemName: "clock.arrow.2.circlepath").foregroundStyle(.secondary).frame(width: 28)
                    }
                }
            } header: {
                Text("Who may use it")
            } footer: {
                Text("Your own sessions always can. Mates and automations only when switched on here.")
            }
        }
    }

    private func names(_ service: ConnectorService, _ engine: Engine, _ account: String) -> [String] {
        let id = ConnectorRules.account(engine: engine, account: account)
        return service.entries.filter { $0.account.id == id }.map(\.server.name)
    }

    private func toggle<Icon: View>(_ id: String, _ name: String, _ names: [String], on: Bool, set: @escaping (Bool) async -> String?, @ViewBuilder icon: () -> Icon) -> some View {
        let icon = icon()
        return Toggle(isOn: Binding(get: { on }, set: { value in
            saving = id
            Task {
                problem = await set(value)
                saving = nil
            }
        })) {
            HStack(spacing: 12) {
                icon
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                    if names.isEmpty { Text("Not on its account").font(.footnote).foregroundStyle(.secondary) }
                }
            }
        }
        .tint(.yardOk)
        .disabled(names.isEmpty || saving != nil || !yard.isOnline(host))
    }
}

struct ConnectFlowView: View {
    let yard: Yard
    let host: String
    let flow: ConnectorFlow
    @Environment(\.openURL) private var openURL
    @State private var address = ""

    private var store: ConnectorStore { yard.connectors }
    private var service: String { flow.service.id }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if flow.targets.count > 1 {
                Text("\(flow.target.account.label) · \(flow.at + 1) of \(flow.targets.count)").font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
            }
            switch flow.step {
            case .adding: progress("Adding \(flow.service.name)…")
            case .preparing: progress("Getting the sign-in page…")
            case .finishing: progress("Finishing the sign-in…")
            case .signIn(let url, let paste): signIn(url, paste)
            case .failed(let why):
                Text(why).foregroundStyle(Color.yardBad)
                HStack(spacing: 10) {
                    Button("Try again") { store.again(host, service) }.buttonStyle(.glassProminent)
                    Button("Dismiss") { store.dismiss(host, service) }.buttonStyle(.glass)
                }
            case .done:
                HStack {
                    Label("Connected. Running sessions have it now.", systemImage: "checkmark.circle.fill").foregroundStyle(Color.yardOk)
                    Spacer()
                    Button("Dismiss", systemImage: "xmark") { store.dismiss(host, service) }.labelStyle(.iconOnly).buttonStyle(.plain)
                }
            }
        }
        .font(.subheadline)
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.fill.quinary, in: .rect(cornerRadius: 18, style: .continuous))
        .accessibilityIdentifier("connect-flow")
    }

    private func progress(_ text: String) -> some View {
        HStack(spacing: 10) {
            ProgressView()
            Text(text).foregroundStyle(.secondary)
            Spacer()
            Button("Cancel") { store.dismiss(host, service) }.buttonStyle(.plain).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private func signIn(_ url: URL, _ paste: Bool) -> some View {
        Text(paste
            ? "1. Approve Crew on \(flow.service.name)’s page.\n2. Safari then lands on a page that does not load. That is expected: copy its address.\n3. Come back and paste it here."
            : "Approve Crew on \(flow.service.name)’s page. This updates by itself once it is connected.")
        Button {
            openURL(url)
        } label: {
            Label("Open the sign-in page", systemImage: "safari").frame(maxWidth: .infinity)
        }
        .buttonStyle(.glassProminent)
        if paste {
            HStack(spacing: 8) {
                TextField("http://localhost:…/callback?code=…", text: $address)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(Color(uiColor: .systemBackground), in: .rect(cornerRadius: 12))
                    .submitLabel(.done)
                    .onSubmit { finish(address) }
                if address.isEmpty {
                    PasteButton(payloadType: String.self) { values in
                        guard let value = values.first else { return }
                        Task { @MainActor in finish(value) }
                    }
                    .labelStyle(.titleOnly)
                    .buttonBorderShape(.capsule)
                } else {
                    Button("Finish") { finish(address) }.buttonStyle(.glassProminent)
                }
            }
        }
        Button("Cancel") { store.dismiss(host, service) }.buttonStyle(.plain).foregroundStyle(.secondary)
    }

    private func finish(_ text: String) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        address = text
        guard ConnectorRules.webPage(text) != nil else { return }
        store.paste(host, service, text)
    }
}

struct OwnServerView: View {
    let yard: Yard
    let host: String
    let added: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var url = "https://"
    @State private var account = ""

    private var accounts: [ConnectorAccount] { yard.connectors.accounts(host).filter { !$0.signedOut } }
    private var problem: String? { ConnectorRules.newServerProblem(name, url, onHost: picked?.engine == "crew") }
    private var picked: ConnectorAccount? { accounts.first { $0.id == account } }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    TextField("Name", text: $name)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("https://mcp.example.com/mcp", text: $url)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                    Picker("Account", selection: $account) {
                        ForEach(accounts) { Text($0.label).tag($0.id) }
                    }
                    .pickerStyle(.menu)
                } footer: {
                    Text(name.isEmpty ? picked?.engine == "crew" ? "Any MCP server with an https address, or one on this host at http://localhost." : "Any MCP server with an https address." : problem ?? "Crew adds it, then opens its sign-in page if it has one.")
                }
            }
            .crewList()
            .navigationTitle("Your own server")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", systemImage: "xmark") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add", systemImage: "checkmark") { add() }
                        .disabled(problem != nil || !accounts.contains { $0.id == account })
                }
            }
            .onAppear { if account.isEmpty { account = accounts.first?.id ?? "" } }
        }
        .presentationDetents([.medium, .large])
    }

    private func add() {
        guard let account = accounts.first(where: { $0.id == account }) else { return }
        let service = ConnectorService(named: name)
        yard.connectors.connect(host, service, [ConnectorTarget(kind: .add(url: url), account: account, server: name)])
        dismiss()
        added(service.id)
    }
}

struct ConnectorAskCard: View {
    let yard: Yard
    let sessionId: String
    let ask: ConnectorItem
    @State private var problem: String?
    @State private var saving = false

    private var store: ConnectorStore { yard.connectors }

    var body: some View {
        if let session = yard.sessions[sessionId] {
            let account = store.account(session.host, engine: session.engine, account: session.account)
            let service = store.service(session.host, named: ask.service, for: account)
            if let outcome = ask.outcome {
                NoteLine(text: outcome == .connected ? "\(service.name) connected" : "\(service.name) not connected. The agent was told.",
                         symbol: outcome == .connected ? "checkmark.circle" : "powerplug")
            } else {
                card(session, account, service)
            }
        }
    }

    private func card(_ session: SessionMeta, _ account: ConnectorAccount, _ service: ConnectorService) -> some View {
        let host = session.host
        let flow = store.flow(host, service.id)
        let listing = store.listing(host, account)
        let connected = service.entry(for: account)?.server.status == .connected
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                ServiceTile(service: service)
                VStack(alignment: .leading, spacing: 2) {
                    Text(connected ? "Use \(service.name)?" : "Connect \(service.name)").font(.headline)
                    Text(ask.reason.isEmpty ? "\(account.label) on \(yard.hostLabel(host))" : ask.reason).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            if let problem { Text(problem).font(.footnote).foregroundStyle(Color.yardBad) }
            if let flow {
                ConnectFlowView(yard: yard, host: host, flow: flow)
            } else {
                HStack(spacing: 10) {
                    if connected {
                        Button("Allow") { allow(session, service, service.names(for: account)) }.buttonStyle(.glassProminent).disabled(saving)
                    } else if let target = store.target(host, service, account) {
                        switch target.kind {
                        case .auth, .add: Button("Connect") { store.connect(host, service, [target]) }.buttonStyle(.glassProminent)
                        case .open(let url): Link("Connect on ChatGPT", destination: url).buttonStyle(.glassProminent)
                        case .retry: Button("Retry") { store.reconnect(host, account, target.server) }.buttonStyle(.glassProminent)
                        }
                    } else if listing?.servers == nil, listing?.error == nil {
                        ProgressView()
                    }
                    Button("Not now") { yard.resolveConnector(sessionId, ask.requestId, service.name, connected: false) }.buttonStyle(.glass)
                }
                .disabled(!yard.isOnline(host))
                if let error = listing?.error { Text(error).font(.footnote).foregroundStyle(Color.yardBad) }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.fill.quinary, in: .rect(cornerRadius: 20, style: .continuous))
        .task(id: yard.isOnline(host)) { if yard.isOnline(host) { store.check(host, [account]) } }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("connector-ask")
    }

    private func allow(_ session: SessionMeta, _ service: ConnectorService, _ names: [String]) {
        saving = true
        Task {
            problem = await yard.allowConnector(session, names)
            saving = false
            if problem == nil { yard.resolveConnector(sessionId, ask.requestId, service.name, connected: true) }
        }
    }
}

struct ConnectorPicker: View {
    let yard: Yard
    let host: String
    let engine: Engine
    let account: String
    @Binding var picked: [String]?

    var body: some View {
        let store = yard.connectors
        let account = store.account(host, engine: engine, account: account)
        let listing = store.listing(host, account)
        let names = ConnectorRules.pickable(listing?.servers ?? [], picked)
        Section {
            ForEach(names, id: \.self) { name in
                let server = listing?.servers?.first { $0.name == name }
                Toggle(isOn: Binding(get: { ConnectorRules.isOn(picked, name) }, set: { on in
                    picked = ConnectorRules.setting([name], on: on, picked: picked, all: names)
                })) {
                    HStack(spacing: 12) {
                        ServiceTile(service: ConnectorService(named: server?.shown.name ?? name), size: 30)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(server?.shown.name ?? name)
                            if let server, server.status != .connected { Text(server.status.label).font(.footnote).foregroundStyle(.secondary) }
                        }
                    }
                }
                .tint(.yardOk)
            }
            if names.isEmpty {
                Text(listing?.loading == true || (listing == nil && yard.isOnline(host)) ? "Checking connectors…" : listing?.error ?? "No connectors on this account yet.")
                    .foregroundStyle(.secondary)
            }
        } header: {
            Text("Connectors")
        } footer: {
            Text("Services it may use on \(account.label). Connect more in Connectors.")
        }
        .task(id: "\(host) \(account.id) \(yard.isOnline(host))") { if yard.isOnline(host) { store.check(host, [account]) } }
    }
}
