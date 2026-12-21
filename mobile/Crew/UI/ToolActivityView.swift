import SwiftUI

// Reusable Cloudflare-inspired tool-calling and turn-activity components,
// shared across both coding sessions and named mate conversations on iOS.

/// Who is doing the work: a named Mate (animated 3D face + its colour) or a
/// coding session's Engine (engine badge + brand tint).
enum ActivityActor {
    case mate(AgentInfo)
    case engine(Engine)

    var accent: Color {
        switch self {
        case .mate(let m): MatePaint(m.color).accent
        case .engine(let e): e.tint
        }
    }
}

/// Soft italic shimmer sweep across live status text, matching Cloudflare chat.
struct ShimmerLabel: View {
    let text: String
    let accent: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phase: CGFloat = -0.35

    var body: some View {
        let base = Text(text)
            .font(.subheadline)
            .italic()
            .lineLimit(1)
        if reduceMotion {
            base.foregroundStyle(.secondary)
        } else {
            base
                .foregroundStyle(.secondary)
                .overlay {
                    LinearGradient(
                        colors: [.clear, accent.opacity(0.9), .clear],
                        startPoint: UnitPoint(x: phase - 0.35, y: 0.5),
                        endPoint: UnitPoint(x: phase + 0.35, y: 0.5)
                    )
                    .mask(base)
                }
                .onAppear {
                    phase = -0.35
                    withAnimation(.easeInOut(duration: 1.9).repeatForever(autoreverses: false)) {
                        phase = 1.35
                    }
                }
        }
    }
}

/// Animated actor glyph beside the live shimmer ticker.
struct ActivityActorGlyph: View {
    let actor: ActivityActor
    let thinking: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var floating = false

    var body: some View {
        Group {
            switch actor {
            case .mate(let mate):
                MateFace(color: mate.color, face: mate.face, mood: thinking ? .thinking : .working, size: 22)
            case .engine(let engine):
                EngineBadge(engine: engine, size: 20)
                    .offset(y: (!reduceMotion && floating) ? -1.5 : 0)
                    .opacity((!reduceMotion && floating) ? 1.0 : 0.8)
                    .onAppear {
                        guard !reduceMotion else { return }
                        withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) {
                            floating = true
                        }
                    }
            }
        }
    }
}

/// Smooth spring-rotating downward chevron for inline activity disclosures.
struct ActivityChevron: View {
    let open: Bool

    var body: some View {
        Image(systemName: "chevron.down")
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.tertiary)
            .rotationEffect(.degrees(open ? 180 : 0))
            .animation(.snappy(duration: 0.22), value: open)
    }
}

/// Crisp circular icon node on the vertical step timeline rail.
struct StepNodeIcon: View {
    let symbol: String
    let tint: Color
    var fill: Color = Color(uiColor: .systemBackground)
    var border: Color = Color.secondary.opacity(0.25)

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(tint)
            .frame(width: 22, height: 22)
            .background(fill, in: Circle())
            .overlay(Circle().strokeBorder(border, lineWidth: 0.75))
    }
}

/// Single-line Cloudflare-style animated live status ticker under the header.
struct LiveActivityTicker: View {
    let actor: ActivityActor
    let label: String
    var detail: String? = nil
    var thinking: Bool = false

