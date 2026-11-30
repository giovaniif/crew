import SwiftUI

enum WorkspaceTab: String, CaseIterable, Identifiable {
    case changes, pr, terminal, processes
    var id: String { rawValue }

    var label: String {
        switch self {
        case .changes: "Changes"
        case .pr: "PR"
        case .terminal: "Terminal"
        case .processes: "Processes"
        }
    }
}

/// A session's workspace: its changes, pull request, terminals and processes,
/// read from yardd like the web's workspace pane.
struct WorkspaceView: View {
    let yard: Yard
    let sessionId: String
    /// Demo screenshots: open the first changed file, focus the terminal.
    var openFirstFile = false
    var focusTerminal = false
    @State private var tab: WorkspaceTab
    @State private var terminal: TerminalPaneModel
    @State private var path: [String] = []
    @Environment(\.dismiss) private var dismiss

    init(yard: Yard, sessionId: String, tab: WorkspaceTab = .changes, openFirstFile: Bool = false, focusTerminal: Bool = false) {
        self.yard = yard
        self.sessionId = sessionId
        self.openFirstFile = openFirstFile
        self.focusTerminal = focusTerminal
        _tab = State(initialValue: tab)
        _terminal = State(initialValue: TerminalPaneModel(yard: yard, sessionId: sessionId))
    }

    private var session: SessionMeta? { yard.sessions[sessionId] }

    var body: some View {
        NavigationStack(path: $path) {
            content
                .safeAreaInset(edge: .top, spacing: 0) {
                    Picker("Workspace", selection: $tab) {
                        ForEach(WorkspaceTab.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 8)
                    .background(.bar)
                }
                .navigationTitle(session?.displayTitle ?? "Workspace")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done", systemImage: "checkmark") { dismiss() }
                    }
                }
                .navigationDestination(for: String.self) { filePath in
                    if let changes = yard.work.changes[sessionId], let file = changes.files.first(where: { $0.path == filePath }) {
                        DiffScreen(file: file, diff: changes.diff(for: file), truncated: changes.truncated)
                    }
                }
        }
        .onChange(of: tab, initial: true) { _, t in if t == .terminal { terminal.start() } }
        .onChange(of: yard.link) { _, link in if link == .online { terminal.reconnected() } }
        .onChange(of: yard.work.changes[sessionId]?.files.first?.path) { _, first in
            if openFirstFile, path.isEmpty, let first { path = [first] }
        }
        .onDisappear { terminal.stop() }
    }

    @ViewBuilder private var content: some View {
        switch tab {
        case .changes: ChangesPane(yard: yard, sessionId: sessionId)
        case .pr: PullRequestPane(yard: yard, sessionId: sessionId)
        case .terminal: TerminalPane(model: terminal, focus: focusTerminal)
        case .processes: ProcessesPane(yard: yard, sessionId: sessionId)
        }
    }
}

// MARK: Changes

struct ChangesPane: View {
    let yard: Yard
    let sessionId: String

