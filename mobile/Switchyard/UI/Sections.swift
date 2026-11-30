import SwiftUI

/// The app's lists, picked from the switcher at the top. A new one is a case
/// here and a view in `SectionList` (or, full screen, in `MainView`).
enum AppSection: String, CaseIterable, Identifiable {
    case sessions, agents, automations, slack

    var id: String { rawValue }

    var title: String {
        switch self {
        case .sessions: "Sessions"
        case .agents: "Agents"
        case .automations: "Automations"
        case .slack: "Slack"
        }
    }

    var symbol: String {
        switch self {
        case .sessions: "bubble.left.and.bubble.right"
        case .agents: "person.2"
        case .automations: "clock.arrow.2.circlepath"
        case .slack: "number"
        }
    }

    /// Slack is offered once the host has his Slack (or while it imports).
    @MainActor
    static func offered(_ yard: Yard?) -> [AppSection] {
        let slack = yard?.slack.shown ?? false
        return allCases.filter { $0 != .slack || slack }
    }
}

/// A form's subject: an agent's or automation's id (`new` for a new one), and its host.
struct FormRoute: Identifiable, Equatable {
    var host: String
    var id: String
}

/// One host's part of a list.
struct HostGroup<Item>: Identifiable {
    var host: String
    var list: [Item]
    var id: String { host }
}

/// The sidebar column: the list the user picked. Slack has its own stack and
/// takes the whole screen (`MainView`).
struct SectionList: View {
    let yard: Yard
    @Environment(AppModel.self) private var app

    var body: some View {
        switch app.section {
        case .sessions, .slack: SessionsView(yard: yard)
        case .agents: AgentsView(yard: yard)
        case .automations: AutomationsView(yard: yard)
        }
    }
}

extension View {
    /// The list's title, which is also the menu that switches lists.
    func sectionTitle(_ section: AppSection) -> some View {
        modifier(SectionTitle(section: section))
    }
}

private struct SectionTitle: ViewModifier {
    let section: AppSection
    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
        @Bindable var app = app
        let unread = app.yard?.slack.unread ?? 0
        let picker = Picker("Show", selection: $app.section) {
            ForEach(AppSection.offered(app.yard)) { s in
                Label(s == .slack && unread > 0 ? "Slack · \(unread) unread" : s.title, systemImage: s.symbol).tag(s)
            }
        }
        content
            .navigationTitle(section.title)
            .toolbarTitleMenu { picker }
            // A large title shows no menu chevron: this button is the visible way to switch.
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        picker
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: section.symbol)
                            Image(systemName: "chevron.down").font(.caption2.weight(.bold))
                        }
                        // Unread Slack elsewhere: a dot, as the row it replaces had a count.
                        .overlay(alignment: .topTrailing) {
                            if unread > 0, section != .slack {
                                Circle().fill(Color.primary).frame(width: 7, height: 7).offset(x: 4, y: -3)
                            }
                        }
                    }
                    .accessibilityLabel(unread > 0 && section != .slack ? "Switch list, \(unread) unread in Slack" : "Switch list")
                    .accessibilityIdentifier("section-menu")
                }
            }
    }
}
