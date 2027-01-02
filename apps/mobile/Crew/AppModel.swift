import SwiftUI
import Observation
import UserNotifications
import CryptoKit

@MainActor
@Observable
final class AppModel {
    static let shared = AppModel()

    private(set) var yard: Yard?
    private(set) var recent: [String] = UserDefaults.standard.stringArray(forKey: "hosts") ?? []
    var checking = false
    var connectError: String?
    var linkedAddress: String?
    var signIn: SignInRoute?
    private(set) var needsSignIn = false
    private var place = Place() {
        didSet {
            guard oldValue != place else { return }
            if place.root != nil { cancelPendingNotification() }
            if place.root != oldValue.root { slackPath = [] }
            if let id = place.session {
                yard?.open(id)
                clearAlerts(for: id)
            }
        }
    }
    var selection: FeedRoute? {
        get { place.root }
        set { if newValue != place.root { place = Place(root: newValue) } }
    }
    var taskPath: [TaskRoute] {
        get { place.tasks }
        set { place.tasks = newValue }
    }
    var steps: [Step] {
        get { (selection.map { [Step.detail($0)] } ?? []) + taskPath.map(Step.task) + slackPath.map(Step.thread) }
        set {
            guard case .detail(let root)? = newValue.first else { selection = nil; return }
            selection = root
            let tasks = newValue.compactMap { step -> TaskRoute? in if case .task(let task) = step { task } else { nil } }
            let threads = newValue.compactMap { step -> SlackRoute? in if case .thread(let thread) = step { thread } else { nil } }
            if taskPath != tasks { taskPath = tasks }
            if slackPath != threads { slackPath = threads }
        }
    }
    var selected: String? {
        get { place.session }
        set {
            if let newValue { place = Place(opening: newValue, from: yard?.chatOfTask(newValue)) }
            else if selected != nil { selection = nil }
        }
    }

    var awayReason: String? {
        yard?.away ?? (needsSignIn ? "Sign in to the host again." : nil)
    }

    func close(_ id: String) {
        guard selected == id else { return }
        if taskPath.isEmpty { selection = nil } else { taskPath.removeLast() }
    }
    var showNew = false
    var showSettings = false
    var showConnect = false
    var showConnectors = false
    var connectorPath: [String] = []
    var workspace: String?
    var slackPath: [SlackRoute] = []
    var slackDraft: String?
    var homeTab: HomeTab = .mates
    var agentForm: FormRoute?
    var automationForm: FormRoute?
    var workspaceTab = WorkspaceTab.terminal
    @ObservationIgnored var workspaceShot = ""
    let voice: VoiceController
    let demo: Bool
    let screen: String?

    private(set) var notificationsDenied = false
    private(set) var pendingNotification: String?
    private(set) var notificationOpen = 0
    @ObservationIgnored private var notificationTimeout: Task<Void, Never>?
    @ObservationIgnored private var pushToken: String?

    nonisolated static func sessionHash(_ id: String) -> String {
        Data(SHA256.hash(data: Data(id.utf8))).base64EncodedString()
    }

    private var notifyKey: String { "notify." + (yard?.host.absoluteString ?? "") }
    var notify: Bool {
        get { access(keyPath: \.notify); return UserDefaults.standard.bool(forKey: notifyKey) }
        set { withMutation(keyPath: \.notify) { UserDefaults.standard.set(newValue, forKey: notifyKey) } }
    }

    private var pushKey: String { "backgroundAlerts." + (yard?.host.absoluteString ?? "") }
    var backgroundAlerts: Bool {
        get { access(keyPath: \.backgroundAlerts); return UserDefaults.standard.bool(forKey: pushKey) }
        set { withMutation(keyPath: \.backgroundAlerts) { UserDefaults.standard.set(newValue, forKey: pushKey) } }
    }

    private var detailKey: String { "alertDetail." + (yard?.host.absoluteString ?? "") }
    private var hideNamesKey: String { "hideAlertNames." + (yard?.host.absoluteString ?? "") }
    var alertDetail: AlertDetail {
        get {
            access(keyPath: \.alertDetail)
            let defaults = UserDefaults.standard
            return defaults.string(forKey: detailKey).flatMap { AlertDetail(rawValue: $0) } ?? (defaults.bool(forKey: hideNamesKey) ? .nothing : .names)
        }
        set {
            withMutation(keyPath: \.alertDetail) { UserDefaults.standard.set(newValue.rawValue, forKey: detailKey) }
            if let pushToken, notify, backgroundAlerts { yard?.registerPush(pushToken, detail: newValue) }
        }
    }

