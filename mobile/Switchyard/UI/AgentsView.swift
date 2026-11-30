import SwiftUI

/// The agents on this host and its remotes: each opens its one conversation.
struct AgentsView: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @State private var deleting: AgentInfo?

    /// The agent shown in the detail column: its start page, or its conversation.
    private var selection: Binding<String?> {
        Binding(
            get: { app.openAgent ?? app.selected.flatMap { sid in yard.agents.first { $0.chat == sid }?.id } },
            set: { id in if let agent = yard.agents.first(where: { $0.id == id }) { open(agent) } }
        )
    }

    var body: some View {
        let groups = hostGroups
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let now = context.date.timeIntervalSince1970 * 1000
            List(selection: selection) {
                if case .offline(let why) = yard.link {
                    OfflineRow(reason: why) { yard.resume() }
                        .listRowSeparator(.hidden)
                }
                ForEach(groups) { group in
                    Section {
                        ForEach(group.list) { row($0, now: now) }
                    } header: {
                        if groups.count > 1 { Text(yard.hostLabel(group.host)) }
                    }
                }
            }
            .listStyle(.plain)
        }
        .overlay {
            if !yard.ready, case .connecting = yard.link {
                ProgressView("Connecting to \(yard.host.host ?? "host")…")
            } else if yard.ready, yard.agents.isEmpty {
                ContentUnavailableView {
                    Label("No agents yet", systemImage: "person.2")
                } description: {
                    Text("An agent has a name, its own instructions and one conversation. Type @ and its name in any message to reach it.")
                } actions: {
                    Button("New agent", systemImage: "plus") { app.agentForm = FormRoute(host: "local", id: "new") }
                        .buttonStyle(.glassProminent)
                }
            }
        }
        .sectionTitle(.agents)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                HostMenu(yard: yard)
            }
            ToolbarItem(placement: .bottomBar) {
                HostStatsPill(yard: yard)
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) {
                Button {
                    app.agentForm = FormRoute(host: "local", id: "new")
                } label: {
                    Label("New agent", systemImage: "plus")
                }
                .accessibilityIdentifier("new-agent")
            }
        }
        .refreshable { yard.resume() }
        .confirmationDialog(deleting.map { "Delete \($0.name)?" } ?? "", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible, presenting: deleting) { agent in
            Button("Delete agent", role: .destructive) {
                Task { if let problem = await yard.deleteAgent(agent.id) { yard.problem = problem } }
            }
        } message: { _ in
            Text("Its conversation goes too.")
        }
    }

    private var hostGroups: [HostGroup<AgentInfo>] {
        let hosts = ["local"] + yard.hosts.map(\.id)
        return hosts.compactMap { h in
            let list = yard.agents.filter { $0.host == h }
            return list.isEmpty ? nil : HostGroup(host: h, list: list)
        }
    }

    private func open(_ agent: AgentInfo) {
        if let chat = agent.chat, yard.sessions[chat] != nil {
            app.openAgent = nil
            app.selected = chat
        } else {
            app.selected = nil
            app.openAgent = agent.id
        }
    }

    private func row(_ agent: AgentInfo, now: Double) -> some View {
        let chat = agent.chat.flatMap { yard.sessions[$0] }
        let offline = agent.host != "local" && !yard.isOnline(agent.host) ? yard.hostLabel(agent.host) : nil
        return AgentRow(agent: agent, runs: runsOn(agent), status: AgentStatus(agent, chat: chat, now: now, offline: offline))
            .tag(agent.id)
            .swipeActions(edge: .trailing) {
                if !agent.builtin {
                    Button { deleting = agent } label: { Label("Delete", systemImage: "trash") }
                        .tint(.yardBad)
                }
                Button { app.agentForm = FormRoute(host: agent.host, id: agent.id) } label: { Label("Edit", systemImage: "pencil") }
            }
            .contextMenu {
                Button("Message", systemImage: "bubble.left") { open(agent) }
                Button("Edit", systemImage: "pencil") { app.agentForm = FormRoute(host: agent.host, id: agent.id) }
                if !agent.builtin {
                    Button("Delete", systemImage: "trash", role: .destructive) { deleting = agent }
                }
            }
    }

    /// "Sonnet 5.5 · High · Ask first": how it runs, in the pickers' words.
    private func runsOn(_ agent: AgentInfo) -> String {
        agentRunsOn(agent, models: yard.modelsOn(agent.host)[agent.engine] ?? [])
    }
}

func agentRunsOn(_ agent: AgentInfo, models list: [ModelInfo]) -> String {
    let fallback = list.first(where: \.isDefault) ?? list.first
    let model = agent.model.isEmpty ? (fallback?.name ?? "\(agent.engine.name) default") : (list.first { $0.id == agent.model }?.name ?? agent.model)
    return [model, agent.effort.capitalized, agent.permission.label].filter { !$0.isEmpty }.joined(separator: " · ")
}