    var body: some View {
        let key = "\(label)-\(detail ?? "")"
        HStack(spacing: 8) {
            ActivityActorGlyph(actor: actor, thinking: thinking)
            HStack(spacing: 6) {
                ShimmerLabel(text: label, accent: actor.accent)
                if let detail, !detail.isEmpty {
                    Text(detail)
                        .font(.caption.monospaced())
                        .foregroundStyle(.tertiary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
            }
            .id(key)
            .transition(.opacity.combined(with: .move(edge: .bottom)))
            Spacer(minLength: 0)
        }
        .animation(.snappy(duration: 0.22), value: key)
    }
}

/// Reusable spring-animated inline collapsible container for tool activity.
struct ActivityDisclosure<Header: View, Content: View>: View {
    @Binding var open: Bool
    let expandable: Bool
    let accessibilityLabel: String
    let accessibilityValue: String?
    @ViewBuilder let header: () -> Header
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if expandable {
                Button {
                    withAnimation(.snappy(duration: 0.24, extraBounce: 0)) {
                        open.toggle()
                    }
                } label: {
                    HStack(spacing: 6) {
                        header()
                        ActivityChevron(open: open)
                    }
                    .padding(.vertical, 3)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(accessibilityLabel)
                .accessibilityValue(accessibilityValue ?? "")
            } else {
                HStack(spacing: 6) {
                    header()
                }
                .padding(.vertical, 3)
            }

            if open && expandable {
                content()
                    .transition(.opacity.combined(with: .scale(scale: 0.98, anchor: .top)))
            }
        }
    }
}

/// Softly framed vertical timeline card of activity steps (tools, thoughts, diffs).
struct StepTimelineView: View {
    let entries: [ThreadActivity]
    let accent: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(entries.enumerated()), id: \.element.id) { idx, entry in
                ActivityTimelineStep(entry: entry, accent: accent)
                if idx < entries.count - 1 {
                    Rectangle()
                        .fill(.quaternary)
                        .frame(width: 1, height: 8)
                        .padding(.leading, 18)
                }
            }
        }
        .padding(.vertical, 8)
        .padding(.horizontal, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.fill.quinary, in: .rect(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(.quaternary, lineWidth: 0.5))
    }
}

/// One expandable step row inside `StepTimelineView`.
struct ActivityTimelineStep: View {
    let entry: ThreadActivity
    let accent: Color
    @State private var expanded = false

    private var iconTint: Color {
        if entry.failed { return .yardBad }
        if case .tool(let node) = entry, node.tool.state == .running { return accent }
        return .secondary
    }

    private var iconFill: Color {
        entry.failed ? Color.yardBad.opacity(0.08) : Color(uiColor: .systemBackground)
    }

    private var iconBorder: Color {
        entry.failed ? Color.yardBad.opacity(0.35) : Color.secondary.opacity(0.25)
    }

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            StepNodeIcon(symbol: entry.symbol, tint: iconTint, fill: iconFill, border: iconBorder)
                .padding(.top, 1)
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 6) {
                    Text(entry.title)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(entry.failed ? Color.yardBad : .primary)
                        .lineLimit(2)
                    Spacer(minLength: 4)
                    if case .tool(let node) = entry {
                        if node.tool.state == .running {
                            ProgressView().controlSize(.mini)
                        } else if node.failed {
                            Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(Color.yardBad)
                        } else {
                            HStack(spacing: 4) {
                                if let ms = node.tool.ms {
                                    Text(duration(ms)).font(.caption2).foregroundStyle(.tertiary)
                                }
                                Image(systemName: "checkmark").font(.caption2.weight(.bold)).foregroundStyle(Color.yardOk)
                            }
                        }
                    }
                }
                switch entry {
                case .thought(_, let text, let streaming):
                    Text(text)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(expanded ? nil : 2)
                        .textSelection(.enabled)
                    if streaming { StreamingCaret() }
                    detailsToggle
                case .diff(_, let files):
                    DiffCard(files: files)
                case .tool(let node):
                    if !node.tool.detail.isEmpty {
                        Text(node.tool.detail)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                            .lineLimit(expanded ? nil : 1)
                            .truncationMode(.middle)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color(uiColor: .systemBackground), in: .rect(cornerRadius: 6))
                            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(.quaternary, lineWidth: 0.5))
                            .textSelection(.enabled)
                    }
                    if expanded {
                        if let output = node.tool.output, !output.isEmpty {
                            Text(output)
                                .font(.caption.monospaced())
                                .foregroundStyle(.secondary)
                                .textSelection(.enabled)
                                .padding(10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color(uiColor: .systemBackground), in: .rect(cornerRadius: 10))
                                .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(.quaternary, lineWidth: 0.5))
                        }
                        ForEach(node.children) { child in
                            ToolRowView(node: child, depth: 1)
                        }
                    }
                    if !node.tool.detail.isEmpty || !(node.tool.output ?? "").isEmpty || !node.children.isEmpty {
                        detailsToggle
                    }
                }
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
    }

    private var detailsToggle: some View {
        Button {
            withAnimation(.snappy(duration: 0.2)) { expanded.toggle() }
        } label: {
            Text(expanded ? "Hide details" : entry.failed ? "Show failure" : "Show details")
                .font(.caption.weight(.medium))
                .foregroundStyle(.secondary)
                .padding(.vertical, 2)
        }
        .buttonStyle(.plain)
    }
}
