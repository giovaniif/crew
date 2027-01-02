import Foundation
import Observation

@MainActor
@Observable
final class Yard {
    enum Link: Equatable {
        case connecting
        case online
        case offline(String)
    }

    let host: URL
    let demo: Bool
    private(set) var link: Link = .connecting { didSet { watchLink() } }
    private(set) var away: String?
    private(set) var ready = false
    private(set) var met = false
    private(set) var light = false
    private var archivedCounts: [String: Int] = [:]
    var archivedCount: Int { archivedCounts.values.reduce(0, +) }
    private(set) var archivedLoaded = false
    private(set) var archivedFailed = false
    private(set) var pushAvailable = false
    private(set) var pushRegistered = false
    var pushID: String {
        let key = "pushID." + host.absoluteString
        if let id = UserDefaults.standard.string(forKey: key) { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: key)
        return id
    }

    private func registration(_ token: String?, _ detail: AlertDetail = .nothing) -> JSON {
        ["op": "mobile.push", "registration": .string(pushID), "token": JSON(token),
         "showNames": .bool(token != nil && detail != .nothing), "showText": .bool(token != nil && detail == .preview)]
    }

    func registerPush(_ token: String?, detail: AlertDetail = .nothing) {
        guard !demo, pushAvailable, link == .online else { return }
        send(registration(token, detail))
    }

    private(set) var sessions: [String: SessionMeta] = [:] { didSet { listsAt &+= 1 } }
    private(set) var conversations: [String: Conversation] = [:]
    private(set) var answered = Set<String>()
    var threads: [String: ThreadState] { conversations.mapValues(\.state) }
    private(set) var models: [String: Models] = [:]
    private(set) var hosts: [HostEntry] = []
    private(set) var agents: [AgentInfo] = [] {
        didSet {
            listsAt &+= 1
            agentByID = Dictionary(agents.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            agentByChat = Dictionary(agents.flatMap { a in ([a.chat].compactMap { $0 } + a.previous).map { ($0, a.id) } }, uniquingKeysWith: { first, _ in first })
        }
    }
    @ObservationIgnored private(set) var agentByID: [String: AgentInfo] = [:]
    @ObservationIgnored private(set) var agentByChat: [String: String] = [:]
    private(set) var automations: [String: [Automation]] = [:]
    private(set) var hostName = ""
    private(set) var workspace: [String: String] = [:]
    private(set) var home: [String: String] = [:]
    private(set) var dirs: [String: DirListing] = [:]
    var slack = SlackState() { didSet { if slack.agentBySession != oldValue.agentBySession { listsAt &+= 1 } } }
    let connectors = ConnectorStore()
    let work = WorkspaceStore()
    let voice = HostVoice()
    var returned: [String: String] = [:]
    var problem: String?
    var drafts: [String: String] = [:]
    @ObservationIgnored var deviceName = "iPhone"

    @ObservationIgnored private let transport: YardTransport
    @ObservationIgnored private var opened = Set<String>()
    @ObservationIgnored private var viewing: [String: Int] = [:]
    @ObservationIgnored private var waiting: [String: CheckedContinuation<JSON, Never>] = [:]
    @ObservationIgnored private var nextRef = 0
    @ObservationIgnored private var retry: Task<Void, Never>?
    @ObservationIgnored private var failures = 0
    @ObservationIgnored private var started = false
    @ObservationIgnored private let patience: Duration
    @ObservationIgnored private var awayTimer: Task<Void, Never>?
    @ObservationIgnored private var asleep = false
    @ObservationIgnored private var lastProblem: String?
    @ObservationIgnored private let cache: YardCache?
    @ObservationIgnored private let eventPause: Duration?
    @ObservationIgnored private var heldEvents: [(id: String, event: JSON, seq: Int)] = []
    @ObservationIgnored private var eventTimer: Task<Void, Never>?
    @ObservationIgnored private var lastSnapshot: JSON = .null
    @ObservationIgnored private var rawSessions: [String: JSON] = [:]
    @ObservationIgnored private var unsaved = Set<String>()
    @ObservationIgnored private var homeUnsaved = false
    @ObservationIgnored private var saveTimer: Task<Void, Never>?
    @ObservationIgnored private var listsAt = 0
    @ObservationIgnored private var lists: (at: Int, home: HomeLists)?
    @ObservationIgnored private var connection = 0
    @ObservationIgnored private var busySince: [String: Date] = [:]
    @ObservationIgnored private var asked = Set<String>()
    @ObservationIgnored private var currentHosts = Set<String>()
    @ObservationIgnored private var metHosts = Set<String>()
    @ObservationIgnored private var doubtful = Set<String>()
    @ObservationIgnored private var savedOutgoing: JSON = [:]
    @ObservationIgnored var onSessionsChanged: (() -> Void)?
    @ObservationIgnored var onConnected: (() -> Void)?
    @ObservationIgnored var onAttention: ((SessionMeta) -> Void)?

    init(host: URL, transport: YardTransport, demo: Bool = false, cache: YardCache? = nil, eventPause: Duration? = nil, patience: Duration = .seconds(4)) {
        self.host = host
        self.transport = transport
        self.demo = demo
        self.cache = cache
        self.eventPause = eventPause
        self.patience = patience
        transport.onMessage = { [weak self] in self?.receive($0) }
        transport.onClosed = { [weak self] in self?.closed($0) }
        connectors.send = { [weak self] in self?.send($0) }
        connectors.onConnected = { [weak self] in self?.answerAsks(on: $0, $1) }
        voice.send = { [weak self] in self?.send($0) }
        voice.ask = { [weak self] in await self?.ask($0, timeout: 10) ?? .null }
        voice.others = { [weak self] in self?.hosts.filter(\.connected).map(\.id) ?? [] }
    }

    func start() {
        guard !started else { return }
        started = true
        link = .connecting
        restore()
        transport.start()
    }

    private func watchLink() {
        switch link {
        case .online:
            stopWaiting()
        case .connecting:
            waitForLink()
        case .offline(let why):
            lastProblem = why
            if away != nil { away = why } else { waitForLink() }
        }
    }

    private func waitForLink() {
        guard started, !asleep, away == nil, awayTimer == nil else { return }
        awayTimer = Task { [weak self, patience = self.patience] in
            try? await Task.sleep(for: patience)
            guard let self, !Task.isCancelled else { return }
            self.awayTimer = nil
            self.away = self.lastProblem ?? "Can’t reach the host yet."
        }
    }

    private func stopWaiting() {
        awayTimer?.cancel()
        awayTimer = nil
        away = nil
        lastProblem = nil
    }

    func sleep() {
        asleep = true
        stopWaiting()
    }

    func wake() {
        asleep = false
        if link != .online { waitForLink() }
    }

    private func restore() {
        guard !ready, let saved = cache?.read("home"), saved["op"].string == "snapshot" else { return }
        take(snapshot: saved)
        ready = true
        savedOutgoing = cache?.read("outgoing") ?? [:]
        for (id, messages) in savedOutgoing.object ?? [:] { conversation(id).outgoing = messages.list.compactMap(Outgoing.init(saved:)) }
    }

    private func saveOutgoing(_ cache: YardCache) {
        let all = conversations.mapValues { $0.outgoing.compactMap(\.saving) }.filter { !$0.value.isEmpty }
        let now = JSON.object(all.mapValues(JSON.array))
        guard now != savedOutgoing else { return }
        savedOutgoing = now
        cache.write("outgoing", now)
    }

    func saveNow() {
        saveTimer?.cancel()
        saveTimer = nil
        guard let cache else { return }
        if homeUnsaved, var home = lastSnapshot.object {
            home["sessions"] = .array(sessions.keys.compactMap { rawSessions[$0] })
            cache.write("home", .object(home))
        }
        homeUnsaved = false
        for id in unsaved { if let thread = conversations[id]?.forSaving() { cache.write("thread " + id, thread) } }
        unsaved.removeAll()
        saveOutgoing(cache)
    }

    private func saveSoon() {
        guard cache != nil, saveTimer == nil else { return }
        saveTimer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            self?.saveNow()
        }
    }

