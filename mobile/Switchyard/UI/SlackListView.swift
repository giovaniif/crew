import SwiftUI

/// Where the Slack section goes: a conversation, or a thread in one.
enum SlackRoute: Hashable {
    case conversation(team: String, channel: String)
    case thread(team: String, channel: String, ts: String)

    /// The sidebar row's tag (app.selected), beside session ids.
    static let tag = "slack:"
}

/// The Slack section's own stack: the list, then conversations and threads.
struct SlackHome: View {
    let yard: Yard
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app
        NavigationStack(path: $app.slackPath) {
            SlackListView(yard: yard)
                .navigationDestination(for: SlackRoute.self) { route in
                    switch route {
                    case .conversation(let team, let channel):
                        SlackConversationView(yard: yard, team: team, channel: channel)
                    case .thread(let team, let channel, let ts):
                        SlackThreadView(yard: yard, team: team, channel: channel, ts: ts)
                    }
                }
        }
        // Neutral, like the web page: Slack's own colours stay in its cards.
        .tint(.primary)
    }
}

/// The sidebar's row that opens his Slack, with what is unread.
struct SlackEntryRow: View {
    let yard: Yard

    var body: some View {
        let unread = yard.slack.unread
        HStack(spacing: 12) {
            Image(systemName: "number")
                .font(.system(size: 16, weight: .bold))
                .foregroundStyle(.primary)
                .frame(width: 36, height: 36)
                .background(Color.secondary.opacity(0.15), in: .rect(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text("Slack").font(.body.weight(.semibold))
                Text(summary).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 6)
            if unread > 0 { SlackUnreadBadge(count: unread) }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private var summary: String {
        if let sync = yard.slack.sync, sync.running, sync.first { return "Importing your conversations…" }
        let n = yard.slack.inbox.count
        return n == 1 ? "1 conversation" : "\(n) conversations"
    }
}

struct SlackUnreadBadge: View {
    let count: Int

    var body: some View {
        Text(count > 99 ? "99+" : "\(count)")
            .font(.caption.weight(.bold).monospacedDigit())
            .foregroundStyle(Color(uiColor: .systemBackground))
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .background(Color.primary, in: .capsule)
            .accessibilityLabel("\(count) unread")
    }
}

struct SlackListView: View {
    let yard: Yard
    @AppStorage("slack.show") private var show: SlackListShow = .all
    @AppStorage("slack.sort") private var sort: SlackListSort = .recent
    @State private var query = ""

    var body: some View {
        let slack = yard.slack
        let rows = SlackState.listed(slack.inbox, show: show, sort: sort, query: query)
        List {
            if case .offline(let why) = yard.link {
                OfflineRow(reason: why) { yard.resume() }
                    .listRowSeparator(.hidden)
            }
            if let sync = slack.sync, sync.running, sync.first {
                SlackImportRow(sync: sync)
            }
            ForEach(rows) { c in
                NavigationLink(value: SlackRoute.conversation(team: c.team, channel: c.channel)) {
                    SlackConversationRow(c: c)
                }
                .swipeActions(edge: .leading) {
                    Button {
                        yard.slackFavorite(team: c.team, channel: c.channel, on: !c.favorite)
                    } label: {
                        Label(c.favorite ? "Unfavorite" : "Favorite", systemImage: c.favorite ? "star.slash" : "star")
                    }
                    .tint(.yardWarn)
                }
                .swipeActions(edge: .trailing) {
                    if c.unread > 0 {
                        Button {
                            yard.slackRead(team: c.team, channel: c.channel, ts: c.lastTs)
                        } label: {
                            Label("Mark read", systemImage: "envelope.open")
                        }
                        .tint(.gray)
                    }
                }
                .contextMenu {
                    Button(c.favorite ? "Remove from favorites" : "Add to favorites", systemImage: c.favorite ? "star.slash" : "star") {
                        yard.slackFavorite(team: c.team, channel: c.channel, on: !c.favorite)
                    }
                    if c.unread > 0 {
                        Button("Mark read", systemImage: "envelope.open") { yard.slackRead(team: c.team, channel: c.channel, ts: c.lastTs) }
                    }
                }
            }
        }
        .listStyle(.plain)
        .overlay {
            if slack.inbox.isEmpty, !(slack.sync?.running ?? false) {
                ContentUnavailableView {
                    Label("No Slack yet", systemImage: "number")
                } description: {
                    Text("Connect your Slack under Connectors on the desktop to see your direct messages here.")
                }
            } else if rows.isEmpty, !slack.inbox.isEmpty {
                ContentUnavailableView {
                    Label(emptyTitle, systemImage: query.isEmpty ? (show == .unread ? "checkmark.circle" : "star") : "magnifyingglass")
                } description: {
                    Text(query.isEmpty && show == .favorites ? "Star a conversation from its page or by swiping it." : "")
                } actions: {
                    if query.isEmpty {
                        Button("Show all") { show = .all }
                            .buttonStyle(.glass)
                    }
                }
            }
        }
        .searchable(text: $query, prompt: "Search conversations")
        .navigationTitle("Slack")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Picker("Show", selection: $show) {
                        ForEach(SlackListShow.allCases) { Text($0.label).tag($0) }
                    }
                    Picker("Sort", selection: $sort) {
                        ForEach(SlackListSort.allCases) { Text($0.label).tag($0) }
                    }
                } label: {
                    Label("Filter and sort", systemImage: show == .all && sort == .recent ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
                }
                .accessibilityIdentifier("slack-list-options")
            }
        }
        .refreshable { yard.resume() }
    }

    private var emptyTitle: String {
        if !query.isEmpty { return "No matches" }
        return show == .unread ? "Nothing unread" : "No favorites yet"
    }
}

struct SlackImportRow: View {
    let sync: SlackSync

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(sync.total > 0 ? "Importing \(sync.done) of \(sync.total)" : "Finding your conversations")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            if sync.total > 0 {
                ProgressView(value: Double(sync.done), total: Double(max(sync.total, 1)))
            } else {
                ProgressView().progressViewStyle(.linear)
            }
        }
        .padding(.vertical, 4)
    }
}

