import SwiftUI

struct MateSlackThread: Identifiable {
    let key: String
    let name: String
    let session: SessionMeta?
    let at: Double

    var id: String { key }
}

extension Yard {
    func mateSlackThreads(_ agent: AgentInfo) -> [MateSlackThread] {
        slack.view["places"].list.compactMap { place in
            guard place["agentId"].string == agent.id, let key = place["key"].string else { return nil }
            let parts = key.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
            guard parts.count >= 2 else { return nil }
            return MateSlackThread(key: key, name: place["name"].string ?? "#\(parts[1])", session: place["sessionId"].string.flatMap { sessions[$0] },
                                   at: place["at"].double ?? 0)
        }
        .sorted { $0.at > $1.at }
    }
}

struct MateProfileView: View {
    let yard: Yard
    let mate: AgentInfo
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var editing = false
    @State private var allThreads = false

    private static let shownThreads = 5

    private var paint: MatePaint { MatePaint(mate.color) }
    private var status: AgentStatus {
        let chat = mate.chat.flatMap { yard.sessions[$0] }
        let offline = mate.host != "local" && !yard.isAttached(mate.host)
        return AgentStatus(mate, chat: chat, tasks: yard.openTasks(mate), now: Date.now.timeIntervalSince1970 * 1000, offline: offline ? yard.hostLabel(mate.host) : nil)
    }

    var body: some View {
        let threads = yard.mateSlackThreads(mate)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    HStack(alignment: .center, spacing: 14) {
                        MateFace(color: mate.color, face: mate.face, mood: yard.rowState(mate).mood, size: 72)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(mate.name).font(.system(size: 26, weight: .bold))
                            Text(status.text).font(.subheadline).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 0)
                    }

                    Button {
                        dismiss()
                        if let chat = mate.chat, yard.sessions[chat] != nil {
                            app.selected = chat
                        } else {
                            app.selection = .agent(mate.id)
                        }
                    } label: {
                        Label("Message", systemImage: "bubble.left")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(paint.fill, in: .capsule)
                            .foregroundStyle(.white)
                    }
                    .buttonStyle(.plain)

                    if !mate.about.isEmpty {
                        Text(mate.about).font(.body)
                    }

                    if !mate.instructions.isEmpty {
                        section("Instructions", paint: paint) {
                            Text(mate.instructions).font(.callout)
                        }
                        Button("Edit instructions", systemImage: "pencil") {
                            editing = true
                        }
                        .font(.footnote.weight(.semibold))
                    }

                    section("Colour", paint: paint) {
                        HStack(spacing: 8) {
                            Circle().fill(paint.accent).frame(width: 18, height: 18)
                            Text(mate.color.hasPrefix("#") ? mate.color.uppercased() : mate.color.capitalized)
                                .font(.callout)
                        }
                    }

                    if !threads.isEmpty {
                        section("Slack threads · \(threads.count)", paint: paint) {
                            VStack(alignment: .leading, spacing: 0) {
                                ForEach(allThreads ? threads : Array(threads.prefix(Self.shownThreads))) { thread in row(thread) }
                                if threads.count > Self.shownThreads {
                                    Button(allThreads ? "Show fewer" : "Show all \(threads.count)") { allThreads.toggle() }
                                        .font(.footnote.weight(.semibold))
                                        .frame(minHeight: 44)
                                }
                            }
                        }
                    }

                    if !mate.memory.isEmpty {
                        section("Memory", paint: paint) {
                            Text(mate.memory).font(.callout)
                        }
                    }

                    Button("Edit \(mate.name)", systemImage: "slider.horizontal.3") {
                        editing = true
                    }
                    .font(.footnote.weight(.semibold))
                    .frame(maxWidth: .infinity)
                }
                .padding(20)
            }
            .sheet(isPresented: $editing) {
                AgentFormView(yard: yard, id: mate.id)
            }
            .navigationTitle(mate.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
    }

    private func row(_ thread: MateSlackThread) -> some View {
        Button {
            guard let session = thread.session else { return }
            dismiss()
            app.selected = session.id
        } label: {
            HStack(spacing: 8) {
                Text(thread.name).font(.callout).lineLimit(1)
                Spacer(minLength: 0)
                if let session = thread.session {
                    Text(shortAge(session.updated)).font(.footnote).foregroundStyle(.secondary).monospacedDigit()
                }
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(thread.session == nil)
        .accessibilityIdentifier("slack-thread-\(thread.key)")
    }

    @ViewBuilder private func section<Content: View>(_ title: String, paint: MatePaint, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)
                .textCase(.uppercase)
            content()
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(.fill.quinary, in: .rect(cornerRadius: 14, style: .continuous))
        }
    }
}