    var body: some View {
        Group {
            if let changes = yard.work.changes[sessionId] {
                if let error = changes.error {
                    ContentUnavailableView("No changes to show", systemImage: "doc.text.magnifyingglass", description: Text(error))
                } else if changes.files.isEmpty {
                    ContentUnavailableView("No changes", systemImage: "checkmark.circle",
                                           description: Text("The working tree matches \(changes.branch.isEmpty ? "HEAD" : changes.branch)."))
                } else {
                    list(changes)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task(id: yard.link == .online) { if yard.link == .online { yard.loadChanges(sessionId) } }
        // The working tree has probably changed whenever a turn ends.
        .onChange(of: yard.sessions[sessionId]?.status) { old, new in
            if old != .idle, new == .idle { yard.loadChanges(sessionId) }
        }
    }

    private func list(_ changes: Changes) -> some View {
        List {
            Section {
                ForEach(changes.files) { file in
                    NavigationLink(value: file.path) { WorkFileRow(file: file) }
                }
            } header: {
                HStack(spacing: 6) {
                    if !changes.branch.isEmpty {
                        Image(systemName: "arrow.triangle.branch")
                        Text(changes.branch).lineLimit(1).truncationMode(.middle)
                        Text("·")
                    }
                    Text("\(changes.files.count) \(changes.files.count == 1 ? "file" : "files")")
                    Spacer(minLength: 0)
                    LineCounts(added: changes.added, removed: changes.removed)
                }
                .textCase(nil)
            } footer: {
                if changes.truncated { Text("The diff is too large to show in full.") }
            }
        }
        .refreshable {
            yard.loadChanges(sessionId)
            try? await Task.sleep(for: .milliseconds(500))
        }
    }
}

struct WorkFileRow: View {
    let file: WorkFile

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: file.untracked ? "doc.badge.plus" : "doc.text")
                .foregroundStyle(.secondary)
                .frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text(file.name).font(.subheadline.weight(.medium)).lineLimit(1)
                if !file.folder.isEmpty || file.from != nil {
                    Text(file.from.map { "from \($0)" } ?? file.folder)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .truncationMode(.head)
                }
            }
            Spacer(minLength: 8)
            if file.untracked {
                Text("New").font(.caption.weight(.medium)).foregroundStyle(.secondary)
            } else if file.added == nil {
                Text("Binary").font(.caption).foregroundStyle(.secondary)
            } else {
                LineCounts(added: file.added ?? 0, removed: file.removed ?? 0)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// "+12 −3", the counts in muted green and red.
struct LineCounts: View {
    let added: Int
    let removed: Int

    var body: some View {
        HStack(spacing: 6) {
            Text("+\(added)").foregroundStyle(Color.yardOk)
            Text("−\(removed)").foregroundStyle(Color.yardBad)
        }
        .font(.caption.monospacedDigit().weight(.medium))
        .accessibilityLabel("\(added) added, \(removed) removed")
    }
}

/// One file's diff: monospaced, added and removed lines on soft tints,
/// scrolling sideways for long lines.
struct DiffScreen: View {
    let file: WorkFile
    let lines: [DiffLine]
    let truncated: Bool
    private let width: CGFloat

    private static let font = UIFont.monospacedSystemFont(ofSize: 12, weight: .regular)

    init(file: WorkFile, diff: String?, truncated: Bool) {
        self.file = file
        self.truncated = truncated
        lines = diff.map { DiffParser.lines($0.replacingOccurrences(of: "\t", with: "    ")) } ?? []
        let longest = lines.map(\.text.count).max() ?? 0
        let char = ("M" as NSString).size(withAttributes: [.font: Self.font]).width
        width = CGFloat(longest) * char + 32
    }

    var body: some View {
        GeometryReader { geo in
            if lines.isEmpty {
                ContentUnavailableView("No text diff", systemImage: "doc",
                                       description: Text(truncated ? "This file is past the part of the diff the host sent." : "A binary file, or nothing to compare."))
                    .frame(width: geo.size.width, height: geo.size.height)
            } else {
                ScrollView([.vertical, .horizontal]) {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ForEach(lines) { line in
                            row(line, width: max(width, geo.size.width))
                        }
                    }
                    .padding(.vertical, 8)
                }
            }
        }
        .navigationTitle(file.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                if file.untracked {
                    Text("New").font(.caption).foregroundStyle(.secondary)
                } else if let added = file.added {
                    LineCounts(added: added, removed: file.removed ?? 0)
                }
            }
        }
    }

    private func row(_ line: DiffLine, width: CGFloat) -> some View {
        Text(line.text.isEmpty ? " " : line.text)
            .font(.system(size: 12, design: .monospaced))
            .foregroundStyle(line.kind == .hunk || line.kind == .note ? AnyShapeStyle(.secondary) : AnyShapeStyle(.primary))
            .lineLimit(1)
            .padding(.horizontal, 16)
            .padding(.vertical, line.kind == .hunk ? 4 : 1)
            .frame(width: width, alignment: .leading)
            .background(tint(line.kind))
    }

    private func tint(_ kind: DiffLine.Kind) -> Color {
        switch kind {
        case .add: Color.yardOk.opacity(0.13)
        case .del: Color.yardBad.opacity(0.11)
        case .hunk: Color.primary.opacity(0.05)
        case .context, .note: .clear
        }
    }
}

// MARK: Pull request

struct PullRequestPane: View {
    let yard: Yard
    let sessionId: String
    @Environment(\.openURL) private var openURL