    static func migrateLocalAlerts(_ defaults: UserDefaults) {
        defer { defaults.removeObject(forKey: "notify") }
        guard defaults.bool(forKey: "notify"), let saved = defaults.string(forKey: "selectedHost"),
              let url = HostAddress.parse(saved) else { return }
        let key = "notify." + url.absoluteString
        if defaults.object(forKey: key) == nil { defaults.set(true, forKey: key) }
    }

    @ObservationIgnored private var firstConnect: Task<Void, Never>?
    @ObservationIgnored var active = true
    @ObservationIgnored private var leftAt: Date?
    @ObservationIgnored private var network: NetworkWatch?

    init(arguments: [String] = ProcessInfo.processInfo.arguments) {
        demo = arguments.contains("-demo")
        screen = arguments.firstIndex(of: "-screen").flatMap { arguments.indices.contains($0 + 1) ? arguments[$0 + 1] : nil }
        voice = VoiceController(demo: demo)
        if demo {
            startDemo()
        } else {
            Self.migrateLocalAlerts(.standard)
            network = NetworkWatch { [weak self] in
                guard let self, self.active else { return }
                self.yard?.networkChanged()
            }
            if let saved = UserDefaults.standard.string(forKey: "selectedHost"), let url = HostAddress.parse(saved) {
                open(url, saving: false)
            }
        }
    }

    func connect(_ address: String) async {
        guard let url = HostAddress.parse(address) else {
            connectError = "Enter the host's HTTPS address, like https://yard.example.ts.net, without a path or login."
            return
        }
        connectError = nil
        checking = true
        defer { checking = false }
        do {
            let saved = HostLogin.cookies(for: url)
            let check = try await HealthCheck.run(url, cookies: saved)
            switch check.answer {
            case .crew:
                if check.cookies != saved { HostLogin.save(check.cookies, for: url) }
                open(url, saving: true)
            case .signIn: signIn = SignInRoute(host: url)
            case .passwordPrompt:
                connectError = "This host asks for its password in a browser prompt, which the app can't answer. Put a sign-in page or a private network in front of it."
            }
        } catch {
            connectError = "Couldn't reach Crew there. Check the address and that the host is running. A private host also needs its network on this phone, such as Tailscale."
        }
    }

    func signedIn(_ host: URL, cookies: [LoginCookie]) {
        HostLogin.save(cookies, for: host)
        signIn = nil
        if let yard, yard.host == host, showConnect == false { yard.refresh() } else { open(host, saving: true) }
    }

    private func open(_ url: URL, saving: Bool) {
        cancelPendingNotification()
        yard?.stop()
        voice.turnOff()
        selection = nil
        homeTab = .mates
        needsSignIn = false
        let transport = WebSocketTransport(host: url)
        transport.onSignIn = { [weak self, weak transport] needed in
            guard let self, transport != nil, self.yard?.host == url else { return }
            self.needsSignIn = needed
        }
        let yard = Yard(host: url, transport: transport, cache: DiskCache(host: url), eventPause: .milliseconds(50))
        yard.deviceName = UIDevice.current.name
        yard.onConnected = { [weak self, weak yard] in
            guard let self, let yard, self.yard === yard else { return }
            self.firstConnect?.cancel()
            self.remember(url)
            Task { await yard.voice.refresh(force: true) }
            if self.pendingNotification != nil, yard.light { Task { await yard.loadArchived() } }
            if yard.pushAvailable {
                Task { await self.refreshNotificationPermission() }
            }
            self.showConnect = false
        }
        yard.onSessionsChanged = { [weak self] in self?.openPendingNotification() }
        yard.onAttention = { [weak self] session in self?.attention(session) }
        self.yard = yard
        voice.host = yard.voice
        yard.start()
        guard saving else { return }
        firstConnect?.cancel()
        firstConnect = Task { [weak self, weak yard] in
            try? await Task.sleep(for: .seconds(20))
            guard let self, let yard, !Task.isCancelled, self.yard === yard, !yard.met else { return }
            yard.stop()
            self.yard = nil
            self.connectError = "The host answered, but sessions didn't connect. Check that YARD_ALLOW_ORIGIN lists \(url.absoluteString) and that your proxy passes WebSockets."
        }
    }

