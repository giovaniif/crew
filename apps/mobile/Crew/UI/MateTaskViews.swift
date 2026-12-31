import SwiftUI

struct TaskQuote: View {
    let task: TaskMark
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            VStack(alignment: .leading, spacing: 1) {
                if let from = task.from { Text(from).fontWeight(.semibold) }
                Text(task.about).lineLimit(2).multilineTextAlignment(.leading)
            }
            .font(.footnote)
            .padding(.leading, 10)
            .overlay(alignment: .leading) { Capsule().frame(width: 2) }
            .frame(minHeight: 28)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open task: \(task.title)")
    }
}

struct TaskResultView: View {
    let task: TaskMark
    let text: String
    let paint: MatePaint
    let open: () -> Void
    let reply: () -> Void

    private var alert: Color? { task.failed ? .yardBad : task.asks ? .yardWarn : nil }
    private var ink: Color { alert == nil ? paint.ink : .primary }

    var body: some View {
        let shape = bubbleShape(leading: true, topFlush: false)
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    TaskQuote(task: task, open: open)
                    ReplyText(text: text, ink: ink, shortens: true)
                }
                .foregroundStyle(ink)
                .tint(ink)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(alert?.opacity(0.1) ?? paint.fill, in: shape)
                .overlay { if let alert { shape.stroke(alert.opacity(0.4), lineWidth: 1) } }
                Spacer(minLength: 36)
            }
            Button(action: reply) {
                Label("Reply", systemImage: "arrowshape.turn.up.left")
                    .font(.footnote.weight(.semibold))
                    .padding(.horizontal, 12)
                    .frame(minHeight: 40)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(.secondary)
            .accessibilityLabel("Reply to \(task.title)")
        }
    }
}

struct TaskReplyBubble: View {
    let task: TaskMark
    let text: String
    let attachments: [Attachment]
    let open: () -> Void
    let openAttachment: (Attachment) -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            TaskQuote(task: task, open: open)
                .foregroundStyle(.secondary)
                .padding(.leading, 48)
            UserBubble(text: text, attachments: attachments, steered: false, openAttachment: openAttachment)
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

struct TaskListView: View {
    static let shown = 3

    let tasks: [OpenTask]
    let online: Bool
    let open: (String) -> Void
    let stop: (String) -> Void
    @State private var all = false

    private var more: Int { tasks.count - Self.shown }