    var body: some View {
        Group {
            switch yard.work.pr[sessionId] {
            case nil:
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            case .notRepo:
                ContentUnavailableView("Not a repository", systemImage: "folder", description: Text("This session's folder is not a git repository."))
            case .noPr(let branch):
                ContentUnavailableView("No pull request", systemImage: "arrow.triangle.pull",
                                       description: Text(branch.isEmpty ? "This branch has no pull request." : "\(branch) has no pull request yet."))
            case .failed(let message):
                ContentUnavailableView("Couldn't read the pull request", systemImage: "exclamationmark.triangle", description: Text(message))
            case .pr(let pr):
                details(pr)
            }
        }
        .task(id: yard.link == .online) { if yard.link == .online { yard.loadPr(sessionId) } }
    }

    private func details(_ pr: PullRequest) -> some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        PrStateBadge(pr: pr)
                        Text("#\(pr.number)").font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
                    }
                    Text(pr.title).font(.headline)
                    HStack(spacing: 6) {
                        Image(systemName: "arrow.triangle.branch")
                        Text(pr.head).lineLimit(1).truncationMode(.middle)
                        Image(systemName: "arrow.right")
                        Text(pr.base).lineLimit(1)
                    }
                    .font(.caption.monospaced())
                    .foregroundStyle(.secondary)
                }
                .padding(.vertical, 4)
                if let review = pr.review {
                    // A Label inside LabeledContent sized the row to the whole list.
                    HStack {
                        Text("Review")
                        Spacer()
                        Image(systemName: pr.reviewDecision == "APPROVED" ? "checkmark.seal" : pr.reviewDecision == "CHANGES_REQUESTED" ? "exclamationmark.bubble" : "person.badge.clock")
                            .foregroundStyle(.secondary)
                        Text(review).foregroundStyle(.secondary)
                    }
                }
                if pr.state == .open, let merge = mergeText(pr) {
                    LabeledContent("Merge", value: merge)
                }
                if let url = pr.url {
                    Button {
                        openURL(url)
                    } label: {
                        Label("Open on GitHub", systemImage: "safari")
                    }
                }
            }
            Section {
                if pr.checks.isEmpty {
                    Text("No checks").foregroundStyle(.secondary)
                }
                ForEach(pr.checks) { check in
                    Button {
                        if let url = check.url { openURL(url) }
                    } label: {
                        CheckRow(check: check)
                    }
                    .buttonStyle(.plain)
                    .disabled(check.url == nil)
                }
            } header: {
                Text("Checks")
            } footer: {
                if !pr.checks.isEmpty { Text(pr.checksSummary + (pr.checksTruncated ? " · more on GitHub" : "")) }
            }
            if !pr.threads.isEmpty || pr.threadsError != nil {
                Section {
                    if let error = pr.threadsError { Text(error).foregroundStyle(.secondary) }
                    ForEach(pr.openThreads) { thread in ThreadRowView(thread: thread) }
                } header: {
                    Text("Review threads")
                } footer: {
                    let resolved = pr.threads.count - pr.openThreads.count
                    Text("\(pr.openThreads.count) open\(resolved > 0 ? " · \(resolved) resolved" : "")")
                }
            }
        }
        .refreshable {
            yard.loadPr(sessionId)
            try? await Task.sleep(for: .milliseconds(800))
        }
    }

    private func mergeText(_ pr: PullRequest) -> String? {
        switch pr.mergeable {
        case "CONFLICTING": return "Has conflicts"
        case "MERGEABLE":
            switch pr.mergeState {
            case "CLEAN": return "Ready to merge"
            case "BLOCKED": return "Blocked"
            case "BEHIND": return "Behind \(pr.base)"
            case "UNSTABLE": return "Checks failing"
            default: return "Mergeable"
            }
        default: return nil
        }
    }
}

