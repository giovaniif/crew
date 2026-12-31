import QuickLook
import SwiftUI

struct SessionView: View {
    let yard: Yard
    let id: String
    @Environment(AppModel.self) private var app
    @Environment(VoiceController.self) private var voice
    @Environment(\.openURL) private var openURL
    @State private var uploads: [UploadDraft] = []
    @State private var renaming = false
    @State private var mateTab: MateTab = .chat
    @State private var profileShown = false
    @State private var newTitle = ""
    @State private var attachmentPreview: URL?
    @State private var attachmentDirectory: URL?
    @State private var selectedArtifact: ArtifactReference?
    @State private var openedMarkdown: MarkdownSource?
    @State private var askingForMarkdown = false
    @State private var markdownPath = ""
    @State private var pendingArtifactID: String?
    @State private var openingAttachment = false
    @State private var attachmentError: String?
    @State private var taskReply: TaskReply?

    private func openAttachment(_ attachment: Attachment) {
        guard !openingAttachment else { return }
        openingAttachment = true
        let openedAt = app.notificationOpen
        Task {
            defer { openingAttachment = false }
            let result = await yard.attachmentData(sessionId: id, attachment: attachment)
            guard openedAt == app.notificationOpen else { return }
            switch result {
            case .success(let data):
                let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
                do {
                    let name = (attachment.name as NSString).lastPathComponent
                    let filename = ["", ".", ".."].contains(name) ? "Attachment" : name
                    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                    let url = directory.appendingPathComponent(filename)
                    try data.write(to: url, options: .atomic)
                    removeAttachmentPreview()
                    attachmentDirectory = directory
                    attachmentPreview = url
                } catch {
                    try? FileManager.default.removeItem(at: directory)
                    attachmentError = error.localizedDescription
                }
            case .failure(let error):
                attachmentError = error.message
            }
        }
    }

    private func removeAttachmentPreview() {
        if let attachmentDirectory { try? FileManager.default.removeItem(at: attachmentDirectory) }
        attachmentDirectory = nil
    }

    private var session: SessionMeta? { yard.sessions[id] }

    private var draft: Binding<String> {
        Binding(get: { yard.drafts[id] ?? "" }, set: { yard.drafts[id] = $0 })
    }

