import SwiftUI

struct UserBubble: View {
    let text: String
    let attachments: [Attachment]
    let steered: Bool
    var topFlush = false
    let openAttachment: (Attachment) -> Void

    var body: some View {
        HStack {
            Spacer(minLength: 48)
            VStack(alignment: .trailing, spacing: 6) {
                if !attachments.isEmpty {
                    FlowChips(attachments: attachments, open: openAttachment)
                }
                if !text.isEmpty {
                    Text(MarkdownView.inline(text, ink: nil))
                        .font(.body)
                        .foregroundStyle(Color.primary)
                        .tint(Color.primary)
                        .textSelection(.enabled)
                        .accessibilityLabel("You: \(text)")
                        .padding(.horizontal, 16)
                        .padding(.vertical, 11)
                        .background(Color.yardBubble, in: bubbleShape(leading: false, topFlush: topFlush))
                }
                if steered {
                    Label("Sent while it worked", systemImage: "arrow.turn.down.right")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
        }
    }
}

struct FlowChips: View {
    let attachments: [Attachment]
    let open: (Attachment) -> Void

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 6) { chips }
            VStack(alignment: .trailing, spacing: 6) { chips }
        }
    }

    private var chips: some View {
        ForEach(attachments) { a in
            Button { open(a) } label: {
                Label(a.name, systemImage: a.isImage ? "photo" : "doc")
                    .font(.caption)
                    .lineLimit(1)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(.fill.tertiary, in: .capsule)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Open \(a.name)")
        }
    }
}

struct AssistantText: View {
    let text: String
    let streaming: Bool
    var mate: AgentInfo?
    var topFlush = false
    var showFace = false

    var body: some View {
        if let mate {
            let paint = MatePaint(mate.color)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .top, spacing: 0) {
                    ReplyText(text: text, streaming: streaming, ink: paint.ink, shortens: true)
                        .foregroundStyle(paint.ink)
                        .tint(paint.ink)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(paint.fill, in: bubbleShape(leading: true, topFlush: topFlush))
                    Spacer(minLength: 36)
                }
                if showFace {
                    MateFace(color: mate.color, face: mate.face, size: 26)
                        .padding(.leading, 2)
                        .padding(.top, 2)
                }
            }
        } else {
            ReplyText(text: text, streaming: streaming).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct ReplyText: View {
    let text: String
    var streaming = false
    var ink: Color?
    var shortens = false
    @State private var expanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let preview {
                if expanded {
                    MarkdownView(text: text, ink: ink)
                } else {
                    Text(MarkdownView.inline(preview, ink: ink))
                        .lineLimit(4)
                }
                Button {
                    expanded.toggle()
                } label: {
                    Text(expanded ? "Show less" : "Show full reply")
                        .font(.footnote.weight(.semibold))
                        .underline()
                }
                .buttonStyle(.plain)
            } else {
                MarkdownView(text: text, ink: ink)
            }
            if streaming {
                StreamingCaret().padding(.top, 4)
            }
        }
    }

    private var preview: String? {
        guard shortens, !streaming, text.count > 480 || text.split(separator: "\n").count > 8 else { return nil }
        let opening = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let paragraph = opening.range(of: "\n\n").map { opening[..<$0.lowerBound] } ?? opening[...]
        if paragraph.count <= 300 { return String(paragraph) + " …" }
        let prefix = paragraph.prefix(300)
        let end = prefix.lastIndex(where: \.isWhitespace) ?? prefix.endIndex
        return String(prefix[..<end]) + " …"
    }
}

struct StreamingCaret: View {
    @State private var on = false
    var body: some View {
        Capsule()
            .fill(Color.secondary)
            .frame(width: 18, height: 4)
            .opacity(on ? 1 : 0.25)
            .onAppear { withAnimation(.easeInOut(duration: 0.6).repeatForever()) { on = true } }
            .accessibilityHidden(true)
    }
}

