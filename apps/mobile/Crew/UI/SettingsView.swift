import SwiftUI

struct SettingsView: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @Environment(VoiceController.self) private var voice
    @Environment(\.dismiss) private var dismiss
    @State private var rate: Double = 1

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
                    VStack(alignment: .leading) {
                        LabeledContent("Speaking rate", value: rate.formatted(.number.precision(.fractionLength(1))) + "×")
                        Slider(value: $rate, in: 0.6...1.6, step: 0.1) { Text("Speaking rate") }
                            .onChange(of: rate) { _, r in voice.rate = Float(r) }
                    }
                } header: {
                    Text("Voice")
                } footer: {
                    Text("Pause to send a voice message. Only text reaches your host. Answer approvals on screen.")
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
            .onAppear { rate = Double(voice.rate) }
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
