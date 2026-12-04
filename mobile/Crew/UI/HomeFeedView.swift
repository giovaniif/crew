import SwiftUI

struct HomeFeedView: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @Environment(\.horizontalSizeClass) private var size
    @Environment(\.openURL) private var openURL
    @State private var query = ""
    @State private var deleting: AgentInfo?

    var body: some View {
        @Bindable var app = app
        let search = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let feed = yard.homeFeed
        let shown = feed.filter { item in
            guard item.matches(search) else { return false }
            if app.feedFilter != .all { return item.filter == app.feedFilter }
            return item.filter != .agents || item.updatedAt > 0 || item.needsAttention || !search.isEmpty
        }.sorted(by: FeedItem.mostRecentFirst)
        let attention = shown.filter(\.needsAttention)
        let latest = shown.filter { !$0.needsAttention }
        let archived = search.isEmpty || (app.feedFilter != .all && app.feedFilter != .sessions) ? [] :
            yard.homeSessions.filter { $0.archived && FeedItem.session($0).matches(search) }
                .sorted { $0.updatedAt > $1.updatedAt }

        List(selection: $app.selection) {
            VStack(alignment: .leading, spacing: 8) {
                HostStatsPill(yard: yard)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                filters(feed)
            }
            .listRowSeparator(.hidden)
            if case .offline(let problem) = yard.link {
                OfflineRow(reason: problem) { yard.resume() }.listRowSeparator(.hidden)
            }
            if let sync = yard.slack.sync, sync.running, app.feedFilter == .all || app.feedFilter == .slack {
                SlackImportRow(sync: sync)
            }
            if !attention.isEmpty {
                Section("Needs you") { ForEach(attention) { feedRow($0) } }
            }
            if !latest.isEmpty {
                Section(latest.contains(where: \.pinned) ? "Pinned, then latest" : "Latest") {
                    ForEach(latest.filter(\.pinned) + latest.filter { !$0.pinned }) { feedRow($0) }
                }
            }
            if !archived.isEmpty {
                Section("Archived") { ForEach(archived) { feedRow(.session($0)) } }
            }
            if app.feedFilter == .agents && search.isEmpty {
                Button("New agent", systemImage: "plus", action: newAgent)
                    .buttonStyle(.borderless)
            }
            if shown.isEmpty && archived.isEmpty {
                if !yard.ready, case .connecting = yard.link {
                    ProgressView("Connecting…")
                } else if !search.isEmpty {
                    ContentUnavailableView.search(text: search)
                } else if app.feedFilter == .slack && yard.link == .online && !yard.slack.shown {
                    ContentUnavailableView {
                        Label("Connect Slack", systemImage: "number")
                    } description: {
                        Text("Connect your Slack account on \(yard.host.host ?? "this Crew host") to share its inbox across devices.")
                    } actions: {
                        Button("Open Connectors", action: openConnectors)
                            .buttonStyle(.borderless)
                    }
                } else if app.feedFilter != .agents {
                    ContentUnavailableView("Nothing here yet", systemImage: "bubble.left.and.bubble.right")
                }
            }
        }
        .listStyle(.plain)
        .listSectionSpacing(12)
        .navigationTitle("Crew")
        .navigationBarTitleDisplayMode(.large)
        .searchable(text: $query, prompt: "Search Crew")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { HostMenu(yard: yard) }
            ToolbarItem(placement: .topBarTrailing) { BugReportButton(yard: yard, page: "#/") }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("More", systemImage: "ellipsis.circle") {
                    Button("Automations", systemImage: "clock.arrow.2.circlepath") { app.showAutomations = true }
                    Button("Connectors", systemImage: "powerplug", action: openConnectors)
                    Button("Settings", systemImage: "gearshape") { app.showSettings = true }
                }
            }
            if size == .compact {
                DefaultToolbarItem(kind: .search, placement: .bottomBar)
                ToolbarSpacer(.fixed, placement: .bottomBar)
            } else {
                ToolbarSpacer(.flexible, placement: .bottomBar)
            }
            ToolbarItem(placement: .bottomBar) {
                Menu {
                    Button("New session", systemImage: "square.and.pencil") { app.showNew = true }
                        .accessibilityIdentifier("new-session")
                    Button("Message in Slack", systemImage: "bubble.left") { app.showSlackCompose = true }
                    Button("New agent", systemImage: "person.badge.plus", action: newAgent)
                        .accessibilityIdentifier("new-agent")
                } label: {
                    Label("Compose", systemImage: "square.and.pencil")
                }
                .accessibilityIdentifier("compose-menu")
            }
        }
        .refreshable {
            yard.resume()
            if app.feedFilter == .all || app.feedFilter == .slack { yard.slackSyncNow() }
        }
        .confirmationDialog("Delete this agent?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible, presenting: deleting) { agent in
            Button("Delete \(agent.name)", role: .destructive) {
                Task { if let problem = await yard.deleteAgent(agent.id) { yard.problem = problem } }
            }
        } message: { _ in
            Text("Its conversation goes too.")
        }
    }

    private func filters(_ feed: [FeedItem]) -> some View {
        let sessions = feed.count(where: { $0.filter == .sessions })
        return ScrollView(.horizontal) {
            GlassEffectContainer(spacing: 6) {
                HStack(spacing: 6) {
                    ForEach(FeedFilter.allCases) { filter in
                        Button {
                            app.feedFilter = filter
                        } label: {
                            HStack(spacing: 4) {
                                Text(filter.title)
                                if filter == .sessions {
                                    Text(sessions, format: .number).monospacedDigit().foregroundStyle(.secondary)
                                } else if filter == .slack, yard.slack.unread > 0 {
                                    SlackUnreadBadge(count: yard.slack.unread)
                                } else if filter == .agents, feed.contains(where: { $0.filter == .agents && $0.needsAttention }) {
                                    Circle().fill(Color.yardWarn).frame(width: 7, height: 7)
                                        .accessibilityLabel("Needs attention")
                                }
                            }
                            .font(.subheadline.weight(.semibold))
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .frame(minHeight: 44)
                        }
                        .buttonStyle(.plain)
                        .glassEffect(.regular.tint(app.feedFilter == filter ? Color.accentColor.opacity(0.25) : .clear).interactive(), in: .capsule)
                        .accessibilityAddTraits(app.feedFilter == filter ? .isSelected : [])
                    }
                }
                .padding(.vertical, 8)
            }
        }
        .contentMargins(.horizontal, 10, for: .scrollContent)
        .scrollIndicators(.hidden)
    }

    private func feedRow(_ item: FeedItem) -> some View {
        row(item)
            .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
    }

    @ViewBuilder private func row(_ item: FeedItem) -> some View {
        switch item {
        case .session(let session):
            SessionRow(session: session, hostLabel: session.isRemote ? yard.hostLabel(session.host) : nil)
                .accessibilityIdentifier("session-row-\(session.id)")
                .tag(item.id)
                .swipeActions(edge: .leading) { pin(session) }
                .swipeActions(edge: .trailing) { archive(session) }
                .contextMenu {
                    pin(session)
                    archive(session)
                    if session.status == .running {
                        Button("Stop", systemImage: "stop.circle", role: .destructive) { yard.interrupt(session.id) }
                    }
                }
        case .slack(let conversation):
            SlackConversationRow(c: conversation, showKind: app.feedFilter == .all)
                .accessibilityIdentifier("slack-row-\(conversation.channel)")
                .tag(item.id)
                .swipeActions(edge: .leading) { slackPin(conversation).tint(.yardWarn) }
                .swipeActions(edge: .trailing) { markRead(conversation) }
                .contextMenu {
                    slackPin(conversation)
                    markRead(conversation)
                }
        case .agent(let agent, let chat):
            let offline = agent.host != "local" && !yard.isOnline(agent.host) ? yard.hostLabel(agent.host) : nil
            let status = AgentStatus(agent, chat: chat, now: Date.now.timeIntervalSince1970 * 1000, offline: offline)
            AgentRow(agent: agent, status: status, chat: chat, showKind: app.feedFilter == .all)
                .accessibilityIdentifier("agent-row-\(agent.id)")
                .tag(item.id)
                .swipeActions(edge: .leading) { if let chat { pin(chat) } }
                .swipeActions(edge: .trailing) { edit(agent) }
                .contextMenu {
                    Button("Message", systemImage: "bubble.left") { app.selection = item.id }
                    if let chat { pin(chat) }
                    edit(agent)
                    if !agent.builtin {
                        Button("Delete", systemImage: "trash", role: .destructive) { deleting = agent }
                    }
                }
        }
    }

    private func pin(_ session: SessionMeta) -> some View {
        Button(session.pinned ? "Unpin" : "Pin", systemImage: session.pinned ? "pin.slash" : "pin") {
            yard.setPinned(session.id, !session.pinned)
        }
        .tint(.yardWarn)
    }

    private func archive(_ session: SessionMeta) -> some View {
        Button(session.archived ? "Unarchive" : "Archive", systemImage: session.archived ? "tray.and.arrow.up" : "archivebox") {
            yard.setArchived(session.id, !session.archived)
            if !session.archived, app.selected == session.id { app.selected = nil }
        }
        .tint(.indigo)
    }

    private func slackPin(_ conversation: SlackConversation) -> some View {
        Button(conversation.favorite ? "Unpin" : "Pin", systemImage: conversation.favorite ? "pin.slash" : "pin") {
            yard.slackFavorite(team: conversation.team, channel: conversation.channel, on: !conversation.favorite)
        }
    }

    @ViewBuilder private func markRead(_ conversation: SlackConversation) -> some View {
        if conversation.unread > 0 {
            Button("Mark read", systemImage: "envelope.open") {
                yard.slackRead(team: conversation.team, channel: conversation.channel, ts: conversation.lastTs)
            }
            .tint(.gray)
        }
    }

    private func edit(_ agent: AgentInfo) -> some View {
        Button("Edit", systemImage: "pencil") { app.agentForm = FormRoute(host: agent.host, id: agent.id) }
    }

    private func openConnectors() {
        guard var address = URLComponents(url: yard.host, resolvingAgainstBaseURL: false) else { return }
        address.fragment = "/connectors"
        if let url = address.url { openURL(url) }
    }

    private func newAgent() {
        app.agentForm = FormRoute(host: "local", id: "new")
    }
}

struct FeedKindLabel: View {
    let title: String

    init(_ title: String) { self.title = title }

    var body: some View {
        Text(title)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.secondary)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(.fill.tertiary, in: .capsule)
    }
}