struct SlackConversationRow: View {
    let c: SlackConversation

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            SlackConversationFace(c: c, size: 38)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(c.kind == "channel" || c.kind == "group" ? c.bareName : c.name)
                        .font(.body.weight(c.unread > 0 ? .bold : .semibold))
                        .lineLimit(1)
                    if c.favorite {
                        Image(systemName: "star.fill")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Favorite")
                    }
                    Spacer(minLength: 6)
                    if let ts = Double(c.lastTs), ts > 0 {
                        Text(shortAge(Date(timeIntervalSince1970: ts)))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                }
                HStack(alignment: .top, spacing: 6) {
                    Text(preview)
                        .font(.subheadline)
                        .foregroundStyle(c.unread > 0 ? .primary : .secondary)
                        .lineLimit(2)
                    Spacer(minLength: 0)
                    if c.unread > 0 { SlackUnreadBadge(count: c.unread) }
                }
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private var preview: String {
        let text = SlackText.plain(c.preview)
        if text.isEmpty { return c.kindLabel }
        return c.previewFrom.isEmpty || c.kind == "im" && c.previewFrom == c.name ? text : "\(c.previewFrom): \(text)"
    }
}

/// A person's (or an app's) picture; their initials when there is none or it does not load.
struct SlackFace: View {
    let name: String
    let src: String
    var size: CGFloat = 36

    var body: some View {
        Group {
            if let url = SlackLayout.pictureURL(src) {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        initials
                    }
                }
            } else {
                initials
            }
        }
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: size * 0.24, style: .continuous))
        .accessibilityHidden(true)
    }

    private var initials: some View {
        Text(SlackLayout.initials(name))
            .font(.system(size: size * 0.38, weight: .semibold))
            .foregroundStyle(.primary)
            .frame(width: size, height: size)
            .background(Color.secondary.opacity(0.18))
    }
}

struct SlackConversationFace: View {
    let c: SlackConversation
    var size: CGFloat = 36

    var body: some View {
        if c.kind == "im" {
            SlackFace(name: c.name, src: c.face, size: size)
        } else {
            Group {
                if c.kind == "mpim" {
                    Text("\(c.name.split(separator: ",").count + 1)").font(.system(size: size * 0.4, weight: .semibold))
                } else {
                    Image(systemName: c.kind == "group" ? "lock" : "number").font(.system(size: size * 0.4, weight: .semibold))
                }
            }
            .foregroundStyle(.primary)
            .frame(width: size, height: size)
            .background(Color.secondary.opacity(0.18), in: .rect(cornerRadius: size * 0.24, style: .continuous))
            .accessibilityHidden(true)
        }
    }
}