struct ReasoningView: View {
    let text: String
    let streaming: Bool
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation(.snappy) { open.toggle() }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "sparkles")
                        .symbolEffect(.pulse, isActive: streaming)
                    Text(streaming ? "Thinking" : "Thought")
                        .font(.subheadline.weight(.medium))
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .rotationEffect(.degrees(open ? 90 : 0))
                    Spacer(minLength: 0)
                }
                .foregroundStyle(.secondary)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint(open ? "Hides the thinking" : "Shows the thinking")
            if open || streaming {
                Text(Markdown.inline(open ? text : String(text.suffix(160))))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(open ? nil : 2)
                    .padding(.leading, 22)
                    .overlay(alignment: .leading) {
                        Capsule().fill(.quaternary).frame(width: 2).padding(.leading, 6)
                    }
                    .textSelection(.enabled)
            }
        }
    }
}

struct ToolGroupView: View {
    let nodes: [ToolNode]
    var accent: Color = .primary
    @State private var expanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            let shown = nodes.count > 4 && !expanded ? Array(nodes.suffix(3)) : nodes
            if nodes.count > 4, !expanded {
                Button {
                    withAnimation(.snappy(duration: 0.22)) { expanded = true }
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "ellipsis")
                            .font(.caption.weight(.semibold))
                        Text("\(nodes.count - 3) earlier steps")
                            .font(.footnote.weight(.medium))
                    }
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(.fill.quinary, in: Capsule())
                }
                .buttonStyle(.plain)
            }
            StepTimelineView(entries: shown.map { .tool($0) }, accent: accent)
        }
    }
}

struct DiffCard: View {
    let files: [ChangedFile]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(files.count == 1 ? "Edited 1 file" : "Edited \(files.count) files", systemImage: "doc.badge.plus")
                .font(.subheadline.weight(.semibold))
            ForEach(files) { f in
                HStack(spacing: 8) {
                    Text((f.path as NSString).lastPathComponent)
                        .font(.footnote.monospaced())
                        .lineLimit(1)
                    Text((f.path as NSString).deletingLastPathComponent)
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                        .lineLimit(1)
                        .truncationMode(.head)
                    Spacer(minLength: 4)
                    if let a = f.added, a > 0 { Text("+\(a)").foregroundStyle(Color.yardOk) }
                    if let r = f.removed, r > 0 { Text("−\(r)").foregroundStyle(Color.yardBad) }
                }
                .font(.caption.monospacedDigit().weight(.medium))
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.fill.quinary, in: .rect(cornerRadius: 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(.quaternary, lineWidth: 0.5))
    }
}

struct ApprovalCard: View {
    let approval: ApprovalItem
    let decide: (Decision) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: approval.decision == nil && !approval.unanswered ? "hand.raised.fill" : "hand.raised")
                    .foregroundStyle(Color.yardWarn)
                Text(approval.heading())
                    .font(.subheadline.weight(.semibold))
                Spacer()
            }
            if !approval.title.isEmpty {
                Text(approval.title)
                    .font(.callout.monospaced())
                    .textSelection(.enabled)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(.fill.tertiary, in: .rect(cornerRadius: 10))
            }
            if !approval.detail.isEmpty {
                Text(approval.detail).font(.footnote).foregroundStyle(.secondary)
            }
            if approval.decision == nil, !approval.unanswered {
                GlassEffectContainer(spacing: 8) {
                    HStack(spacing: 8) {
                        Button {
                            decide(.allow)
                        } label: {
                            Text("Allow once").lineLimit(1).fixedSize().frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.glassProminent)
                        Button {
                            decide(.allowAlways)
                        } label: {
                            Text("Always").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.glass)
                        Button(role: .destructive) {
                            decide(.deny)
                        } label: {
                            Text("Deny").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.glass)
                        .tint(.yardBad)
                    }
                    .controlSize(.regular)
                    .disabled(approval.sending)
                }
            }
        }
        .padding(14)
        .background(Color.yardWarn.opacity(0.08), in: .rect(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Color.yardWarn.opacity(0.35), lineWidth: 1))
    }
}