/// An agent's face: its colour and initial.
struct AgentAvatar: View {
    let name: String
    let color: String
    var size: CGFloat = 40

    var body: some View {
        Circle().fill(agentColor(color).gradient)
            .frame(width: size, height: size)
            .overlay {
                Text(String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
                    .font(.system(size: size * 0.45, weight: .semibold, design: .rounded))
                    .foregroundStyle(.white)
            }
            .accessibilityHidden(true)
    }
}

struct AgentRow: View {
    let agent: AgentInfo
    let runs: String
    let status: AgentStatus

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            AgentAvatar(name: agent.name, color: agent.color)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(agent.name).font(.body.weight(.semibold)).lineLimit(1)
                    Text(agent.setup ? "Setting up" : "@\(agent.handle)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                    if agent.host != "local" {
                        Image(systemName: "cloud").font(.caption).foregroundStyle(.secondary)
                    }
                }
                if !agent.about.isEmpty {
                    Text(agent.about).font(.subheadline).lineLimit(2)
                }
                Text(runs).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                AgentStatusLine(status: status)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

struct AgentStatusLine: View {
    let status: AgentStatus

    var body: some View {
        HStack(spacing: 6) {
            mark
            Text(status.text).lineLimit(1)
        }
        .font(.caption)
        .foregroundStyle(.secondary)
    }

    @ViewBuilder private var mark: some View {
        switch status.tone {
        case .live: PulsingDot(color: .yardInfo)
        case .approval, .needsYou: Image(systemName: "hand.raised.fill").foregroundStyle(Color.yardWarn)
        case .bad: Image(systemName: "exclamationmark.circle").foregroundStyle(Color.yardBad)
        case .offline: Image(systemName: "wifi.slash")
        case .ok: Image(systemName: "checkmark.circle")
        case .quiet: Image(systemName: "circle.dashed")
        }
    }
}

/// An agent with no conversation yet: its first message starts one.
struct AgentStartView: View {
    let yard: Yard
    let agent: AgentInfo
    @Environment(AppModel.self) private var app
    @State private var uploads: [UploadDraft] = []
    @State private var sending = false
    @State private var problem: String?

    private var key: String { "agent:\(agent.id)" }
    private var draft: Binding<String> { Binding(get: { yard.drafts[key] ?? "" }, set: { yard.drafts[key] = $0 }) }
    private var online: Bool { yard.isOnline(agent.host) }

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                AgentAvatar(name: agent.name, color: agent.color, size: 84)
                    .padding(.top, 32)
                Text(agent.setup ? "Hi! What should I do?" : "Message \(agent.name)")
                    .font(.title.weight(.bold))
                    .multilineTextAlignment(.center)
                Text(agent.setup
                     ? "Tell it in your own words. It picks a name, writes its own instructions and sets itself up."
                     : (agent.about.isEmpty ? "@\(agent.handle)" : agent.about))
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                VStack(alignment: .leading, spacing: 6) {
                    Label(agentRunsOn(agent, models: yard.modelsOn(agent.host)[agent.engine] ?? []), systemImage: "cpu")
                    Label(where_, systemImage: agent.host == "local" ? "folder" : "cloud")
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.fill.quinary, in: .rect(cornerRadius: 16, style: .continuous))
                if !online, agent.host != "local" {
                    NoteLine(text: "\(yard.hostLabel(agent.host)) is offline", symbol: "wifi.slash")
                }
                if let problem { ErrorCard(message: problem) }
            }
            .padding(.horizontal, 18)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Composer(
                text: draft, uploads: $uploads,
                placeholder: agent.setup ? "What it is for, where it works" : "Message \(agent.name)",
                allowVoiceMode: false,
                onSend: send,
                upload: { name, mime, data in await yard.upload(name: name, mime: mime, data: data, sessionId: nil, host: agent.host) }
            )
            .disabled(sending || !online)
            .frame(maxWidth: 760)
        }
        .navigationTitle(agent.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Edit", systemImage: "slider.horizontal.3") { app.agentForm = FormRoute(host: agent.host, id: agent.id) }
            }
        }
    }

    private var where_: String {
        let folder = agent.cwd.isEmpty ? "Its own folder" : tildePath(agent.cwd, home: yard.home[agent.host])
        return agent.host == "local" ? folder : "\(folder) on \(yard.hostLabel(agent.host))"
    }

    private func send() {
        let text = draft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let attachments = uploads.compactMap(\.attachment)
        guard !text.isEmpty || !attachments.isEmpty, !sending else { return }
        sending = true
        problem = nil
        Task {
            let result = await yard.askAgent(agent.id, text: text, attachments: attachments)
            sending = false
            switch result {
            case .success(let sid):
                yard.drafts[key] = nil
                uploads = []
                app.openAgent = nil
                app.selected = sid
            case .failure(let e):
                problem = e.message
            }
        }
    }
}