    private func remember(_ url: URL) {
        let value = url.absoluteString
        recent = Array(([value] + recent.filter { $0 != value }).prefix(8))
        UserDefaults.standard.set(recent, forKey: "hosts")
        UserDefaults.standard.set(value, forKey: "selectedHost")
    }

    func forget(_ value: String) {
        UserDefaults.standard.removeObject(forKey: "notify." + value)
        UserDefaults.standard.removeObject(forKey: "backgroundAlerts." + value)
        UserDefaults.standard.removeObject(forKey: "hideAlertNames." + value)
        HostLogin.forget(value)
        UserDefaults.standard.removeObject(forKey: "alertDetail." + value)
        MarkdownCache.clear()
        if value == yard?.host.absoluteString {
            disconnect()
            showConnect = false
        } else if let url = URL(string: value) { DiskCache(host: url).clear() }
        if UserDefaults.standard.string(forKey: "selectedHost") == value { UserDefaults.standard.removeObject(forKey: "selectedHost") }
        recent.removeAll { $0 == value }
        UserDefaults.standard.set(recent, forKey: "hosts")
    }

    func disconnect() {
        needsSignIn = false
        voice.turnOff()
        cancelPendingNotification()
        pushToken = nil
        if UIApplication.shared.isRegisteredForRemoteNotifications {
            UIApplication.shared.unregisterForRemoteNotifications()
        }
        yard?.stop(forgetting: true)
        MarkdownCache.clear()
        yard = nil
        voice.host = nil
        selection = nil
        homeTab = .mates
        UserDefaults.standard.removeObject(forKey: "selectedHost")
    }

    func newFromHome() {
        switch homeTab {
        case .mates: agentForm = FormRoute(host: "local", id: "new")
        case .sessions: showNew = true
        case .automations: automationForm = FormRoute(host: "local", id: "new")
        }
    }

    func openConnectors(_ service: String? = nil) {
        connectorPath = service.map { [$0] } ?? []
        guard showSettings else { showConnectors = true; return }
        showSettings = false
        Task {
            try? await Task.sleep(for: .milliseconds(450))
            showConnectors = true
        }
    }

    func startDemo() {
        voice.turnOff()
        cancelPendingNotification()
        yard?.stop()
        selection = nil
        homeTab = .mates
        let transport = DemoTransport()
        let yard = Yard(host: URL(string: "https://demo.crew.local")!, transport: transport, demo: true)
        self.yard = yard
        voice.host = yard.voice
        yard.onSessionsChanged = { [weak self] in self?.openPendingNotification() }
        yard.start()
        guard let screen else { return }
        if screen.hasPrefix("session:") || screen.hasPrefix("voice:") || screen.hasPrefix("artifact:") {
            if let segment = screen.split(separator: ":", maxSplits: 2).dropFirst().first {
                let id = String(segment)
                yard.onConnected = { [weak self] in self?.selected = id }
            }
        }
        if screen.hasPrefix("slack") {
            let parts = screen.split(separator: ":", maxSplits: 1).dropFirst().first.map { $0.split(separator: "/").map(String.init) } ?? []
            if screen.hasPrefix("slack@") { slackDraft = "Can you check the release notes @" }
            yard.onConnected = { [weak self] in
                if parts.count >= 2 { self?.selection = .slack(team: parts[0], channel: parts[1]) }
                if parts.count >= 3 { self?.slackPath.append(.thread(team: parts[0], channel: parts[1], ts: transport.slack.moved(parts[2]))) }
            }
        }
        let arg = screen.split(separator: ":", maxSplits: 1).dropFirst().first.map(String.init) ?? ""
        if screen.hasPrefix("automation") { homeTab = .automations }
        if screen == "sessions" || screen == "sessions-new" { homeTab = .sessions }
        if screen == "sessions-new" { newFromHome() }
        if screen.hasPrefix("connectors") { yard.onConnected = { [weak self] in self?.openConnectors(arg.isEmpty ? nil : arg) } }
        if screen.hasPrefix("agent-edit:") { yard.onConnected = { [weak self] in self?.agentForm = FormRoute(host: "local", id: arg) } }
        if screen.hasPrefix("automation-edit:") { yard.onConnected = { [weak self] in self?.automationForm = FormRoute(host: "local", id: arg) } }
        if screen.hasPrefix("agent-start:") { selection = .agent(arg) }
        if screen.hasPrefix("work:") {
            let parts = screen.split(separator: ":").map(String.init)
            let id = parts.count > 1 ? parts[1] : "d1"
            workspaceShot = parts.count > 2 ? parts[2] : ""
            workspaceTab = WorkspaceTab(rawValue: workspaceShot) ?? .terminal
            yard.onConnected = { [weak self] in
                self?.selected = id
                Task { @MainActor [weak self] in
                    try? await Task.sleep(for: .seconds(0.8))
                    self?.workspace = id
                }
            }
        }
        if screen == "new" { showNew = true }
        if screen == "settings" { showSettings = true }
        if screen.hasPrefix("voice:") { voice.demo(.listening, heard: "Ship it once the tests pass, and tell me what changed") }
        if screen == "connect" { self.yard = nil }
    }