private extension ApprovalItem {
    func heading(pending: String = "Needs your approval") -> String {
        if sending { return "Sending…" }
        switch decision {
        case .allow: return "Allowed once"
        case .allowAlways: return "Always allowed"
        case .deny: return "Denied"
        case nil: return unanswered ? "Not answered" : pending
        }
    }
}

struct ErrorCard: View {
    let message: String
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.octagon.fill").foregroundStyle(Color.yardBad)
            Text(message)
                .font(.callout)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(14)
        .background(Color.yardBad.opacity(0.08), in: .rect(cornerRadius: 18, style: .continuous))
    }
}

struct NoteLine: View {
    let text: String
    var symbol = "info.circle"
    var body: some View {
        Label(text, systemImage: symbol)
            .font(.footnote)
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity)
            .multilineTextAlignment(.center)
    }
}

struct TurnFooter: View {
    let start: Double?
    let end: Double?
    let status: String

    var body: some View {
        HStack(spacing: 8) {
            line
            Group {
                switch status {
                case "failed": Label("Turn failed", systemImage: "xmark.circle").foregroundStyle(Color.yardBad)
                case "interrupted": Label("Stopped", systemImage: "stop.circle")
                default:
                    if let start, let end, end > start { Text("Worked for \(duration(end - start))") } else { Text("Done") }
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            .fixedSize()
            line
        }
        .padding(.vertical, 2)
    }

    private var line: some View { Rectangle().fill(.quaternary).frame(height: 0.5) }
}

struct WorkingIndicator: View {
    let since: Date?
    var engine: Engine = .claude

    var body: some View {
        let actor: ActivityActor = .engine(engine)
        TimelineView(.periodic(from: .now, by: 1)) { context in
            HStack(spacing: 8) {
                LiveActivityTicker(actor: actor, label: "Thinking…", thinking: true, fillsWidth: false)
                if let since {
                    Text(duration(context.date.timeIntervalSince(since) * 1000))
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.tertiary)
                        .fixedSize()
                }
                Spacer(minLength: 0)
            }
        }
        .accessibilityElement(children: .combine)
    }
}


struct MateApprovalCard: View {
    let approval: ApprovalItem
    let mate: AgentInfo
    let paint: MatePaint
    let decide: (Decision) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(approval.heading(pending: "\(mate.name) wants to"))
                .font(.footnote.weight(.semibold))
                .opacity(0.85)
            if !approval.title.isEmpty {
                Text(approval.title)
                    .font(.callout.weight(.semibold))
                    .textSelection(.enabled)
            }
            if !approval.detail.isEmpty {
                Text(approval.detail).font(.footnote).opacity(0.85)
            }
            if approval.decision == nil, !approval.unanswered {
                HStack(spacing: 8) {
                    Button {
                        decide(.allow)
                    } label: {
                        Text("Allow")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(.white, in: .capsule)
                            .foregroundStyle(paint.fill)
                    }
                    .buttonStyle(.plain)
                    Button {
                        decide(.allowAlways)
                    } label: {
                        Text("Always")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(.white.opacity(0.18), in: .capsule)
                    }
                    .buttonStyle(.plain)
                    Button {
                        decide(.deny)
                    } label: {
                        Text("Not now")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(.white.opacity(0.18), in: .capsule)
                    }
                    .buttonStyle(.plain)
                }
                .disabled(approval.sending)
            }
        }
        .foregroundStyle(.white)
        .padding(14)
        .frame(maxWidth: 520, alignment: .leading)
        .background(paint.fill, in: .rect(cornerRadius: 18, style: .continuous))
        .accessibilityElement(children: .contain)
    }
}

