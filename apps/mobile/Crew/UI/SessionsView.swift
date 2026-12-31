import SwiftUI

struct SessionRow: View {
    let session: SessionMeta
    let hostLabel: String?

    var body: some View {
        HStack(spacing: 14) {
            SessionMark(session: session)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(session.displayTitle)
                        .font(.body.weight(.semibold))
                        .lineLimit(1)
                    if session.pinned {
                        Image(systemName: "pin.fill")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Pinned")
                    }
                    Spacer(minLength: 4)
                    Text(shortAge(session.updated))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
                HStack(spacing: 5) {
                    if let state = session.markState {
                        Text(state.label)
                            .fontWeight(.semibold)
                            .foregroundStyle(state.color)
                        Text("·")
                    }
                    Text(place)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    if !session.pending.isEmpty {
                        Text("· \(session.pending.count) queued").fixedSize()
                    }
                }
                .font(.subheadline)
                .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 6)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityValue(session.engine.name)
    }

    private var place: String { [session.projectName, hostLabel].compactMap { $0 }.joined(separator: " · ") }
}

struct OfflineRow: View {
    let reason: String
    let yard: Yard
    @Environment(AppModel.self) private var app

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "wifi.exclamationmark")
                .font(.title3)
                .foregroundStyle(Color.yardWarn)
            VStack(alignment: .leading, spacing: 2) {
                Text("Offline").font(.subheadline.weight(.semibold))
                Text(reason).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            if app.needsSignIn {
                Button("Sign in") { app.signIn = SignInRoute(host: yard.host) }
                    .buttonStyle(.glassProminent)
            } else {
                Button("Retry") { yard.resume() }
                    .buttonStyle(.glass)
            }
        }
        .padding(12)
        .glassEffect(.regular.tint(Color.yardWarn.opacity(0.12)), in: .rect(cornerRadius: 18))
    }
}

struct HostMenu: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL

    private var webPage: URL {
        var c = URLComponents(url: yard.host, resolvingAgainstBaseURL: false)!
        c.path = "/"
        if let id = app.selected { c.fragment = "/s/\(id)" }
        return c.url ?? yard.host
    }

    var body: some View {
        Menu {
            Section(yard.host.host ?? "") {
                Button("Switch host", systemImage: "server.rack") { app.showConnect = true }
                if !yard.demo {
                    Button("Open on the web", systemImage: "safari") { openURL(webPage) }
                }
            }
        } label: {
            HStack(spacing: 6) {
                Circle()
                    .fill(dot)
                    .frame(width: 8, height: 8)
                Text(yard.demo ? "Demo" : yard.hostLabel("local"))
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
            }
            .padding(.horizontal, 4)
        }
        .accessibilityLabel("Host \(yard.hostLabel("local")), \(linkText)")
    }

    private var dot: Color {
        switch yard.link {
        case .online: .yardOk
        case .connecting: .yardWarn
        case .offline: .yardBad
        }
    }

    private var linkText: String {
        switch yard.link {
        case .online: "connected"
        case .connecting: "connecting"
        case .offline: "offline"
        }
    }
}