    func scene(_ phase: ScenePhase) {
        active = phase == .active
        switch phase {
        case .active:
            yard?.wake()
            if let leftAt, Date.now.timeIntervalSince(leftAt) > 15 { yard?.refresh() } else { yard?.resume() }
            leftAt = nil
            if let selected { clearAlerts(for: selected) }
            if notify { Task { await refreshNotificationPermission() } }
        case .background:
            leftAt = .now
            yard?.saveNow()
            yard?.sleep()
            voice.turnOff()
        default: break
        }
    }

    func setNotify(_ on: Bool) async {
        guard on else {
            notify = false
            backgroundAlerts = false
            disablePush()
            return
        }
        let requestedFor = yard
        let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        guard requestedFor === yard else { return }
        notify = granted
        await refreshNotificationPermission()
    }

    func turnOnAlerts() async {
        await setNotify(true)
        if notify, yard?.pushAvailable == true { await setBackgroundAlerts(true) }
    }

    func setBackgroundAlerts(_ on: Bool) async {
        backgroundAlerts = on && notify && yard?.pushAvailable == true
        if backgroundAlerts { await refreshNotificationPermission() }
        else { disablePush() }
    }

    func refreshNotificationPermission() async {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        notificationsDenied = settings.authorizationStatus == .denied
        guard let yard, yard.pushAvailable, !yard.demo else { return }
        guard notify, backgroundAlerts, settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else {
            disablePush()
            return
        }
        if let pushToken { yard.registerPush(pushToken, detail: alertDetail) }
        UIApplication.shared.registerForRemoteNotifications()
    }

    private func disablePush() {
        pushToken = nil
        yard?.registerPush(nil)
        if UIApplication.shared.isRegisteredForRemoteNotifications {
            UIApplication.shared.unregisterForRemoteNotifications()
        }
    }

    func registeredForPush(_ token: Data) {
        guard notify, backgroundAlerts, !notificationsDenied, yard?.pushAvailable == true else { return }
        pushToken = token.map { String(format: "%02x", $0) }.joined()
        yard?.registerPush(pushToken, detail: alertDetail)
    }

    func pushFailed() {
        guard notify, backgroundAlerts, yard?.pushAvailable == true else { return }
        pushToken = nil
        yard?.registerPush(nil)
        yard?.problem = "Couldn’t register for Apple notifications. Crew will retry when you reconnect."
    }

    func shouldPresent(_ info: [AnyHashable: Any]) -> Bool {
        guard notify, !notificationsDenied, let yard else { return false }
        let reading = active && !showSettings && !showNew && workspace == nil && !showConnect && !showConnectors
        if let id = info["registration"] as? String {
            guard backgroundAlerts, id == yard.pushID, let hash = info["sessionHash"] as? String else { return false }
            return !reading || selected.map(Self.sessionHash) != hash
        }
        return info["host"] as? String == yard.host.absoluteString && (!reading || selected != info["sessionId"] as? String)
    }