struct PrStateBadge: View {
    let pr: PullRequest

    var body: some View {
        let (symbol, color): (String, Color) = switch pr.state {
        case .open: pr.isDraft ? ("pencil.circle", .secondary) : ("arrow.triangle.pull", .yardOk)
        case .merged: ("arrow.triangle.merge", .yardMerged)
        case .closed: ("xmark.circle", .yardBad)
        }
        HStack(spacing: 4) {
            Image(systemName: symbol).foregroundStyle(color)
            Text(pr.stateLabel)
        }
        .font(.caption.weight(.semibold))
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(.fill.tertiary, in: .capsule)
    }
}

struct CheckRow: View {
    let check: PrCheck

    var body: some View {
        HStack(spacing: 10) {
            icon.frame(width: 20)
            VStack(alignment: .leading, spacing: 1) {
                Text(check.name).font(.subheadline).lineLimit(1)
                if let workflow = check.workflow, !workflow.isEmpty {
                    Text(workflow).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            if check.url != nil {
                Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(.tertiary)
            }
        }
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityValue(check.result.rawValue)
    }

    @ViewBuilder private var icon: some View {
        switch check.result {
        case .passed: Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.yardOk)
        case .failed: Image(systemName: "xmark.circle.fill").foregroundStyle(Color.yardBad)
        case .running: Image(systemName: "circle.dotted").foregroundStyle(Color.yardWarn)
        case .skipped, .neutral: Image(systemName: "minus.circle").foregroundStyle(.secondary)
        }
    }
}

struct ThreadRowView: View {
    let thread: PrThread

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 4) {
                Image(systemName: "text.bubble")
                Text(thread.line.map { "\(thread.path):\($0)" } ?? thread.path).lineLimit(1).truncationMode(.head)
                if thread.outdated { Text("· outdated") }
            }
            .font(.caption.monospaced())
            .foregroundStyle(.secondary)
            ForEach(Array(thread.comments.prefix(3).enumerated()), id: \.offset) { _, c in
                VStack(alignment: .leading, spacing: 2) {
                    Text(c.author).font(.caption.weight(.semibold))
                    // From GitHub, untrusted: plain text.
                    Text(verbatim: c.body).font(.subheadline).lineLimit(6)
                }
            }
            if thread.comments.count > 3 {
                Text("\(thread.comments.count - 3) more").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }
}

// MARK: Processes

struct ProcessesPane: View {
    let yard: Yard
    let sessionId: String
    /// The tab's last stop of each pid; yardd keeps no record of them.
    @State private var kills: [Int: KillState] = [:]
    @State private var expanded: Set<Int> = []

    struct KillState: Equatable {
        var start: Int?
        var signal: String
        var tree: Bool
        var result: KillResult?
        /// SIGTERM did not end it: Force kill is next.
        var stillRunning: Bool { result == .running }
    }

