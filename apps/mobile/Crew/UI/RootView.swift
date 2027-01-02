import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app
        Group {
            if let yard = app.yard {
                MainView(yard: yard)
            } else {
                ConnectView()
            }
        }
        .sheet(isPresented: $app.showConnect) {
            ConnectView(sheet: true)
                .presentationDetents([.large])
        }
    }
}

struct MainView: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @State private var columns = NavigationSplitViewVisibility.all
    @Environment(\.horizontalSizeClass) private var size

    var body: some View {
        @Bindable var app = app
        Group {
            if size == .regular { split } else { stack }
        }
        .sheet(item: Binding(get: { app.showConnect ? nil : app.signIn }, set: { app.signIn = $0 })) { SignInView(host: $0.host) }
        .sheet(item: $app.agentForm) { route in
            AgentFormView(yard: yard, id: route.id)
        }
        .sheet(item: $app.automationForm) { route in
            AutomationFormView(yard: yard, host: route.host, id: route.id)
        }
        .sheet(isPresented: $app.showNew) {
            NewSessionView(yard: yard)
        }
        .sheet(isPresented: $app.showConnectors) {
            ConnectorsView(yard: yard)
        }
        .sheet(isPresented: $app.showSettings) {
            SettingsView(yard: yard)
        }
        .sheet(item: Binding(get: { app.workspace.map(WorkspaceRoute.init) }, set: { app.workspace = $0?.id })) { route in
            WorkspaceView(yard: yard, sessionId: route.id, tab: app.workspaceTab,
                          focusTerminal: app.workspaceShot == "keys")
        }
        .overlay(alignment: .top) {
            if app.pendingNotification != nil {
                HStack {
                    ProgressView()
                    Text("Opening conversation…")
                    Button("Cancel") { app.cancelPendingNotification() }
                }
                .padding()
                .glassEffect(.regular, in: .capsule)
            } else {
                ProblemBanner(yard: yard)
            }
        }
    }

    private var stack: some View {
        @Bindable var app = app
        return NavigationStack(path: $app.steps) {
            MatesHomeView(yard: yard)
                .navigationDestination(for: Step.self) { step in
                    switch step {
                    case .detail(let route): detail(route).id(route)
                    case .task(let task): SessionView(yard: yard, id: task.id).id(task.id)
                    case .thread(let route): thread(route)
                    }
                }
        }
    }

    private var split: some View {
        @Bindable var app = app
        return NavigationSplitView(columnVisibility: $columns) {
            MatesHomeView(yard: yard)
        } detail: {
            switch app.selection {
            case .session(let id) where yard.sessions[id] != nil:
                NavigationStack(path: $app.taskPath) {
                    detail(.session(id))
                        .navigationDestination(for: TaskRoute.self) { SessionView(yard: yard, id: $0.id).id($0.id) }
                }
                .id(id)
            case .slack:
                NavigationStack(path: $app.slackPath) {
                    detail(app.selection)
                        .navigationDestination(for: SlackRoute.self) { thread($0) }
                }
                .id(app.selection)
                .tint(.primary)
            default:
                detail(app.selection).id(app.selection)
            }
        }
        .navigationSplitViewStyle(.balanced)
    }

    @ViewBuilder private func detail(_ route: FeedRoute?) -> some View {
        switch route {
        case .session(let id) where yard.sessions[id] != nil:
            SessionView(yard: yard, id: id)
        case .agent(let id):
            if let agent = yard.agents.first(where: { $0.id == id }) {
                AgentStartView(yard: yard, agent: agent)
            }
        case .slack(let team, let channel):
            SlackConversationView(yard: yard, team: team, channel: channel)
                .tint(.primary)
        default:
            ContentUnavailableView("Open a conversation", systemImage: "bubble.left.and.text.bubble.right",
                                   description: Text("Choose a session or a mate."))
        }
    }

    @ViewBuilder private func thread(_ route: SlackRoute) -> some View {
        switch route {
        case .thread(let team, let channel, let ts):
            SlackThreadView(yard: yard, team: team, channel: channel, ts: ts)
                .tint(.primary)
        }
    }
}

struct WorkspaceRoute: Identifiable {
    let id: String
}

struct ProblemBanner: View {
    let yard: Yard

    var body: some View {
        if let problem = yard.problem {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Color.yardBad)
                Text(problem).font(.subheadline).frame(maxWidth: .infinity, alignment: .leading)
                Button {
                    yard.problem = nil
                } label: {
                    Image(systemName: "xmark").font(.footnote.weight(.semibold))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Dismiss")
            }
            .padding(14)
            .glassEffect(.regular, in: .rect(cornerRadius: 20))
            .padding(.horizontal)
            .transition(.move(edge: .top).combined(with: .opacity))
            .task(id: problem) {
                try? await Task.sleep(for: .seconds(6))
                withAnimation { yard.problem = nil }
            }
        }
    }
}
