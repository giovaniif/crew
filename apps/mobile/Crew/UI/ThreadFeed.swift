import SwiftUI

struct ThreadActions {
    let openAttachment: (Attachment) -> Void
    let openArtifact: (ArtifactReference) -> Void
    let openTask: (String) -> Void
    let replyToTask: (TaskMark) -> Void
}

struct ThreadFeed: View, Equatable {
    let yard: Yard
    let id: String
    let conversation: Conversation
    let session: SessionMeta?
    let mate: AgentInfo?
    let tasks: [OpenTask]
    let online: Bool
    @Binding var mateTab: MateTab
    let actions: ThreadActions

    nonisolated static func == (a: ThreadFeed, b: ThreadFeed) -> Bool {
        MainActor.assumeIsolated {
            a.id == b.id && a.conversation === b.conversation && a.session == b.session && a.mate == b.mate && a.tasks == b.tasks && a.online == b.online && a.mateTab == b.mateTab
        }
    }

    @State private var follows = true

    private var status: SessionStatus? { session?.status }
    private var running: Bool { status == .running }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    if let session, mate == nil { SessionHeader(session: session, yard: yard) }
                    if let mate, mateTab == .slack {
                        MateSlackSessionsView(yard: yard, mate: mate, tab: $mateTab)
                    } else {
                        thread
                    }
                    Color.clear.frame(height: 4).id("end")
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .frame(maxWidth: 760)
                .frame(maxWidth: .infinity)
            }
            .defaultScrollAnchor(mateTab == .slack ? .top : .bottom)
            .defaultScrollAnchor(mateTab == .slack ? .top : .bottom, for: .sizeChanges)
            .scrollDismissesKeyboard(.interactively)
            .onScrollPhaseChange { old, new, context in
                if new == .interacting {
                    follows = false
                } else if new == .idle, old == .interacting || old == .decelerating {
                    follows = Self.atEnd(context.geometry)
                }
            }
            .onScrollGeometryChange(for: [CGFloat].self, of: { [$0.contentSize.height, $0.contentInsets.bottom] }) { _, _ in
                if follows { showEnd(proxy) }
            }
            .onChange(of: conversation.state.items.last?.id) { _, _ in
                guard case .taskReply = conversation.state.items.last else { return }
                follows = true
                showEnd(proxy)
            }
            .onChange(of: id) { _, _ in follows = true }
        }
    }

    private func showEnd(_ proxy: ScrollViewProxy) {
        guard mate != nil, mateTab == .chat else { return }
        proxy.scrollTo("end", anchor: .bottom)
    }

    private static func atEnd(_ scroll: ScrollGeometry) -> Bool {
        scroll.contentSize.height + scroll.contentInsets.bottom - scroll.bounds.maxY < 60
    }

    @ViewBuilder private var thread: some View {
        let items = conversation.state.items
        let rows = conversation.rows(keepTiming: mate == nil)
        let turnStart = turnStart(items)
        if !conversation.loaded {
            loading
        } else if conversation.state.start > 0 {
            Button(conversation.loadingEarlier ? "Loading…" : "Load earlier messages") { yard.loadEarlier(id) }
                .disabled(conversation.loadingEarlier || !online)
                .frame(maxWidth: .infinity)
        }
        ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
            ThreadRowView(
                yard: yard, id: id, row: row, engine: session?.engine ?? .claude, mate: mate,
                topFlush: index > 0 && Self.same(row, rows[index - 1]),
                bottomFlush: index + 1 < rows.count && Self.same(row, rows[index + 1]),
                live: index + 1 == rows.count && running, turnStart: turnStart, actions: actions)
        }
        ForEach(conversation.outgoing) { message in
            OutgoingBubble(message: message, openAttachment: actions.openAttachment, retry: { yard.retry(id, message) }, discard: { yard.discard(id, message) })
        }
        if running, !busyLine(items, rows) {
            if let mate {
                MateWorkingLine(mate: mate, line: MateWorking.line(items)).padding(.top, 2)
            } else {
                WorkingIndicator(since: turnStart, engine: session?.engine ?? .claude).padding(.top, 2)
            }
        }
        if status == .queued, let reason = queuedReason(items) {
            NoteLine(text: reason, symbol: "hourglass")
        }
        if let mate, !tasks.isEmpty {
            TaskAsksView(yard: yard, mate: mate, chat: session, tasks: tasks, open: actions.openTask)
        }
    }

    private var loading: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let preview = session?.lastMessage, !preview.isEmpty {
                Text(preview).lineLimit(5).foregroundStyle(.secondary)
            }
            HStack {
                if online {
                    ProgressView().controlSize(.small)
                    Text("Loading conversation…")
                } else {
                    Text("This conversation loads when you’re connected.")
                }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .padding(14)
    }

    private static func same(_ row: ThreadRow, _ other: ThreadRow) -> Bool {
        guard case .item(let a) = row, case .item(let b) = other else { return false }
        switch (a, b) {
        case (.user, .user), (.assistant, .assistant): return true
        default: return false
        }
    }

    private func busyLine(_ items: [Item], _ rows: [ThreadRow]) -> Bool {
        if case .assistant(_, _, _, true)? = items.last { return true }
        if case .activity? = rows.last { return true }
        if case .approval(let a)? = items.last, a.decision == nil { return true }
        return false
    }

    private func turnStart(_ items: [Item]) -> Date? {
        for it in items.reversed() { if case .turn(_, let start?, nil, _) = it { return Date(timeIntervalSince1970: start / 1000) } }
        return nil
    }

    private func queuedReason(_ items: [Item]) -> String? {
        for it in items.reversed() { if case .queued(_, let reason) = it { return reason } }
        return nil
    }
}