struct ActivityCard: View {
    @Environment(AppModel.self) private var app
    let mate: AgentInfo?
    var engine: Engine = .claude
    let entries: [ThreadActivity]
    let live: Bool
    var since: Date? = nil
    @State private var open = false

    private var failed: Bool { entries.contains(where: \.failed) }
    private var actor: ActivityActor { mate.map(ActivityActor.mate) ?? .engine(engine) }
    private var settledTitle: String { mate == nil ? "Activity" : "What I did" }
    private var stepText: String { entries.count == 1 ? "1 step" : "\(entries.count) steps" }
    private var liveTicker: (label: String, detail: String?, thinking: Bool) {
        let active = entries.last { entry in
            switch entry {
            case .tool(let node): return node.tool.state == .running
            case .thought(_, _, let streaming): return streaming
            case .diff: return false
            }
        } ?? entries.last
        guard let last = active else { return ("Thinking…", nil, true) }
        switch last {
        case .thought(_, let text, let streaming):
            if streaming {
                let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
                return (cleaned.isEmpty ? "Thinking…" : "Thinking · \(cleaned.prefix(80))", nil, true)
            }
            return ("Putting it together…", nil, true)
        case .diff(_, let files):
            return (files.count == 1 ? "Edited 1 file" : "Edited \(files.count) files", nil, false)
        case .tool(let node):
            let t = node.tool
            if t.state == .running {
                let verb: String
                switch t.toolKind {
                case "command": verb = "Running"
                case "read": verb = "Reading"
                case "edit", "write": verb = "Editing"
                case "search": verb = "Searching"
                default: verb = last.title
                }
                return (verb, t.detail.isEmpty ? nil : t.detail, false)
            }
            return ("Putting it together…", nil, true)
        }
    }

    var body: some View {
        let ticker = live ? liveTicker : nil
        let accessTitle = ticker?.label ?? settledTitle
        ActivityDisclosure(
            open: $open,
            expandable: !entries.isEmpty,
            accessibilityLabel: failed ? "\(accessTitle), a step failed" : accessTitle,
            accessibilityValue: stepText
        ) {
            if let ticker {
                LiveActivityTicker(actor: actor, label: ticker.label, detail: ticker.detail, thinking: ticker.thinking, fillsWidth: false)
                Text(stepText)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Color.secondary.opacity(0.10), in: Capsule())
                    .fixedSize()
                    .contentTransition(.numericText())
                if let since {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        Text(duration(context.date.timeIntervalSince(since) * 1000))
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(.tertiary)
                            .fixedSize()
                    }
                }
                if failed {
                    Text("· a step failed")
                        .font(.footnote)
                        .foregroundStyle(Color.yardBad)
                        .fixedSize()
                }
            } else {
                Text(settledTitle)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.secondary)
                Text("·").foregroundStyle(.tertiary)
                Text(stepText)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .contentTransition(.numericText())
                if failed {
                    Text("· a step failed")
                        .font(.footnote)
                        .foregroundStyle(Color.yardBad)
                }
            }
        } content: {
            StepTimelineView(entries: entries, accent: actor.accent)
        }
        .onChange(of: app.notificationOpen) { open = false }
    }
}

struct MateWorkingLine: View {
    let mate: AgentInfo
    let line: String

    var body: some View {
        LiveActivityTicker(actor: .mate(mate), label: line, thinking: line.hasPrefix("Thinking"))
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(mate.name): \(line)")
    }
}

enum MateWorking {
    static func line(_ items: [Item]) -> String {
        for item in items.reversed() {
            switch item {
            case .tool(let tool):
                switch tool.toolKind {
                case "read": return "Reading the files…"
                case "search": return "Searching the code…"
                case "command": return "Running the checks…"
                case "edit", "write": return "Writing the fix…"
                case "fetch": return "Looking it up…"
                default: return "Working…"
                }
            case .assistant: return "Working…"
            case .reasoning: return "Thinking it through…"
            default: continue
            }
        }
        return "Working…"
    }
}
