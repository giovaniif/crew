import SwiftUI

func slackConnectorsURL(_ host: URL) -> URL? {
    var address = URLComponents(url: host, resolvingAgainstBaseURL: false)
    address?.fragment = "/connectors"
    return address?.url
}

struct ConnectSlackView: View {
    let host: URL

    var body: some View {
        ContentUnavailableView {
            Label("Connect Slack", systemImage: "number")
        } description: {
            Text("Connect your Slack account on \(host.host ?? "this Crew host") to share its inbox across devices.")
        } actions: {
            if let url = slackConnectorsURL(host) {
                Link("Open Connectors", destination: url).buttonStyle(.borderless)
            }
        }
    }
}

enum SlackRoute: Hashable {
    case thread(team: String, channel: String, ts: String)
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
    var showKind = false

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            SlackConversationFace(c: c, size: 38)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(c.name)
                        .font(.body.weight(c.unread > 0 ? .bold : .regular))
                        .lineLimit(1)
                    if c.favorite {
                        Image(systemName: "pin.fill")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Pinned")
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
                    if showKind { FeedKindLabel("Slack") }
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