struct ThreadRowView: View {
    let yard: Yard
    let id: String
    let row: ThreadRow
    let engine: Engine
    let mate: AgentInfo?
    let topFlush: Bool
    let bottomFlush: Bool
    let live: Bool
    let turnStart: Date?
    let actions: ThreadActions

    var body: some View {
        switch row {
        case .activity(_, let entries):
            ActivityCard(mate: mate, engine: engine, entries: entries, live: live, since: turnStart)
                .environment(\.fullOutput, FullOutput { tool in await yard.output(id, of: tool) })
        case .tools(_, let nodes):
            ToolGroupView(nodes: nodes, accent: engine.tint)
                .environment(\.fullOutput, FullOutput { tool in await yard.output(id, of: tool) })
        case .item(let item):
            view(item)
        }
    }

    @ViewBuilder private func view(_ item: Item) -> some View {
        switch item {
        case .user(_, let text, let attachments, let steered):
            UserBubble(text: text, attachments: attachments, steered: steered, topFlush: topFlush, openAttachment: actions.openAttachment)
        case .assistant(_, _, let text, let streaming):
            AssistantText(text: text, streaming: streaming, mate: mate, topFlush: topFlush, showFace: mate != nil && !bottomFlush)
        case .reasoning(_, _, let text, let streaming):
            ReasoningView(text: text, streaming: streaming)
        case .turn(_, let start, let end, let status):
            TurnFooter(start: start, end: end, status: status)
        case .tool(let tool):
            ToolGroupView(nodes: [ToolNode(tool: tool, children: [])])
        case .artifact(_, let reference, _):
            ArtifactCard(reference: reference) { actions.openArtifact(reference) }
        case .diff(_, let files):
            DiffCard(files: files)
        case .approval(let approval):
            if !approval.questions.isEmpty {
                QuestionCard(approval: approval, asker: mate?.name ?? engine.name) { decision, answers in
                    yard.approve(id, requestId: approval.requestId, decision: decision, answers: answers)
                }
            } else if let mate {
                MateApprovalCard(approval: approval, mate: mate, paint: MatePaint(mate.color)) { decide(approval, $0) }
            } else {
                ApprovalCard(approval: approval) { decide(approval, $0) }
            }
        case .connector(let ask):
            ConnectorAskCard(yard: yard, sessionId: id, ask: ask)
        case .error(_, let message):
            ErrorCard(message: message)
        case .note(_, let text):
            NoteLine(text: text)
        case .queued(_, let reason):
            NoteLine(text: "Waiting for room on the host: \(reason)", symbol: "hourglass")
        case .taskResult(_, let task, let text):
            TaskResultView(task: task, text: text, paint: MatePaint(mate?.color ?? "slate"),
                           open: { actions.openTask(task.id) }, reply: { actions.replyToTask(task) })
        case .taskReply(_, let task, let text, let attachments):
            TaskReplyBubble(task: task, text: text, attachments: attachments, open: { actions.openTask(task.id) }, openAttachment: actions.openAttachment)
        }
    }

    private func decide(_ approval: ApprovalItem, _ decision: Decision) {
        yard.approve(id, requestId: approval.requestId, decision: decision)
    }
}