    var body: some View {
        VStack(spacing: 0) {
            if all, more > 0 {
                ScrollView { rows(tasks) }
                    .frame(height: min(CGFloat(tasks.count) * 45, 270))
                    .scrollBounceBehavior(.basedOnSize)
            } else {
                rows(Array(tasks.prefix(Self.shown)))
            }
            if more > 0 {
                Divider()
                Button {
                    withAnimation(.snappy) { all.toggle() }
                } label: {
                    Text(all ? "Show fewer" : "\(more) more")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, minHeight: 40)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .glassEffect(.regular, in: .rect(cornerRadius: 18))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Tasks")
        .accessibilityIdentifier("mate-tasks")
        .padding(.horizontal, 12)
        .frame(maxWidth: 760)
    }

    private func rows(_ shown: [OpenTask]) -> some View {
        VStack(spacing: 0) {
            ForEach(shown) { task in
                if task.id != shown.first?.id { Divider() }
                row(task)
            }
        }
    }

    private func row(_ task: OpenTask) -> some View {
        HStack(spacing: 0) {
            Button {
                open(task.id)
            } label: {
                HStack(spacing: 8) {
                    Circle().fill(color(task.state)).frame(width: 8, height: 8)
                    Text(task.title).font(.subheadline).lineLimit(1)
                    Spacer(minLength: 4)
                    Text(task.stateText)
                        .font(.footnote.weight(task.state.needsOwner ? .semibold : .regular))
                        .foregroundStyle(task.state.needsOwner ? .primary : .secondary)
                        .fixedSize()
                }
                .padding(.leading, 14)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .accessibilityLabel("\(task.title), \(task.stateText)")
            .accessibilityIdentifier("task-\(task.id)")
            if task.session.slackAccess {
                Color.clear.frame(width: 14, height: 1)
            } else {
                Button {
                    stop(task.id)
                } label: {
                    Text("Stop")
                        .font(.footnote.weight(.semibold))
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .disabled(!online)
                .opacity(online ? 1 : 0.4)
                .accessibilityLabel("Stop: \(task.title)")
            }
        }
        .buttonStyle(.plain)
    }

    private func color(_ state: TaskState) -> Color {
        switch state {
        case .approval, .connector, .design: .yardWarn
        case .working, .background: .yardInfo
        case .limit, .line: .gray
        }
    }
}

struct TaskAsksView: View {
    let yard: Yard
    let mate: AgentInfo
    let chat: SessionMeta?
    let tasks: [OpenTask]
    let open: (String) -> Void

    var body: some View {
        ForEach(tasks) { task in
            ForEach(task.session.waiting, id: \.requestId) { request in
                VStack(alignment: .leading, spacing: 6) {
                    asker(task.session)
                    card(task.id, request)
                }
            }
        }
        ForEach(OpenTask.connectors(tasks, chat: chat)) { wanted in
            VStack(alignment: .leading, spacing: 6) {
                asker(wanted.session)
                ConnectorAskCard(yard: yard, sessionId: wanted.session.id, ask: wanted.item)
            }
        }
    }

    private func asker(_ session: SessionMeta) -> some View {
        Button {
            open(session.id)
        } label: {
            Label(session.taskTitle, systemImage: "arrow.turn.down.right")
                .font(.footnote.weight(.medium))
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .frame(minHeight: 28)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open task: \(session.taskTitle)")
    }

    @ViewBuilder private func card(_ id: String, _ request: ApprovalItem) -> some View {
        let approval = sending(id, request)
        if approval.questions.isEmpty {
            MateApprovalCard(approval: approval, mate: mate, paint: MatePaint(mate.color)) { decision in
                yard.answerTask(id, requestId: request.requestId, decision: decision)
            }
        } else {
            QuestionCard(approval: approval, asker: mate.name) { decision, answers in
                yard.answerTask(id, requestId: request.requestId, decision: decision, answers: answers)
            }
        }
    }

    private func sending(_ id: String, _ request: ApprovalItem) -> ApprovalItem {
        var approval = request
        approval.sending = yard.answered.contains(Yard.answerKey(id, request.requestId))
        return approval
    }
}

struct ReplyingToBar: View {
    let reply: TaskReply
    let cancel: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "arrowshape.turn.up.left").foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 1) {
                Text("Replying to").font(.caption).foregroundStyle(.secondary)
                Text(reply.task.about).font(.footnote.weight(.medium)).lineLimit(1)
                if let problem = reply.problem {
                    Text(problem).font(.footnote).foregroundStyle(Color.yardBad)
                }
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: 0)
            if reply.sending {
                ProgressView().controlSize(.small).frame(width: 40, height: 40)
            } else {
                Button(action: cancel) {
                    Image(systemName: "xmark")
                        .font(.footnote.weight(.bold))
                        .frame(width: 40, height: 40)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Cancel reply")
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, 4)
        .padding(.vertical, 4)
        .glassEffect(.regular, in: .rect(cornerRadius: 18))
        .padding(.horizontal, 12)
        .frame(maxWidth: 760)
    }
}

struct TaskPageBar: View {
    let title: String
    let mate: AgentInfo
    let back: (() -> Void)?

    var body: some View {
        HStack(spacing: 10) {
            if let back {
                Button(action: back) {
                    Label("Chat", systemImage: "chevron.left")
                        .font(.footnote.weight(.semibold))
                        .padding(.horizontal, 12)
                        .frame(height: 36)
                        .background(.fill.tertiary, in: .capsule)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Back to \(mate.name)’s chat")
            }
            Text(title)
                .font(.subheadline.weight(.semibold))
                .lineLimit(2)
                .accessibilityIdentifier("task-page-title")
            Spacer(minLength: 0)
        }
        .frame(maxWidth: 728)
        .padding(.horizontal, 16)
        .padding(.vertical, 2)
        .frame(maxWidth: .infinity)
        .background(.background)
    }
}