    func stop(forgetting: Bool = false) {
        if forgetting {
            saveTimer?.cancel()
            cache?.clear()
        } else {
            saveNow()
        }
        eventTimer?.cancel()
        eventTimer = nil
        heldEvents.removeAll()
        started = false
        stopWaiting()
        retry?.cancel()
        if pushAvailable && !demo && link == .online {
            transport.finish(with: registration(nil))
        } else {
            transport.stop()
        }
        failAll()
    }

    func resume() {
        guard started else { return }
        switch link {
        case .online: transport.probe()
        case .offline: refresh()
        case .connecting: break
        }
    }

    func networkChanged() {
        guard started else { return }
        if link == .online { transport.probe(within: 3) } else { refresh() }
    }

    static func retryDelay(after failures: Int) -> Double {
        failures <= 1 ? 0.25 : min(10, 1.5 * Double(failures - 1))
    }

    func refresh() {
        guard started else { return }
        retry?.cancel()
        failures = 0
        failAll()
        connectors.closed()
        link = .connecting
        transport.start()
    }

    private func closed(_ reason: String?) {
        failAll()
        link = .offline(reason ?? "Disconnected.")
        flushEvents()
        letGo()
        connectors.closed()
        voice.lost()
        guard started else { return }
        failures += 1
        let delay = Self.retryDelay(after: failures)
        retry?.cancel()
        retry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard let self, !Task.isCancelled, self.started else { return }
            self.link = .connecting
            self.transport.start()
        }
    }

    private func letGo(of host: String? = nil) {
        answered.removeAll()
        for (id, conversation) in conversations where host == nil || sessions[id]?.host == host {
            opened.remove(id)
            conversation.state.pause()
            conversation.releaseApprovals()
            conversation.loadingEarlier = false
            conversation.asking = false
        }
        if host == nil { opened.removeAll() }
    }

    func send(_ msg: JSON) { transport.send(msg) }

    func ask(_ msg: JSON, timeout: Double = 30) async -> JSON {
        guard case .online = link else { return ["op": "error", "message": "Not connected to the host."] }
        nextRef += 1
        let ref = "m\(nextRef)"
        var body = msg.object ?? [:]
        body["ref"] = .string(ref)
        transport.send(.object(body))
        let timer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(timeout))
            self?.reply(ref, ["op": "error", "late": true, "message": "The host did not answer in time."])
        }
        let answer = await withCheckedContinuation { waiting[ref] = $0 }
        timer.cancel()
        return answer
    }

    private func reply(_ ref: String, _ msg: JSON) {
        waiting.removeValue(forKey: ref)?.resume(returning: msg)
    }

    private func failAll() {
        let all = waiting
        waiting.removeAll()
        for (_, c) in all { c.resume(returning: ["op": "error", "late": true, "message": "The connection to the host dropped. Try again."]) }
    }

    private func checkAttention(_ current: SessionMeta, previous: SessionMeta?) {
        guard let previous else { return }
        if current.isBusy, !previous.isBusy { busySince[current.id] = .now }
        defer { if !current.isBusy { busySince.removeValue(forKey: current.id) } }
        let ended = current.turnEndedAt.map { $0 > (previous.turnEndedAt ?? 0) } ?? false
        switch current.status {
        case .needsApproval, .error:
            if previous.status != current.status || ended { onAttention?(current) }
        case .idle:
            if previous.isBusy || ended, worthTelling(current) { onAttention?(current) }
        case .running, .queued: break
        }
    }

    private func worthTelling(_ session: SessionMeta) -> Bool {
        if session.lastTurn == "failed" || asked.contains(session.id) { return true }
        if session.automation != nil || slack.agentBySession[session.id] != nil { return false }
        return busySince[session.id].map { Date.now.timeIntervalSince($0) >= 60 } ?? true
    }

    private func receive(_ msg: JSON) {
        if let ref = msg["ref"].string, waiting[ref] != nil {
            reply(ref, msg)
            if msg["op"].string != "created" { return }
        }
        if msg["op"].string == "event" { hear(msg); return }
        flushEvents()
        if work.take(msg) || connectors.take(msg) || voice.take(msg) { return }
        switch msg["op"].text {
        case "mobile.push":
            pushRegistered = msg["enabled"].bool == true
        case "snapshot":
            let previous = met ? sessions : [:]
            link = .online
            failures = 0
            connection += 1
            letGo()
            take(snapshot: msg)
            homeUnsaved = true
            saveSoon()
            ready = true
            met = true
            for s in sessions.values { checkAttention(s, previous: previous[s.id]) }
            matchQueued()
            for id in viewing.keys { open(id) }
            if msg["mobile"].object != nil { send(["op": "mobile.connected", "device": .string(deviceName)]) }
            sendWaiting()
            prefetch()
            if !doubtful.isEmpty { Task { await loadArchived() } }
            onConnected?()
            onSessionsChanged?()
        case "host.snapshot":
            guard let hostId = msg["hostId"].string else { return }
            let archived = msg["light"]["archived"].int
            if archived == nil { currentHosts.remove(hostId) } else { currentHosts.insert(hostId) }
            archivedCounts[hostId] = archived ?? 0
            if (archived ?? 0) > 0 { archivedLoaded = false; archivedFailed = false }
            var next = sessions.filter { $0.value.host != hostId || (archived ?? 0) > 0 && viewing[$0.key] != nil }
            let kept = Set(next.filter { $0.value.host == hostId }.keys)
            for var s in msg["sessions"].list.compactMap(SessionMeta.init) {
                if s.host == "local" { s.host = hostId }
                next[s.id] = s
            }
            let previous = metHosts.insert(hostId).inserted ? [:] : sessions
            doubtful.formUnion(kept.subtracting(msg["sessions"].list.compactMap { $0["id"].string }))
            sessions = next
            remember(msg["sessions"].list, host: hostId)
            for s in next.values { checkAttention(s, previous: previous[s.id]) }
            models[hostId] = parseModels(msg["models"])
            automations[hostId] = msg["automations"].list.compactMap(Automation.init)
            home[hostId] = msg["home"].text
            workspace[hostId] = msg["workspace"].string.flatMap { $0.isEmpty ? nil : $0 } ?? msg["home"].text
            slack.hostSnapshot(hostId, msg, hosts: hosts.map(\.id))
            letGo(of: hostId)
            matchQueued()
            for id in viewing.keys where sessions[id]?.host == hostId { open(id) }
            sendWaiting()
            if !doubtful.isEmpty { Task { await loadArchived() } }
            onSessionsChanged?()
        case "hosts":
            hosts = msg["hosts"].list.compactMap(HostEntry.init)
            for host in hosts where !host.connected { voice.lost(host: host.id) }
            if voice.place == nil { Task { await voice.refresh() } }
            let known = Set(["local"] + hosts.map(\.id))
            sessions = sessions.filter { known.contains($0.value.host) }
            archivedCounts = archivedCounts.filter { known.contains($0.key) }
            slack.settle(hosts: hosts.map(\.id))
            automations = automations.filter { known.contains($0.key) }
            sendWaiting()
        case "host.down":
            voice.lost(host: msg["hostId"].string)
        case "agents":
            if msg["hostId"].isNull { agents = msg["agents"].list.compactMap(AgentInfo.init) }
        case "automations":
            automations[msg["hostId"].string ?? "local"] = msg["automations"].list.compactMap(Automation.init)
        case "session":
            guard var s = SessionMeta(msg["session"]) else { return }
            if let h = msg["hostId"].string, s.host == "local" { s.host = h }
            let before = sessions.updateValue(s, forKey: s.id)
            remember([msg["session"]], host: s.host)
            matchQueued(s)
            if light, before?.archived == false, s.archived { archivedCounts[s.host, default: 0] += 1 }
            checkAttention(s, previous: before)
            if before == nil, viewing[s.id] != nil { open(s.id) }
            onSessionsChanged?()
        case "session.deleted":
            guard let id = msg["sessionId"].string else { return }
            sessions.removeValue(forKey: id)
            rawSessions.removeValue(forKey: id)
            conversations.removeValue(forKey: id)
            opened.remove(id)
            homeUnsaved = true
            saveSoon()
            work.forget(id)
        case "models":
            models[msg["hostId"].string ?? "local"] = parseModels(msg["models"])
        case "history":
            take(history: msg)
        case "session.took":
            for conversation in conversations.values where !conversation.outgoing.isEmpty { conversation.took(msg["ref"].text) }
        case "queue.returned":
            guard let id = msg["sessionId"].string else { return }
            let text = msg["text"].text
            if !text.isEmpty { returned[id] = [returned[id], text].compactMap { $0 }.joined(separator: "\n") }
        case "fs.dirs":
            let listing = DirListing(msg)
            dirs[DirListing.key(listing.host, listing.path)] = listing
        case "error":
            let what = msg["for"].text
            if what == "mobile.push" { pushRegistered = false }
            if what == "session.open" {
                for (id, conversation) in conversations where conversation.loadingEarlier || conversation.asking {
                    conversation.loadingEarlier = false
                    conversation.asking = false
                    opened.remove(id)
                }
            }
            if what == "session.approve" {
                answered.removeAll()
                for conversation in conversations.values { conversation.releaseApprovals() }
            }
            if what == "session.send" {
                let known = msg["ref"].string.map { ref in conversations.values.contains { $0.fail(ref) } } ?? false
                if !known { for conversation in conversations.values { conversation.failSent() } }
            }
            if ["engines.status", "session.procs", "mobile.connected", "slack.inbox.read", "skills.list"].contains(what) { return }
            problem = msg["message"].string ?? "The host refused that."
        case let op where op.hasPrefix("slack"):
            slack.receive(msg, hosts: hosts.map(\.id))
        default:
            break
        }
    }

    private func take(snapshot msg: JSON) {
        pushAvailable = msg["mobile"]["push"].bool == true
        if !pushAvailable { pushRegistered = false }
        light = msg["light"].object != nil
        let remote = Set(msg["hosts"].list.compactMap { $0["id"].string })
        archivedCounts = archivedCounts.filter { remote.contains($0.key) }
        archivedCounts["local"] = msg["light"]["archived"].int ?? 0
        if light { currentHosts.insert("local") } else { currentHosts.remove("local") }
        var next = sessions.filter { id, s in
            s.host == "local" ? light && viewing[id] != nil : remote.contains(s.host)
        }
        doubtful = Set(next.filter { $0.value.host == "local" }.keys).subtracting(msg["sessions"].list.compactMap { $0["id"].string })
        for s in msg["sessions"].list.compactMap(SessionMeta.init) { next[s.id] = s }
        sessions = next
        archivedLoaded = false
        archivedFailed = false
        lastSnapshot = msg
        rawSessions = rawSessions.filter { next[$0.key]?.host != "local" && next[$0.key] != nil }
        remember(msg["sessions"].list, host: nil)
        hosts = msg["hosts"].list.compactMap(HostEntry.init)
        agents = msg["agents"].list.compactMap(AgentInfo.init)
        automations["local"] = msg["automations"].list.compactMap(Automation.init)
        models["local"] = parseModels(msg["models"])
        hostName = msg["hostName"].text
        home["local"] = msg["home"].text
        workspace["local"] = msg["workspace"].string.flatMap { $0.isEmpty ? nil : $0 } ?? msg["home"].text
        slack.snapshot(msg, hosts: hosts.map(\.id))
    }

    private func remember(_ raw: [JSON], host: String?) {
        guard cache != nil else { return }
        for session in raw {
            guard let id = session["id"].string, var fields = session.object else { continue }
            if let host, host != "local" { fields["host"] = .string(host) }
            rawSessions[id] = .object(fields)
        }
        homeUnsaved = true
        saveSoon()
    }

    private func take(history msg: JSON) {
        guard let id = msg["sessionId"].string else { return }
        let conversation = conversation(id)
        let events = msg["events"].list
        let start = msg["startSeq"].int ?? 0
        if msg["before"].int != nil {
            guard conversation.epoch == msg["epoch"].string else { conversation.loadingEarlier = false; return }
            conversation.state.prepend(events, start: start)
        } else if let since = msg["since"].int, conversation.epoch == msg["epoch"].string {
            conversation.state.extend(events, since: since)
        } else {
            conversation.replacePage(events, start: start)
        }
        conversation.epoch = msg["epoch"].string
        conversation.loadingEarlier = false
        if msg["before"].int == nil {
            conversation.asking = false
            if let session = sessions[id] { conversation.readAt = session.updatedAt }
            if let since = msg["since"].int {
                for (i, event) in events.enumerated() where event["type"].string == "user_message" { conversation.arrived(event, seq: since + i) }
            }
            conversation.dropTaken()
            conversation.failSent(before: connection)
        }
        if light, !opened.contains(id) { conversation.state.pause() }
        unsaved.insert(id)
        saveSoon()
    }

    private func hear(_ msg: JSON) {
        guard let id = msg["sessionId"].string, conversations[id] != nil, let seq = msg["seq"].int else { return }
        heldEvents.append((id, msg["event"], seq))
        guard eventTimer == nil else { return }
        flushEvents()
        waitForMore()
    }

    private func waitForMore() {
        guard let eventPause else { return }
        eventTimer = Task { [weak self] in
            try? await Task.sleep(for: eventPause)
            guard let self, !Task.isCancelled else { return }
            self.eventTimer = nil
            guard !self.heldEvents.isEmpty else { return }
            self.flushEvents()
            self.waitForMore()
        }
    }

    private func flushEvents() {
        guard !heldEvents.isEmpty else { return }
        let held = heldEvents
        heldEvents.removeAll(keepingCapacity: true)
        for (id, events) in Dictionary(grouping: held, by: \.id) {
            guard let conversation = conversations[id] else { continue }
            var state = conversation.state
            for e in events { state.event(e.event, seq: e.seq) }
            conversation.state = state
            for e in events { settle(id, conversation, e.event, e.seq) }
        }
    }

    private func settle(_ id: String, _ conversation: Conversation, _ event: JSON, _ seq: Int) {
        switch event["type"].string {
        case "user_message": conversation.arrived(event, seq: seq)
        case "turn_completed":
            conversation.dropTaken()
            unsaved.insert(id)
            saveSoon()
        default: break
        }
        if opened.contains(id), !conversation.asking, conversation.loaded, !conversation.state.following { requestHistory(id) }
    }

    func conversation(_ id: String) -> Conversation {
        if let known = conversations[id] { return known }
        let made = cache?.read("thread " + id).flatMap(Conversation.init(cached:)) ?? Conversation()
        conversations[id] = made
        return made
    }

    func view(_ id: String) {
        viewing[id, default: 0] += 1
        open(id)
    }

    func unview(_ id: String) {
        viewing[id, default: 1] -= 1
        if viewing[id] == 0 { viewing.removeValue(forKey: id) }
    }

    func open(_ id: String) {
        guard sessions[id] != nil else { return }
        _ = conversation(id)
        guard case .online = link, opened.insert(id).inserted else { return }
        requestHistory(id)
    }

    func see(_ id: String, arriving: Bool) {
        guard met, var session = sessions[id], isOnline(session.host) else { return }
        if session.needsYou != nil, let mate = agentOf(session), mate.chat == id {
            send(["op": "agent.seen", "agentId": .string(mate.id)])
        }
        guard let seen = session.seenAt else { return }
        let end = session.turnEndedAt ?? 0
        guard session.unread ? arriving : end > seen else { return }
        session.seenAt = max(seen, end)
        session.unread = false
        sessions[id] = session
        send(["op": "session.seen", "sessionId": .string(id), "turnEndedAt": .number(end)])
    }

    func leave(_ id: String) {
        unsaved.insert(id)
        saveSoon()
        guard light, opened.remove(id) != nil else { return }
        conversations[id]?.state.pause()
        if case .online = link { send(["op": "session.unfollow", "sessionId": .string(id)]) }
    }

    private func requestHistory(_ id: String, following: Bool = true) {
        let conversation = conversation(id)
        if following { conversation.asking = true }
        var msg: [String: JSON] = ["op": "session.open", "sessionId": .string(id), "recentTurns": .number(Double(light && conversation.epoch != nil ? Conversation.pageTurns : conversation.turns))]
        if light {
            msg["brief"] = true
            if following { msg["follow"] = true }
            if let next = conversation.state.next, let epoch = conversation.epoch {
                msg["since"] = .number(Double(next))
                msg["epoch"] = .string(epoch)
            }
        }
        send(.object(msg))
    }

    private func prefetch() {
        guard light else { return }
        let chats = agents.compactMap { $0.chat.flatMap { sessions[$0] } }
        let likely = (Array(chats.sorted { $0.updatedAt > $1.updatedAt }.prefix(4)) + feed.active.prefix(4))
        for session in likely where !opened.contains(session.id) {
            let conversation = conversation(session.id)
            if !conversation.loaded || conversation.readAt < session.updatedAt { requestHistory(session.id, following: false) }
        }
    }

    func hasEarlier(_ id: String) -> Bool { conversations[id].map { $0.loaded && $0.state.start > 0 } ?? false }

    func loadEarlier(_ id: String) {
        guard link == .online, hasEarlier(id), let conversation = conversations[id], !conversation.loadingEarlier else { return }
        conversation.loadingEarlier = true
        if light, conversation.epoch != nil {
            send(["op": "session.open", "sessionId": .string(id), "brief": true,
                  "recentTurns": .number(Double(Conversation.pageTurns)), "before": .number(Double(conversation.state.start))])
            return
        }
        opened.insert(id)
        conversation.turns += Conversation.pageTurns
        conversation.state.pause()
        requestHistory(id)
    }

    func output(_ id: String, of tool: ToolItem) async -> Result<String, YardError> {
        var msg: [String: JSON] = ["op": "tool.output", "sessionId": .string(id), "itemId": .string(tool.itemId)]
        if let seq = tool.doneSeq { msg["seq"] = .number(Double(seq)) }
        let reply = await ask(.object(msg))
        if reply["op"].string == "tool.output" { return .success(reply["output"].text) }
        return .failure(YardError(reply["message"].string ?? "The output could not be loaded."))
    }

    func loadArchived() async {
        guard light, link == .online else { return }
        archivedFailed = false
        var complete = true
        for host in launchHosts where currentHosts.contains(host) {
            var msg: [String: JSON] = ["op": "session.archived"]
            if host != "local" { msg["host"] = .string(host) }
            let reply = await ask(.object(msg))
            guard reply["op"].string == "session.archived" else { complete = false; continue }
            var next = sessions
            let unsure = doubtful.filter { next[$0]?.host == host }
            for id in unsure { next.removeValue(forKey: id) }
            for var s in reply["sessions"].list.compactMap(SessionMeta.init) where next[s.id] == nil {
                if host != "local", s.host == "local" { s.host = host }
                next[s.id] = s
            }
            doubtful.subtract(unsure)
            if next != sessions { sessions = next }
        }
        archivedLoaded = complete
        archivedFailed = !complete
        onSessionsChanged?()
    }

    var feed: HomeLists {
        let sessions = sessions
        _ = agents.count
        _ = slack.agentBySession.count
        if let lists, lists.at == listsAt { return lists.home }
        let built = HomeLists(sessions.values.filter { $0.automation == nil && agentOf($0) == nil })
        lists = (listsAt, built)
        return built
    }

    func items(_ id: String) -> [Item] { conversations[id]?.state.items ?? [] }
    func boardHistory(_ reference: ArtifactReference) -> [ArtifactReference] {
        conversations[reference.sessionId]?.state.boards[reference.id] ?? []
    }

    func loaded(_ id: String) -> Bool { conversations[id]?.loaded ?? false }

    private func matchQueued(_ session: SessionMeta) {
        guard let conversation = conversations[session.id], !conversation.outgoing.isEmpty else { return }
        for pending in session.pending { conversation.queued(pending) }
    }

    private func matchQueued() {
        for (id, conversation) in conversations where !conversation.outgoing.isEmpty { sessions[id].map(matchQueued) }
    }

    func sendMessage(_ id: String, text: String, attachments: [Attachment] = []) { sendMessage(id, text, attachments, as: UUID().uuidString) }

    private func sendMessage(_ id: String, _ text: String, _ attachments: [Attachment], as messageId: String) {
        let conversation = conversation(id)
        let online = sessions[id].map { isOnline($0.host) } ?? (link == .online)
        asked.insert(id)
        let message = conversation.add(text, attachments, connection: online ? connection : nil, id: messageId)
        unsaved.insert(id)
        saveSoon()
        if online { deliver(id, message) }
    }

    private func deliver(_ id: String, _ message: Outgoing) {
        var msg: [String: JSON] = ["op": "session.send", "sessionId": .string(id), "text": .string(message.text), "message": .string(message.id), "ref": .string(message.id)]
        if !message.attachments.isEmpty { msg["attachments"] = JSON(message.attachments.map(\.id)) }
        send(.object(msg))
    }

    private func sendWaiting() {
        for (id, conversation) in conversations {
            guard let host = sessions[id]?.host, isOnline(host) else { continue }
            for i in conversation.outgoing.indices where conversation.outgoing[i].state == .waiting {
                conversation.outgoing[i].state = .sent(connection)
                deliver(id, conversation.outgoing[i])
            }
        }
    }

    func retry(_ id: String, _ message: Outgoing) {
        conversations[id]?.outgoing.removeAll { $0.id == message.id }
        sendMessage(id, message.text, message.attachments, as: message.id)
    }

    func discard(_ id: String, _ message: Outgoing) {
        conversations[id]?.outgoing.removeAll { $0.id == message.id }
        saveSoon()
    }

    func interrupt(_ id: String) { send(["op": "session.interrupt", "sessionId": .string(id)]) }

    func approve(_ id: String, requestId: String, decision: Decision, answers: [String: String]? = nil) {
        guard let session = sessions[id], isOnline(session.host),
              let items = conversations[id]?.state.items, items.contains(where: {
                  guard case .approval(let card) = $0 else { return false }
                  return card.requestId == requestId && !card.sending && !card.unanswered && card.decision == nil
              }) else { return }
        conversations[id]?.state.items = ThreadReducer.deciding(items, requestId: requestId)
        sendDecision(id, requestId, decision, answers)
    }

    static func answerKey(_ id: String, _ requestId: String) -> String { "\(id):\(requestId)" }

    func answerTask(_ id: String, requestId: String, decision: Decision, answers: [String: String]? = nil) {
        guard let session = sessions[id], isOnline(session.host), session.waiting.contains(where: { $0.requestId == requestId }),
              answered.insert(Self.answerKey(id, requestId)).inserted else { return }
        if let conversation = conversations[id] { conversation.state.items = ThreadReducer.deciding(conversation.state.items, requestId: requestId) }
        sendDecision(id, requestId, decision, answers)
    }

    private func sendDecision(_ id: String, _ requestId: String, _ decision: Decision, _ answers: [String: String]?) {
        var msg: [String: JSON] = ["op": "session.approve", "sessionId": .string(id), "requestId": .string(requestId), "decision": .string(decision.rawValue)]
        if let answers { msg["answers"] = .object(answers.mapValues(JSON.string)) }
        send(.object(msg))
    }

    func connectorAsks(on host: String) -> [(session: SessionMeta, ask: ConnectorAsk)] {
        sessions.values.filter { $0.host == host && !$0.asks.isEmpty }.sorted { $0.updatedAt > $1.updatedAt }.flatMap { s in s.asks.map { (s, $0) } }
    }

    func resolveConnector(_ id: String, _ requestId: String, _ service: String, connected: Bool) {
        send(["op": "connector.resolve", "sessionId": .string(id), "requestId": .string(requestId),
              "service": .string(service), "outcome": .string(connected ? "connected" : "skipped")])
    }

    func allowConnector(_ session: SessionMeta, _ names: [String]) async -> String? {
        guard let agent = agentOf(session), !names.contains(where: { ConnectorRules.isOn(agent.mcp, $0) }) else { return nil }
        return await setConnector(names, on: true, for: agent)
    }

    func setConnector(_ names: [String], on: Bool, for agent: AgentInfo) async -> String? {
        let servers = connectors.servers(agent.host, ConnectorRules.account(engine: agent.engine, account: agent.account))
        let mcp = ConnectorRules.setting(names, on: on, picked: agent.mcp, all: ConnectorRules.pickable(servers, agent.mcp))
        return await saveAgent(["id": .string(agent.id), "mcp": JSON(mcp)])
    }

    func setConnector(_ names: [String], on: Bool, for automation: Automation, host: String) async -> String? {
        let servers = connectors.servers(host, ConnectorRules.account(engine: automation.engine, account: automation.account))
        let mcp = ConnectorRules.setting(names, on: on, picked: automation.mcp, all: ConnectorRules.pickable(servers, automation.mcp))
        return await saveAutomation(host: host, ["id": .string(automation.id), "mcp": JSON(mcp)])
    }

    private func answerAsks(on host: String, _ flow: ConnectorFlow) {
        let servers = Dictionary(flow.targets.map { ($0.account.id, $0.server) }, uniquingKeysWith: { first, _ in first })
        for (session, ask) in connectorAsks(on: host) where ConnectorService(named: ask.service).id == flow.service.id {
            guard let server = servers[ConnectorRules.account(engine: session.engine, account: session.account)] else { continue }
            Task {
                if let refusal = await allowConnector(session, [server]) { problem = refusal; return }
                resolveConnector(session.id, ask.requestId, flow.service.name, connected: true)
            }
        }
    }

    func reply(to id: String, text: String) async -> AlertRefusal? {
        await confirm(id, ["op": "session.send", "text": .string(text), "message": .string(UUID().uuidString)])
    }

    func decide(_ id: String, requestId: String, seal: String, _ decision: Decision) async -> AlertRefusal? {
        await confirm(id, ["op": "session.approve", "requestId": .string(requestId), "seal": .string(seal), "decision": .string(decision.rawValue)])
    }

    private func confirm(_ id: String, _ fields: [String: JSON]) async -> AlertRefusal? {
        let confirms = currentHosts.contains(sessions[id]?.host ?? "local")
        let reply = await ask(.object(fields.merging(["sessionId": .string(id)]) { $1 }), timeout: confirms ? 12 : 3)
        if reply["op"].string == "session.took" { return nil }
        guard reply["late"].bool == true else { return AlertRefusal(text: reply["message"].string ?? "The host refused that.") }
        if !confirms, link == .online { return nil }
        return AlertRefusal(text: "Your host did not confirm it. Open the conversation to check.", unsure: true)
    }

    func settled(within seconds: Double) async -> Bool {
        let until = Date.now.addingTimeInterval(seconds)
        while link != .online || !met {
            guard Date.now < until else { return false }
            if case .offline = link { refresh() }
            try? await Task.sleep(for: .milliseconds(200))
        }
        return true
    }

    func setModel(_ id: String, model: String, effort: String) {
        send(["op": "session.setModel", "sessionId": .string(id), "model": .string(model), "effort": .string(effort)])
    }

    func setPermission(_ id: String, _ permission: Permission) {
        send(["op": "session.setPermission", "sessionId": .string(id), "permission": .string(permission.rawValue)])
    }

    func setPinned(_ id: String, _ pinned: Bool) { send(["op": "session.update", "sessionId": .string(id), "pinned": .bool(pinned)]) }
    func setArchived(_ id: String, _ archived: Bool) { send(["op": "session.update", "sessionId": .string(id), "archived": .bool(archived)]) }

    func unqueue(_ id: String, messageId: String, drop: Bool) {
        var msg: [String: JSON] = ["op": "session.unqueue", "sessionId": .string(id), "id": .string(messageId)]
        if drop { msg["drop"] = true }
        send(.object(msg))
    }

    func rename(_ id: String, title: String) async -> String? {
        let reply = await ask(["op": "session.rename", "sessionId": .string(id), "title": .string(title)], timeout: 10)
        return reply["op"].string == "session.renamed" ? nil : (reply["message"].string ?? reply["error"].string ?? "Couldn't rename the session.")
    }

    struct NewSession {
        var engine: Engine
        var model: String
        var effort: String
        var cwd: String
        var text: String
        var permission: Permission
        var worktree: Bool
        var host: String
        var attachments: [Attachment]
    }

    func create(_ s: NewSession) async -> Result<String, YardError> {
        var msg: [String: JSON] = [
            "op": "session.create", "engine": .string(s.engine.rawValue), "model": .string(s.model), "effort": .string(s.effort),
            "cwd": .string(s.cwd), "text": .string(s.text), "permission": .string(s.permission.rawValue), "worktree": .bool(s.worktree),
        ]
        if s.host != "local" { msg["host"] = .string(s.host) }
        if !s.attachments.isEmpty { msg["attachments"] = JSON(s.attachments.map(\.id)) }
        let reply = await ask(.object(msg), timeout: 300)
        if reply["op"].string == "created", let id = reply["sessionId"].string { return .success(id) }
        return .failure(YardError(reply["message"].string ?? reply["error"].string ?? "The session did not start."))
    }

    func upload(name: String, mime: String, data: Data, sessionId: String?, host: String) async -> Result<Attachment, YardError> {
        if data.count > 10 * 1024 * 1024 { return .failure(YardError("\(name) is over the 10 MB limit.")) }
        var msg: [String: JSON] = ["op": "attach.put", "name": .string(name), "mime": .string(mime), "data": .string(data.base64EncodedString())]
        if let sessionId { msg["sessionId"] = .string(sessionId) } else if host != "local" { msg["host"] = .string(host) }
        let reply = await ask(.object(msg), timeout: 300)
        if let a = Attachment(reply["attachment"]) { return .success(a) }
        return .failure(YardError(reply["error"].string ?? reply["message"].string ?? "The upload failed."))
    }

    func attachmentData(sessionId: String, attachment: Attachment) async -> Result<Data, YardError> {
        let reply = await ask(.object([
            "op": "attach.get", "sessionId": .string(sessionId), "id": .string(attachment.id),
        ]), timeout: 120)
        if let encoded = reply["data"].string, let data = Data(base64Encoded: encoded) { return .success(data) }
        return .failure(YardError(reply["error"].string ?? "The attachment could not be opened."))
    }

    func listDirs(_ path: String, host: String) {
        var msg: [String: JSON] = ["op": "fs.dirs", "path": .string(path)]
        if host != "local" { msg["host"] = .string(host) }
        send(.object(msg))
    }

    func modelsOn(_ host: String) -> Models { models[host] ?? [:] }

    func engines(on host: String) -> [Engine] {
        let m = modelsOn(host)
        return Engine.allCases.filter { Engine.always.contains($0) || !(m[$0]?.isEmpty ?? true) }
    }

    func hostLabel(_ id: String) -> String {
        if id == "local" { return hostName.isEmpty ? (host.host ?? "Host") : hostName }
        return hosts.first(where: { $0.id == id })?.name ?? id
    }

    var launchHosts: [String] { ["local"] + hosts.filter(\.connected).map(\.id) }

    struct RecentProject: Identifiable {
        let path: String
        let sessionCount: Int
        let isRepository: Bool
        let updatedAt: Double

        var id: String { path }
        var name: String { SessionMeta.name(of: path) }
    }

    func recentProjects(host: String) -> [RecentProject] {
        let entries = sessions.values.compactMap { session -> (String, SessionMeta)? in
            guard session.host == host, agentOf(session) == nil, let path = session.projectPath else { return nil }
            return (path, session)
        }
        return Dictionary(grouping: entries, by: { $0.0 }).map { path, sessions in
            RecentProject(path: path, sessionCount: sessions.count,
                          isRepository: sessions.contains { $0.1.repo == path },
                          updatedAt: sessions.map { $0.1.updatedAt }.max() ?? 0)
        }.sorted {
            $0.updatedAt == $1.updatedAt ? $0.path < $1.path : $0.updatedAt > $1.updatedAt
        }
    }

    func recentFolders(host: String) -> [String] {
        recentProjects(host: host).map(\.path)
    }

    func projectPath(for path: String, host: String) -> String? {
        guard !path.isEmpty else { return nil }
        if let match = sessions.values
            .filter({ $0.host == host && $0.cwd == path && $0.repo?.isEmpty == false })
            .max(by: { $0.updatedAt < $1.updatedAt }) {
            return match.repo
        }
        return SessionMeta.managedFolder(path) ? nil : path
    }
}

struct YardError: Error, Equatable {
    let message: String
    init(_ message: String) { self.message = message }
}

struct DirListing: Equatable {
    var host: String
    var path: String
    var dirs: [DirEntry]
    var error: String?

    init(_ j: JSON) {
        host = j["hostId"].string ?? "local"
        path = j["path"].text
        dirs = j["dirs"].list.compactMap { d in d["name"].string.map { DirEntry(name: $0, git: d["git"].bool ?? false) } }
        error = j["error"].string
    }

    static func key(_ host: String, _ path: String) -> String { "\(host)\n\(path)" }
}