    private func attention(_ session: SessionMeta) {
        guard let yard, !(backgroundAlerts && yard.pushRegistered),
              shouldPresent(["host": yard.host.absoluteString, "sessionId": session.id]) else { return }
        guard let label = AlertText.label(session) else { return }
        let content = UNMutableNotificationContent()
        let name = yard.agentOf(session)?.name ?? session.displayTitle
        content.title = alertDetail == .nothing ? "Crew" : String(name.prefix(70))
        content.body = label
        if alertDetail == .preview, session.status == .idle, let said = session.lastMessage, !said.isEmpty { content.body = String(said.prefix(400)) }
        if session.status == .idle || session.status == .error { content.categoryIdentifier = AlertAction.replyCategory }
        content.threadIdentifier = yard.pushID + ":" + Self.sessionHash(session.id)
        content.sound = .default
        content.userInfo = ["host": yard.host.absoluteString, "sessionId": session.id]
        let request = UNNotificationRequest(identifier: yard.host.absoluteString + "/" + session.id, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { [weak self] error in
            guard error != nil else { return }
            Task { @MainActor in self?.yard?.problem = "Couldn’t deliver an alert. Check Notifications in iPhone Settings." }
        }
    }

    private func clearAlerts(for id: String) {
        guard let yard, !yard.demo else { return }
        let hash = Self.sessionHash(id)
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { delivered in
            let read = delivered.filter {
                let info = $0.request.content.userInfo
                return info["sessionHash"] as? String == hash || info["sessionId"] as? String == id
            }
            if !read.isEmpty { center.removeDeliveredNotifications(withIdentifiers: read.map(\.request.identifier)) }
        }
    }

    private func alertHash(_ info: [AnyHashable: Any]) -> String? {
        guard let yard else { return nil }
        if let registration = info["registration"] as? String {
            guard registration == yard.pushID, let hash = info["sessionHash"] as? String, Data(base64Encoded: hash)?.count == 32 else { return nil }
            return hash
        }
        guard info["host"] as? String == yard.host.absoluteString else { return nil }
        return (info["sessionId"] as? String).map(Self.sessionHash)
    }

    private func session(hashed hash: String) -> SessionMeta? { yard?.sessions.values.first { Self.sessionHash($0.id) == hash } }

    func act(_ action: AlertAction, on info: [AnyHashable: Any]) async {
        guard let yard, let hash = alertHash(info) else {
            return tell(action.failure, "This alert is from another host. Connect to it to answer.", info)
        }
        if !active { yard.refresh() }
        guard await yard.settled(within: 15) else { return tell(action.failure, "Crew couldn’t reach your host.", info) }
        if session(hashed: hash) == nil { await yard.loadArchived() }
        for _ in 0..<20 where session(hashed: hash) == nil { try? await Task.sleep(for: .milliseconds(200)) }
        guard let session = session(hashed: hash) else { return tell(action.failure, "The conversation is not on this host any more.", info) }
        let refusal: AlertRefusal?
        switch action {
        case .reply(let text): refusal = await yard.reply(to: session.id, text: text)
        case .decide(let decision, let request, let seal): refusal = await yard.decide(session.id, requestId: request, seal: seal, decision)
        }
        if let refusal { tell(refusal.unsure ? "Not confirmed" : action.failure, refusal.text, info) }
    }

    private func tell(_ title: String, _ body: String, _ info: [AnyHashable: Any]) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.userInfo = info
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }

    func openFromNotification(_ info: [AnyHashable: Any]) {
        guard let yard, let hash = alertHash(info) else { return }
        cancelPendingNotification()
        showNew = false
        showSettings = false
        showConnect = false
        showConnectors = false
        automationForm = nil
        agentForm = nil
        workspace = nil
        pendingNotification = hash
        openPendingNotification()
        guard pendingNotification != nil else { return }
        selection = nil
        yard.resume()
        if yard.light, yard.link == .online { Task { await yard.loadArchived() } }
        notificationTimeout = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(20)) } catch { return }
            guard let self, self.pendingNotification == hash else { return }
            self.cancelPendingNotification()
            self.yard?.problem = "Couldn’t find this conversation. Check that its host is connected."
        }
    }

    func cancelPendingNotification() {
        notificationTimeout?.cancel()
        notificationTimeout = nil
        pendingNotification = nil
    }

    private func openPendingNotification() {
        guard let hash = pendingNotification, let yard, let session = session(hashed: hash) else { return }
        cancelPendingNotification()
        if session.automation != nil { homeTab = .automations }
        else if session.agent != nil || yard.agentOf(session) != nil { homeTab = .mates }
        else { homeTab = .sessions }
        notificationOpen += 1
        selected = session.id
        yard.resume()
    }
}

enum Step: Hashable {
    case detail(FeedRoute)
    case task(TaskRoute)
    case thread(SlackRoute)
}