struct OutgoingBubble: View {
    let message: Outgoing
    let openAttachment: (Attachment) -> Void
    let retry: () -> Void
    let discard: () -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            UserBubble(text: message.text, attachments: message.attachments, steered: false, openAttachment: openAttachment)
                .opacity(message.state == .failed ? 1 : 0.6)
            switch message.state {
            case .sent, .taken: EmptyView()
            case .waiting:
                Label("Sends when you’re connected", systemImage: "clock")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            case .failed:
                HStack(spacing: 14) {
                    Label("Not sent", systemImage: "exclamationmark.circle.fill").foregroundStyle(Color.yardBad)
                    Button("Try again", action: retry)
                    Button("Remove", action: discard).foregroundStyle(.secondary)
                }
                .font(.footnote.weight(.semibold))
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

struct QuestionCard: View {
    let approval: ApprovalItem
    let asker: String
    let send: (Decision, [String: String]?) -> Void
    @State private var picked: [String: Set<String>] = [:]
    @State private var own: [String: String] = [:]

    private var open: Bool { approval.decision == nil && !approval.unanswered }

    private var answers: [String: String]? {
        var all: [String: String] = [:]
        for q in approval.questions {
            let answer = q.answer(picked: picked[q.question] ?? [], own: own[q.question] ?? "")
            if answer.isEmpty { return nil }
            all[q.question] = answer
        }
        return all
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label(title, systemImage: "questionmark.bubble.fill")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)
            ForEach(approval.questions, id: \.question) { q in question(q) }
                .disabled(approval.sending)
            if open {
                HStack(spacing: 8) {
                    Button {
                        if let answers { send(.allow, answers) }
                    } label: {
                        Text(approval.sending ? "Sending…" : approval.questions.count > 1 ? "Send answers" : "Send answer").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(answers == nil)
                    Button("Skip") { send(.deny, nil) }
                        .buttonStyle(.glass)
                }
                .disabled(approval.sending)
            } else if approval.answers.isEmpty {
                Text(approval.unanswered ? "Not answered before the turn ended" : approval.decision == .deny ? "Skipped" : "Answered")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(16)
        .background(.fill.quinary, in: .rect(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("question-card")
    }

    private var title: String { approval.questions.count > 1 ? "\(asker) has \(approval.questions.count) questions" : "\(asker) has a question" }

    @ViewBuilder private func question(_ q: ApprovalQuestion) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if !q.header.isEmpty { Text(q.header).font(.caption.weight(.semibold)).foregroundStyle(.secondary) }
            Text(q.question).font(.callout.weight(.semibold))
            if open {
                ForEach(q.options, id: \.label) { option in choice(q, option) }
                if q.other || q.options.isEmpty {
                    field(q)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 11)
                        .background(Color(uiColor: .systemBackground), in: .rect(cornerRadius: 12, style: .continuous))
                }
                if q.many { Text("Choose any that apply.").font(.caption).foregroundStyle(.secondary) }
            } else if let answer = approval.answers[q.question] {
                Text(q.secret ? "••••••" : answer).font(.callout).foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder private func field(_ q: ApprovalQuestion) -> some View {
        let text = Binding(get: { own[q.question] ?? "" }, set: { value in
            own[q.question] = value
            if !q.many, !value.isEmpty { picked[q.question] = [] }
        })
        let prompt = q.options.isEmpty ? "Your answer" : "Something else"
        if q.secret {
            SecureField(prompt, text: text)
        } else {
            TextField(prompt, text: text, axis: .vertical).lineLimit(1...5)
        }
    }

    private func choice(_ q: ApprovalQuestion, _ option: ApprovalQuestion.Option) -> some View {
        let on = picked[q.question]?.contains(option.label) ?? false
        return Button {
            if q.many {
                if on { picked[q.question]?.remove(option.label) } else { picked[q.question, default: []].insert(option.label) }
            } else {
                picked[q.question] = [option.label]
                own[q.question] = ""
            }
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: on ? (q.many ? "checkmark.square.fill" : "largecircle.fill.circle") : (q.many ? "square" : "circle"))
                    .foregroundStyle(on ? Color.yardInfo : .secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(option.label).font(.subheadline.weight(.medium))
                    if !option.description.isEmpty { Text(option.description).font(.footnote).foregroundStyle(.secondary) }
                }
                Spacer(minLength: 0)
            }
            .padding(12)
            .background(Color(uiColor: .systemBackground), in: .rect(cornerRadius: 12, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(on ? Color.yardInfo : .clear, lineWidth: 1.5) }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

struct FullOutput {
    let load: (ToolItem) async -> Result<String, YardError>
}

extension EnvironmentValues {
    @Entry var fullOutput: FullOutput?
}
