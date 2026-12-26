import SwiftUI
import UIKit

extension Color {
    static let yardInfo = Color(red: 0.184, green: 0.435, blue: 0.929)
    static let yardOk = Color(red: 0.122, green: 0.616, blue: 0.333)
    static let yardWarn = Color(red: 0.851, green: 0.604, blue: 0.0)
    static let yardBad = Color(red: 0.706, green: 0.137, blue: 0.094)
    static let yardMerged = Color(red: 0.478, green: 0.247, blue: 0.82)
    static let yardAccent = Color.primary
    static let yardOnAccent = Color(uiColor: .systemBackground)
    static let yardBubble = Color(uiColor: .secondarySystemBackground)
    static let yardGraphite = Color(uiColor: UIColor { style in
        style.userInterfaceStyle == .dark
            ? UIColor(red: 58 / 255, green: 58 / 255, blue: 60 / 255, alpha: 1)
            : UIColor(red: 44 / 255, green: 44 / 255, blue: 46 / 255, alpha: 1)
    })
}

func bubbleShape(leading: Bool, topFlush: Bool) -> UnevenRoundedRectangle {
    UnevenRoundedRectangle(
        topLeadingRadius: leading && topFlush ? 6 : 20,
        bottomLeadingRadius: 20,
        bottomTrailingRadius: 20,
        topTrailingRadius: !leading && topFlush ? 6 : 20,
        style: .continuous)
}

extension Engine {
    var tint: Color {
        switch self {
        case .claude: Color(red: 0.851, green: 0.467, blue: 0.341)
        case .codex, .grok, .opencode: .primary
        case .gemini: Color(red: 0.192, green: 0.525, blue: 1)
        case .antigravity: Color(red: 0.259, green: 0.522, blue: 0.957)
        }
    }
}

struct EngineMark: View {
    let engine: Engine
    var size: CGFloat = 20

    var body: some View {
        Image("Marks/engine-\(engine.rawValue)")
            .resizable()
            .renderingMode(.template)
            .scaledToFit()
            .frame(width: size, height: size)
            .foregroundStyle(paint)
            .accessibilityHidden(true)
    }

    private var paint: AnyShapeStyle {
        guard engine == .gemini else { return AnyShapeStyle(engine.tint) }
        let colors = [Color(red: 0.98, green: 0.737, blue: 0.071), Color(red: 0.031, green: 0.725, blue: 0.384), engine.tint, engine.tint, Color(red: 0.976, green: 0.271, blue: 0.263)]
        return AnyShapeStyle(AngularGradient(colors: colors + [colors[0]], center: .center, angle: .degrees(180)))
    }
}

struct MatePaint {
    private static let palette: [String: UInt32] = [
        "blue": 0x1084fe, "green": 0x00c972, "amber": 0xff9800, "rose": 0xff309b,
        "violet": 0x9159fe, "teal": 0x00bca6, "orange": 0xff6700, "slate": 0xa3a3a3
    ]
    let accent: Color
    let fill: Color
    let ink: Color
    let avatarTint: Color

    private static let bubbles: [String: UInt32] = [
        "blue": 0x1084fe, "rose": 0xff309b, "violet": 0x9159fe, "green": 0x009b58,
        "amber": 0xc27400, "teal": 0x009684, "orange": 0xe35c00, "slate": 0x868686
    ]