    var body: some View {
        Group {
            if yard.link != .online {
                ContentUnavailableView("Host offline", systemImage: "wifi.slash", description: Text("Processes are available when the host reconnects."))
            } else if let rows = yard.work.procs[sessionId] {
                if rows.isEmpty {
                    ContentUnavailableView("Nothing running", systemImage: "cpu", description: Text("Nothing is running for this session."))
                } else {
                    list(rows)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        // The host samples every 3 s.
        .task(id: yard.link == .online) {
            while !Task.isCancelled, yard.link == .online {
                yard.loadProcs(sessionId)
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    private func list(_ rows: [ProcRow]) -> some View {
        List {
            Section {
                ForEach(Procs.tree(rows)) { item in
                    let row = item.row
                    let kill = kills[row.pid].flatMap { k in k.start == nil || row.start == nil || k.start == row.start ? k : nil }
                    ProcRowView(row: row, depth: item.depth, expanded: expanded.contains(row.pid), kill: kill)
                        .contentShape(.rect)
                        .onTapGesture {
                            if expanded.contains(row.pid) { expanded.remove(row.pid) } else { expanded.insert(row.pid) }
                        }
                        .contextMenu { actions(row, rows: rows, kill: kill) }
                        .swipeActions(edge: .trailing) {
                            if !row.engine {
                                if kill?.stillRunning == true {
                                    Button("Force kill", role: .destructive) { stop(row, "kill", kill?.tree ?? false) }
                                } else {
                                    Button("Stop", role: .destructive) { stop(row, "term", false) }
                                }
                            }
                        }
                }
            } header: {
                Text(Procs.summary(rows)).textCase(nil)
            } footer: {
                Text("Swipe or touch and hold a process to stop it.")
            }
        }
    }

    @ViewBuilder private func actions(_ row: ProcRow, rows: [ProcRow], kill: KillState?) -> some View {
        if row.engine {
            Text("The session's agent. Use Stop or Archive to end it.")
        } else {
            Button("Stop", systemImage: "stop.circle", role: .destructive) { stop(row, "term", false) }
            if rows.contains(where: { $0.ppid == row.pid && $0.pid != row.pid }) {
                Button("Stop with children", systemImage: "stop.circle.fill", role: .destructive) { stop(row, "term", true) }
            }
            if kill?.stillRunning == true {
                Button("Force kill", systemImage: "bolt.slash", role: .destructive) { stop(row, "kill", kill?.tree ?? false) }
            }
        }
        Button("Copy command", systemImage: "doc.on.doc") { UIPasteboard.general.string = row.cmd }
    }

    private func stop(_ row: ProcRow, _ signal: String, _ tree: Bool) {
        kills[row.pid] = KillState(start: row.start, signal: signal, tree: tree, result: nil)
        Task {
            let result = await yard.kill(sessionId, row: row, signal: signal, tree: tree)
            kills[row.pid] = KillState(start: row.start, signal: signal, tree: tree, result: result)
            yard.loadProcs(sessionId)
        }
    }
}

struct ProcRowView: View {
    let row: ProcRow
    let depth: Int
    let expanded: Bool
    let kill: ProcessesPane.KillState?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                if depth == 0 {
                    Text(row.engine ? "engine" : row.origin)
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(.fill.tertiary, in: .capsule)
                }
                Text(expanded ? row.cmd : Procs.shortCommand(row.cmd, max: 60))
                    .font(.footnote.monospaced())
                    .lineLimit(expanded ? nil : 1)
                    .truncationMode(.tail)
            }
            Text("\(String(row.pid)) · \(Int(row.cpu.rounded()))% CPU · \(Procs.mem(row.memBytes)) · \(duration(row.ageSecs * 1000))")
                .font(.caption.monospacedDigit())
                .foregroundStyle(.secondary)
            if let note {
                Text(note.text).font(.caption).foregroundStyle(note.bad ? Color.yardBad : .secondary)
            }
        }
        .padding(.leading, CGFloat(min(depth, 6)) * 14)
        .accessibilityElement(children: .combine)
    }

    private var note: (text: String, bad: Bool)? {
        guard let kill else { return nil }
        guard let result = kill.result else { return (kill.signal == "kill" ? "Force killing…" : "Stopping…", false) }
        switch result {
        case .killed: return (kill.tree ? "Stopped with its children." : "Stopped.", false)
        case .running: return ("Still running after \(kill.signal == "kill" ? "SIGKILL" : "SIGTERM"). Swipe to force kill.", false)
        case .refused(let reason): return ("Not stopped: \(reason).", true)
        case .failed(let reason): return (reason, true)
        }
    }
}
