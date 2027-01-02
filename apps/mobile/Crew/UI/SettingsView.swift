import SwiftUI

struct SettingsView: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @Environment(VoiceController.self) private var voice
    @Environment(\.dismiss) private var dismiss
    @State private var rate: Double = 1
    @State private var readerVoice = 0

    var body: some View {
        NavigationStack {
            List {
                Section("Servers") {
                    LabeledContent("Name", value: yard.demo ? "Demo" : yard.hostLabel("local"))
                    LabeledContent("Address", value: yard.host.host ?? "")
                    LabeledContent("Status") {
                        if let why = app.awayReason {
                            Text(why).foregroundStyle(Color.yardBad)
                        } else if yard.link == .online {
                            Text("Connected").foregroundStyle(Color.yardOk)
                        } else {
                            Text("Connecting…")
                        }
                    }
                    if !yard.hosts.isEmpty {
                        ForEach(yard.hosts) { h in
                            LabeledContent(h.name) {
                                Text(h.connected ? "Connected" : h.status.capitalized)
                                    .foregroundStyle(h.connected ? Color.yardOk : .secondary)
                            }
                        }
                    }
                    Button("Switch host", systemImage: "server.rack") {
                        dismiss()
                        app.showConnect = true
                    }
                    Button("Disconnect", systemImage: "eject", role: .destructive) {
                        dismiss()
                        app.disconnect()
                    }
                }
                Section {
                    LiveVoiceRow(host: yard.voice, provider: yard.voice.place.flatMap { $0.host == "local" ? nil : yard.hostLabel($0.host) })
                    if yard.voice.place != nil {
                        HStack {
                            Picker("Reading voice", selection: $readerVoice) {
                                ForEach(0..<VoiceController.hostVoices, id: \.self) { i in
                                    Text(i < 5 ? "Crew · female \(i + 1)" : "Crew · male \(i - 4)").tag(i)
                                }
                                Text("iPhone voice").tag(VoiceController.phoneVoice)
                            }
                            .pickerStyle(.menu)
                            .onChange(of: readerVoice) { _, picked in voice.readerVoice = picked }
                            Button("Listen", systemImage: "play.fill") { voice.sample() }
                                .labelStyle(.iconOnly)
                                .buttonStyle(.borderless)
                        }
                    }
                    VStack(alignment: .leading) {
                        LabeledContent("Speaking rate", value: rate.formatted(.number.precision(.fractionLength(1))) + "×")
                        Slider(value: $rate, in: 0.6...1.6, step: 0.1) { Text("Speaking rate") }
                            .onChange(of: rate) { _, r in voice.rate = Float(r) }
                    }
                } header: {
                    Text("Voice")
                } footer: {
                    Text(yard.voice.place == nil
                        ? "Pause to send a voice message. Only text reaches your host. Answer approvals on screen."
                        : "Pause to send a voice message. Your host listens and reads; the audio goes nowhere else. Answer approvals on screen.")
                }
                Section("Services") {
                    Button("Connectors", systemImage: "powerplug") {
                        app.openConnectors()
                    }
                }
                Section {
                    Toggle("Notify me", isOn: Binding(get: { app.notify }, set: { on in Task { on ? await app.turnOnAlerts() : await app.setNotify(false) } }))
                    if yard.pushAvailable && app.notify && !app.notificationsDenied {
                        Toggle("Background alerts", isOn: Binding(get: { app.backgroundAlerts }, set: { on in
                            Task { await app.setBackgroundAlerts(on) }
                        }))
                    }
                    if app.notify && !app.notificationsDenied {
                        Picker("Alerts show", selection: Binding(get: { app.alertDetail }, set: { app.alertDetail = $0 })) {
                            ForEach(AlertDetail.allCases) { Text($0.title).tag($0) }
                        }
                        .pickerStyle(.menu)
                        .disabled(app.backgroundAlerts && yard.link != .online)
                    }
                    if app.notificationsDenied, let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                        Link("Allow notifications in iPhone Settings", destination: url)
                    }
                } header: {
                    Text("Notifications")
                } footer: {
                    Text(note)
                }
                Section("About") {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                    LabeledContent("Build", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "")
                }
            }
            .crewList()
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", systemImage: "checkmark") { dismiss() }
                }
            }
            .task { await app.refreshNotificationPermission() }
            .task { await yard.voice.watch() }
            .onAppear {
                rate = Double(voice.rate)
                readerVoice = voice.readerVoice
            }
        }
    }

    private var note: String {
        guard app.notify, !app.notificationsDenied else { return "Hear when a mate or session needs you or has a reply." }
        let when = "You hear about approvals, questions and failures, and about replies to messages you sent from this phone or that took over a minute."
        guard yard.pushAvailable, app.backgroundAlerts else {
            return when + (yard.pushAvailable ? " Without background alerts, only while Crew is open." : " This host has no background alerts, so only while Crew is open.")
        }
        guard yard.pushRegistered else { return when + " Background alerts aren’t set up with Apple right now, so only while Crew is open." }
        switch app.alertDetail {
        case .nothing: return when + " Alerts say what happened, not where."
        case .names: return when + " Alerts carry the mate’s name or session title through Apple."
        case .preview: return when + " Alerts carry the reply or command through Apple. You can answer and approve from the Lock Screen after unlocking."
        }
    }
}

struct LiveVoiceRow: View {
    let host: HostVoice
    let provider: String?

    var body: some View {
        if let status = host.status, let live = status.live {
            VStack(alignment: .leading, spacing: 4) {
                LabeledContent("Live voice") {
                    if let progress = live.progress {
                        Text(progress.formatted(.percent.precision(.fractionLength(0))))
                            .monospacedDigit()
                    } else if live.installed {
                        Text(status.covered ? "In use" : "Off")
                            .foregroundStyle(status.covered ? Color.yardOk : .secondary)
                    } else {
                        Button("Download") { Task { await host.download() } }
                            .buttonStyle(.borderless)
                    }
                }
                Text(detail(status, live))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                if let error = live.error {
                    Text("Download failed: \(error)")
                        .font(.footnote)
                        .foregroundStyle(Color.yardBad)
                }
            }
            .accessibilityIdentifier("live-voice")
        }
    }

    private func detail(_ status: VoiceStatus, _ live: VoiceStatus.Live) -> String {
        if !status.covered { return "Doesn’t know this language yet, so this phone listens and reads." }
        if live.installed {
            let how = "Words appear as you speak, and answers are read as they are written."
            return provider.map { "\(how) From \($0)." } ?? how
        }
        return "Words appear as you speak, and answers are read in a natural voice. \(live.sizeMb) MB download on the host."
    }
}