    init(_ name: String) {
        let raw = name.dropFirst()
        let custom = name.hasPrefix("#") && raw.count == 6 ? UInt32(raw, radix: 16) : nil
        let rgb = custom ?? Self.palette[name] ?? 0xa3a3a3
        let baseRed = Double((rgb >> 16) & 255)
        let baseGreen = Double((rgb >> 8) & 255)
        let baseBlue = Double(rgb & 255)
        let accent = Color(red: baseRed / 255, green: baseGreen / 255, blue: baseBlue / 255)
        self.accent = accent
        avatarTint = custom == nil ? accent : Color(
            red: max(baseRed / 255, 0.16), green: max(baseGreen / 255, 0.16), blue: max(baseBlue / 255, 0.16)
        )
        if custom == nil, let bubble = Self.bubbles[name] {
            fill = Color(red: Double((bubble >> 16) & 255) / 255, green: Double((bubble >> 8) & 255) / 255, blue: Double(bubble & 255) / 255)
            ink = .white
            return
        }
        func linear(_ value: Double) -> Double {
            value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
        }
        var strength = 1.0
        var red = baseRed / 255
        var green = baseGreen / 255
        var blue = baseBlue / 255
        while 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue) > 0.16 {
            strength *= 0.9
            red = (baseRed * strength).rounded() / 255
            green = (baseGreen * strength).rounded() / 255
            blue = (baseBlue * strength).rounded() / 255
        }
        fill = Color(red: red, green: green, blue: blue)
        ink = .white
    }

    static func hex(_ color: Color) -> String? {
        var red: CGFloat = 0
        var green: CGFloat = 0
        var blue: CGFloat = 0
        var alpha: CGFloat = 0
        guard UIColor(color).getRed(&red, green: &green, blue: &blue, alpha: &alpha) else { return nil }
        func byte(_ channel: CGFloat) -> Int { Int((min(1, max(0, channel)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", byte(red), byte(green), byte(blue))
    }
}

struct EngineBadge: View {
    let engine: Engine
    var size: CGFloat = 40

    var body: some View {
        EngineMark(engine: engine, size: size * 0.56)
            .frame(width: size, height: size)
            .background(Color(uiColor: .secondarySystemBackground), in: .rect(cornerRadius: size * 0.3, style: .continuous))
            .accessibilityHidden(true)
    }
}

struct SessionMark: View {
    let session: SessionMeta
    var size: CGFloat = 44

    var body: some View {
        EngineBadge(engine: session.engine, size: size)
            .overlay(alignment: .bottomTrailing) {
                if let state = session.markState {
                    badge(state)
                        .frame(width: 18, height: 18)
                        .background(state.color, in: .circle)
                        .overlay { Circle().strokeBorder(Color(uiColor: .systemBackground), lineWidth: 2).padding(-2) }
                        .offset(x: 4, y: 4)
                }
            }
            .accessibilityHidden(true)
    }

    @ViewBuilder private func badge(_ state: SessionMeta.MarkState) -> some View {
        if state == .working {
            WorkingRing().padding(4)
        } else {
            Image(systemName: state.symbol)
                .font(.system(size: 9, weight: .black))
                .foregroundStyle(.white)
        }
    }
}

struct WorkingRing: View {
    @State private var turning = false

    var body: some View {
        Circle()
            .trim(from: 0.12, to: 0.78)
            .stroke(.white, style: StrokeStyle(lineWidth: 2, lineCap: .round))
            .rotationEffect(.degrees(turning ? 360 : 0))
            .onAppear { withAnimation(.linear(duration: 1).repeatForever(autoreverses: false)) { turning = true } }
    }
}

extension SessionMeta {
    enum MarkState {
        case working, waiting, queued, failed

        var symbol: String {
            switch self {
            case .working: "circle"
            case .waiting: "hand.raised.fill"
            case .queued: "hourglass"
            case .failed: "exclamationmark"
            }
        }

        var color: Color {
            switch self {
            case .working: .yardInfo
            case .waiting: .yardWarn
            case .queued: .gray
            case .failed: .yardBad
            }
        }

        var label: String {
            switch self {
            case .working: "Working"
            case .waiting: "Needs you"
            case .queued: "Queued"
            case .failed: "Failed"
            }
        }
    }

    var markState: MarkState? {
        switch rowStatus {
        case .running: .working
        case .queued: .queued
        case .needsApproval: .waiting
        case .error: .failed
        case .idle: lastTurn == "failed" ? .failed : nil
        }
    }
}

struct PulsingDot: View {
    var color: Color
    @State private var on = false

    var body: some View {
        Circle()
            .fill(color)
            .frame(width: 8, height: 8)
            .background {
                Circle().fill(color.opacity(0.35))
                    .scaleEffect(on ? 2.4 : 1)
                    .opacity(on ? 0 : 1)
            }
            .onAppear {
                withAnimation(.easeOut(duration: 1.3).repeatForever(autoreverses: false)) { on = true }
            }
    }
}

func shortAge(_ date: Date, now: Date = .now) -> String {
    let s = now.timeIntervalSince(date)
    if s < 60 { return "now" }
    if s < 3600 { return "\(Int(s / 60))m" }
    if s < 86_400 { return "\(Int(s / 3600))h" }
    if s < 7 * 86_400 { return "\(Int(s / 86_400))d" }
    return date.formatted(.dateTime.month(.abbreviated).day())
}

func duration(_ ms: Double) -> String {
    let s = Int((ms / 1000).rounded())
    if s < 60 { return "\(max(1, s))s" }
    let m = s / 60
    if m < 60 { return s % 60 == 0 ? "\(m)m" : "\(m)m \(s % 60)s" }
    return "\(m / 60)h \(m % 60)m"
}

func tildePath(_ path: String, home: String?) -> String {
    guard let home, !home.isEmpty, path.hasPrefix(home) else { return path }
    return "~" + path.dropFirst(home.count)
}

struct AuroraBackground: View {
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 20)) { context in
            MeshGradient(width: 3, height: 3, points: Self.points(context.date), colors: Self.colors)
        }
        .ignoresSafeArea()
    }

    private static let colors: [Color] = [
        .yardInfo.opacity(0.55), .teal.opacity(0.35), .indigo.opacity(0.5),
        .mint.opacity(0.3), .white.opacity(0.1), .yardMerged.opacity(0.35),
        .orange.opacity(0.35), .pink.opacity(0.3), .yardInfo.opacity(0.45),
    ]

    private static func points(_ date: Date) -> [SIMD2<Float>] {
        let t = Float(date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 600))
        let a: Float = 0.5 + 0.12 * sin(t * 0.21)
        let b: Float = 0.5 + 0.1 * cos(t * 0.17)
        let cx: Float = 0.5 + 0.15 * cos(t * 0.13)
        let cy: Float = 0.5 + 0.12 * sin(t * 0.19)
        let d: Float = 0.5 + 0.1 * sin(t * 0.23)
        let e: Float = 0.5 + 0.12 * cos(t * 0.11)
        return [
            SIMD2(0, 0), SIMD2(a, 0), SIMD2(1, 0),
            SIMD2(0, b), SIMD2(cx, cy), SIMD2(1, d),
            SIMD2(0, 1), SIMD2(e, 1), SIMD2(1, 1),
        ]
    }
}

extension View {
    func crewList() -> some View {
        listStyle(.plain)
            .listSectionSpacing(.compact)
            .environment(\.defaultMinListRowHeight, 48)
            .headerProminence(.increased)
            .textCase(nil)
            .tint(Color.yardAccent)
            .scrollDismissesKeyboard(.interactively)
    }
}