    var body: some View {
        let conversation = yard.conversation(id)
        let session = session
        let mate = session.flatMap { yard.agentOf($0) }
        let running = session?.status == .running || session?.status == .queued
        let online = session.map { yard.isOnline($0.host) } ?? (yard.link == .online)
        let tasks = mate.flatMap { $0.chat == id ? yard.openTasks($0) : nil } ?? []

        ThreadFeed(yard: yard, id: id, conversation: conversation, session: session, mate: mate, tasks: tasks, online: online, mateTab: $mateTab,
                   actions: ThreadActions(openAttachment: openAttachment, openArtifact: openArtifact, openTask: openTask, replyToTask: startReply))
        .equatable()
        .fullScreenCover(item: $selectedArtifact) { reference in
            if reference.kind == "board" {
                BoardScreen(reference: reference, yard: yard)
            } else {
                ArtifactScreen(reference: reference, yard: yard, openArtifact: { pendingArtifactID = $0 })
            }
        }
        .background {
            ThreadWatcher(conversation: conversation, sessionId: id, awaiting: pendingArtifactID, found: { artifact in
                pendingArtifactID = nil
                selectedArtifact = artifact
            }, cueChanged: { key, cue in voice.observe(cueKey: key, cue: cue, for: id) })
        }
        .task(id: yard.loaded(id)) {
            guard yard.loaded(id), yard.demo,
                  let screen = app.screen, screen.hasPrefix("artifact:") else { return }
            let parts = screen.split(separator: ":", maxSplits: 2)
            guard parts.count == 3, parts[1] == id else { return }
            for item in yard.items(id) {
                if case .artifact(_, let reference, _) = item, reference.id == String(parts[2]) {
                    openArtifact(reference)
                    break
                }
            }
        }
        .quickLookPreview($attachmentPreview)
        .onChange(of: attachmentPreview) { _, url in
            if url == nil { removeAttachmentPreview() }
        }
        .alert("Couldn’t open attachment", isPresented: Binding(
            get: { attachmentError != nil },
            set: { if !$0 { attachmentError = nil } }
        )) {
            Button("OK") { attachmentError = nil }
        } message: {
            Text(attachmentError ?? "")
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if let mate {
                if let session, session.isTask { taskBar(mate, session) } else { threadPicker(mate) }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 8) {
                if session?.status == .running {
                    RunningPlan(conversation: conversation) { selectedArtifact = $0 }
                }
                if !online, let session { AwayLine(yard: yard, host: session.host) }
                if let pending = session?.pending, !pending.isEmpty {
                    QueuedMessages(pending: pending) { m, drop in yard.unqueue(id, messageId: m.id, drop: drop) }
                        .padding(.horizontal, 12)
                }
                if mate == nil || mateTab == .chat {
                    if !tasks.isEmpty {
                        TaskListView(tasks: tasks, online: online, open: openTask, stop: { yard.interrupt($0) })
                    }
                    if let taskReply {
                        ReplyingToBar(reply: taskReply) { self.taskReply = nil }
                    }
                    Composer(
                        text: draft, uploads: $uploads,
                        placeholder: taskReply == nil ? placeholder(mateName: mate?.name) : "Reply to this task",
                        running: running && taskReply == nil,
                        allowVoiceMode: taskReply == nil,
                        skillScope: PromptSkillScope(yard: yard, host: session?.host ?? "local", cwd: session?.cwd ?? ""),
                        focusKey: taskReply?.task.id,
                        onSend: send,
                        onStop: { yard.interrupt(id) },
                        upload: { name, mime, data in await yard.upload(name: name, mime: mime, data: data, sessionId: id, host: session?.host ?? "local") }
                    )
                    .frame(maxWidth: 760)
                }
            }
        }
        .navigationTitle(session?.displayTitle ?? "Session")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let session, let agent = yard.agentOf(session) {
                ToolbarItem(placement: .principal) {
                    Button {
                        profileShown = true
                    } label: {
                        HStack(spacing: 6) {
                            MateFace(color: agent.color, face: agent.face, mood: MateEntry.mood(agent, chat: session, tasks: tasks, offline: false), size: 30)
                            Text(agent.name).font(.headline).lineLimit(1)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("agent-conversation-title")
                    .accessibilityLabel("\(agent.name) profile")
                }
            }
            ToolbarItem(placement: .topBarTrailing) { menu }
        }
        .onAppear {
            yard.view(id)
            voice.attach(VoiceTarget(id: id, text: { yard.drafts[id] ?? "" }, setText: { yard.drafts[id] = $0 }, submit: send), cueKey: VoiceRules.cue(yard.items(id))?.key)
        }
        .onDisappear {
            yard.unview(id)
            voice.detach(id)
            if app.selected != id { yard.leave(id) }
        }
        .onChange(of: app.notificationOpen) {
            guard app.selected == id else { return }
            mateTab = .chat
            profileShown = false
            selectedArtifact = nil
            openedMarkdown = nil
            pendingArtifactID = nil
            askingForMarkdown = false
            renaming = false
            attachmentError = nil
            attachmentPreview = nil
            taskReply = nil
        }
        .onChange(of: yard.returned[id]) { _, back in
            guard let back else { return }
            yard.returned[id] = nil
            draft.wrappedValue = VoiceRules.joinDictation(draft.wrappedValue, back)
        }
        .alert("Rename session", isPresented: $renaming) {
            TextField("Title", text: $newTitle)
            Button("Rename") {
                let title = newTitle
                Task { if let problem = await yard.rename(id, title: title) { yard.problem = problem } }
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert("Open Markdown file", isPresented: $askingForMarkdown) {
            TextField("Path in this session", text: $markdownPath)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button("Open") {
                let path = markdownPath.trimmingCharacters(in: .whitespacesAndNewlines)
                if !path.isEmpty { openedMarkdown = .file(path) }
            }
            Button("Cancel", role: .cancel) {}
        }
        .fullScreenCover(item: $openedMarkdown) { source in
            MarkdownDocumentView(yard: yard, sessionId: id, source: source)
        }
        .sheet(isPresented: $profileShown) {
            if let mate { MateProfileView(yard: yard, mate: mate, tab: $mateTab) }
        }
    }

    private func openArtifact(_ reference: ArtifactReference) {
        if reference.kind == "markdown" {
            openedMarkdown = .artifact(reference)
        } else {
            selectedArtifact = reference
        }
    }

    private func threadPicker(_ mate: AgentInfo) -> some View {
        let threads = yard.mateSlackThreads(mate)
        let count = threads.needsYou.count + threads.active.count + threads.done.count
        return Picker("View", selection: $mateTab) {
            ForEach(MateTab.allCases) { tab in
                Text(tab == .slack && count > 0 ? "Slack \(count)" : tab.title).tag(tab)
            }
        }
        .pickerStyle(.segmented)
        .accessibilityIdentifier("mate-view-switch")
        .frame(maxWidth: 728)
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .background(.background)
    }

    private func placeholder(mateName: String?) -> String {
        guard let session else { return "Reply" }
        if session.status == .running { return session.engine.canSteer ? "Steer the agent" : "Queue a message" }
        return "Reply to \(mateName ?? session.engine.name)"
    }

    private func send() {
        let text = draft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let attachments = uploads.compactMap(\.attachment)
        guard !text.isEmpty || !attachments.isEmpty else { return }
        if let taskReply {
            sendReply(taskReply, text, attachments)
            return
        }
        yard.sendMessage(id, text: text, attachments: attachments)
        draft.wrappedValue = ""
        uploads = []
        voice.sent()
    }

    private func startReply(_ task: TaskMark) {
        guard taskReply?.sending != true else { return }
        if voice.voiceOn { voice.turnOff() }
        taskReply = TaskReply(task)
    }

    private func sendReply(_ reply: TaskReply, _ text: String, _ attachments: [Attachment]) {
        guard !reply.sending else { return }
        let sending = reply.trying(text, attachments)
        taskReply = sending
        voice.sent()
        Task {
            let problem = await yard.replyToTask(sending, text: text, attachments: attachments)
            guard taskReply == sending else { return }
            if let problem {
                taskReply = sending.failed(problem)
                return
            }
            taskReply = nil
            if draft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines) == text { draft.wrappedValue = "" }
            let sent = Set(attachments.map(\.id))
            uploads.removeAll { upload in upload.attachment.map { sent.contains($0.id) } ?? false }
        }
    }

    private func openTask(_ task: String) {
        if yard.sessions[task] != nil {
            app.selected = task
            return
        }
        Task {
            await yard.loadArchived()
            guard app.selected == id else { return }
            if yard.sessions[task] != nil { app.selected = task } else { yard.problem = "Couldn’t open that task." }
        }
    }

    private func taskBar(_ mate: AgentInfo, _ session: SessionMeta) -> some View {
        let chat = mate.chat.flatMap { yard.sessions[$0]?.id }
        return TaskPageBar(title: session.taskTitle, mate: mate, back: chat.map { chat in { app.selected = chat } })
    }

    private var webPage: URL? {
        var url = URLComponents(url: yard.host, resolvingAgainstBaseURL: false)
        url?.path = "/"
        url?.fragment = "/s/\(id)"
        return url?.url
    }

    private var menu: some View {
        Menu {
            if let session {
                Button("Terminal", systemImage: "terminal") {
                    app.workspaceTab = .terminal
                    app.workspace = id
                }
                Button("Processes", systemImage: "cpu") {
                    app.workspaceTab = .processes
                    app.workspace = id
                }
                Button("Open Markdown file", systemImage: "doc.text") {
                    markdownPath = ""
                    askingForMarkdown = true
                }
                Divider()
                let models = yard.modelsOn(session.host)[session.engine] ?? []
                if !models.isEmpty {
                    Picker(selection: Binding(get: { session.model }, set: { m in
                        let effort = models.first { $0.id == m }?.effortOrDefault ?? session.effort
                        yard.setModel(id, model: m, effort: effort)
                    })) {
                        ForEach(models) { Text($0.name).tag($0.id) }
                    } label: {
                        Label("Model", systemImage: "cpu")
                    }
                    .pickerStyle(.menu)
                    let efforts = models.first { $0.id == session.model }?.efforts ?? []
                    if !efforts.isEmpty {
                        Picker(selection: Binding(get: { session.effort }, set: { yard.setModel(id, model: session.model, effort: $0) })) {
                            ForEach(efforts, id: \.self) { Text($0.capitalized).tag($0) }
                        } label: {
                            Label("Effort", systemImage: "gauge.with.dots.needle.50percent")
                        }
                        .pickerStyle(.menu)
                    }
                }
                Picker(selection: Binding(get: { session.permission }, set: { yard.setPermission(id, $0) })) {
                    ForEach(Permission.allCases) { Label($0.label, systemImage: $0.symbol).tag($0) }
                } label: {
                    Label("Permission", systemImage: "lock.shield")
                }
                .pickerStyle(.menu)
                Divider()
                Button(session.pinned ? "Unpin" : "Pin", systemImage: session.pinned ? "pin.slash" : "pin") { yard.setPinned(id, !session.pinned) }
                Button("Rename", systemImage: "pencil") {
                    newTitle = session.title
                    renaming = true
                }
                if !yard.demo, let page = webPage {
                    Button("Open on the web", systemImage: "safari") { openURL(page) }
                }
                Divider()
                if session.status == .running {
                    Button("Stop", systemImage: "stop.circle", role: .destructive) { yard.interrupt(id) }
                }
                Button(session.archived ? "Unarchive" : "Archive", systemImage: "archivebox") {
                    yard.setArchived(id, !session.archived)
                    if !session.archived { app.selected = nil }
                }
            }
        } label: {
            Image(systemName: "ellipsis")
        }
        .accessibilityLabel("Session options")
    }
}

struct ThreadWatcher: View {
    let conversation: Conversation
    let sessionId: String
    let awaiting: String?
    let found: (ArtifactReference) -> Void
    let cueChanged: (String?, VoiceRules.Cue?) -> Void

    var body: some View {
        let items = conversation.state.items
        let cue = VoiceRules.cue(items)
        Color.clear
            .onChange(of: cue?.key) { _, key in cueChanged(key, cue?.cue) }
            .onChange(of: artifact(items)) { _, artifact in if let artifact { found(artifact) } }
    }

    private func artifact(_ items: [Item]) -> ArtifactReference? {
        guard let awaiting else { return nil }
        for item in items {
            if case .artifact(_, let reference, _) = item, reference.id == awaiting, reference.sessionId == sessionId { return reference }
        }
        return nil
    }
}

struct RunningPlan: View {
    let conversation: Conversation
    let open: (ArtifactReference) -> Void

    var body: some View {
        if let plan = conversation.state.items.latestTodo {
            TodoProgressLine(reference: plan) { open(plan) }
                .padding(.horizontal, 12)
                .frame(maxWidth: 760)
        }
    }
}

struct AwayLine: View {
    let yard: Yard
    let host: String

    var body: some View {
        Label(text, systemImage: "wifi.slash")
            .font(.footnote.weight(.medium))
            .foregroundStyle(.secondary)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .glassEffect(.regular, in: .capsule)
    }

    private var text: String {
        if yard.link == .connecting { return "Connecting…" }
        return yard.link == .online ? "\(yard.hostLabel(host)) is offline" : "Offline"
    }
}

struct SessionHeader: View {
    let session: SessionMeta
    let yard: Yard

    var body: some View {
        let model = yard.modelsOn(session.host)[session.engine]?.first { $0.id == session.model }?.name ?? session.model
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                EngineMark(engine: session.engine, size: 18)
                Text("\(session.engine.name) · \(model)\(session.effort.isEmpty ? "" : " · \(session.effort)")")
                    .font(.footnote.weight(.medium))
                Spacer(minLength: 0)
                Label(session.permission.label, systemImage: session.permission.symbol)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            HStack(spacing: 6) {
                Image(systemName: session.isRemote ? "cloud" : "folder")
                Text(session.projectName)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            .font(.caption.monospaced())
            .foregroundStyle(.secondary)
        }
        .padding(12)
        .background(.fill.quinary, in: .rect(cornerRadius: 16, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

struct QueuedMessages: View {
    let pending: [PendingMessage]
    let take: (PendingMessage, Bool) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(pending) { m in
                HStack(spacing: 8) {
                    Image(systemName: "tray.full").foregroundStyle(.secondary)
                    Text(m.text.isEmpty ? "\(m.attachments.count) attachment(s)" : m.text)
                        .font(.subheadline)
                        .lineLimit(2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button("Edit") { take(m, false) }
                        .font(.footnote.weight(.semibold))
                    Button {
                        take(m, true)
                    } label: {
                        Image(systemName: "xmark").font(.caption.weight(.bold))
                    }
                    .accessibilityLabel("Remove queued message")
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .glassEffect(.regular, in: .rect(cornerRadius: 18))
            }
        }
    }
}
