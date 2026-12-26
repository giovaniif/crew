import Foundation
import Observation

struct ConnectorFlow: Equatable, Sendable {
    enum Step: Equatable, Sendable {
        case adding, preparing, finishing
        case signIn(URL, paste: Bool)
        case failed(String)
        case done
    }

    var service: ConnectorService
    var targets: [ConnectorTarget]
    var at = 0
    var step: Step = .preparing
    var target: ConnectorTarget { targets[at] }
    var running: Bool {
        switch step {
        case .failed, .done: false
        default: true
        }
    }
}

@MainActor
@Observable
final class ConnectorStore {
    struct Listing: Equatable, Sendable {
        var servers: [ConnectorServer]?
        var error: String?
        var loading = false
    }

    private struct NamedAccount: Equatable { let id: String, engine: String, name: String }

    private(set) var listings: [String: Listing] = [:]
    private(set) var flows: [String: ConnectorFlow] = [:]
    private(set) var removing: Set<String> = []
    private(set) var problems: [String: String] = [:]
    private var named: [String: [NamedAccount]] = [:]
    private var engines: [String: JSON] = [:]
    @ObservationIgnored private var wanted: [String: Set<String>] = [:]
    @ObservationIgnored private var unsure: Set<String> = []
    @ObservationIgnored var send: ((JSON) -> Void)?
    @ObservationIgnored var onConnected: ((_ host: String, _ flow: ConnectorFlow) -> Void)?

    func key(_ host: String, _ account: String) -> String { "\(host)\n\(account)" }
    func flow(_ host: String, _ service: String) -> ConnectorFlow? { flows[key(host, service)] }
    func listing(_ host: String, _ account: ConnectorAccount) -> Listing? { listings[key(host, account.id)] }
    func servers(_ host: String, _ account: String) -> [ConnectorServer] { listings[key(host, account)]?.servers ?? [] }
    func knows(_ host: String, _ engine: Engine, account: String) -> Bool {
        account == "default" || (named[host] ?? []).contains { $0.id == account && $0.engine == engine.rawValue }
    }

    func knowsEngines(_ host: String) -> Bool { engines[host] != nil }

    func accounts(_ host: String) -> [ConnectorAccount] {
        let engines = engines[host] ?? .null
        var list: [ConnectorAccount] = []
        for engine in ConnectorRules.own where engines[engine.rawValue]["installed"].bool != false {
            list.append(ConnectorAccount(engine: engine.rawValue, engineName: engine.name, signedOut: engines[engine.rawValue]["loggedIn"].bool == false))
            for a in named[host] ?? [] where a.engine == engine.rawValue {
                list.append(ConnectorAccount(engine: engine.rawValue, account: a.id, name: a.name, engineName: engine.name,
                                             signedOut: engines["accounts"][a.id]["loggedIn"].bool == false))
            }
        }
        let held = ConnectorRules.held.filter { engines[$0.rawValue]["installed"].bool == true }.map(\.name)
        if !held.isEmpty { list.append(ConnectorAccount(engine: "crew", name: held.joined(separator: ", "), engineName: held.joined(separator: " · "))) }
        return list
    }

    func account(_ host: String, engine: Engine, account: String) -> ConnectorAccount {
        let id = ConnectorRules.account(engine: engine, account: account)
        return accounts(host).first { $0.id == id }
            ?? (ConnectorRules.own.contains(engine)
                ? ConnectorAccount(engine: engine.rawValue, account: account, name: account, engineName: engine.name)
                : ConnectorAccount(engine: "crew", engineName: engine.name))
    }

    func services(_ host: String, among accounts: [ConnectorAccount], asked: [String] = []) -> [ConnectorService] {
        let listed = ConnectorRules.group(accounts.map { ($0, servers(host, $0.id)) })
        var seen = Set(listed.map(\.id))
        let extra = asked.map(ConnectorService.init(named:))
            + ConnectorRules.catalog.map { ConnectorService(id: $0.id, name: $0.name, known: $0) }
            + flows.filter { $0.key.hasPrefix(host + "\n") }.map(\.value.service)
        return listed + extra.filter { seen.insert($0.id).inserted }
    }

    func target(_ host: String, _ service: ConnectorService, _ account: ConnectorAccount) -> ConnectorTarget? {
        listing(host, account)?.servers == nil ? nil : ConnectorRules.target(service, account)
    }

    func service(_ host: String, named name: String, for account: ConnectorAccount) -> ConnectorService {
        let blank = ConnectorService(named: name)
        return ConnectorRules.group([(account, servers(host, account.id))]).first { $0.id == blank.id } ?? blank
    }

    func check(_ host: String, _ accounts: [ConnectorAccount], again: Bool = false) {
        guard send != nil else { return }
        if !knowsEngines(host) { ask(host, ["op": "engines.status"]) }
        let missing = accounts.filter { !$0.signedOut && (again || listing(host, $0) == nil) }
        wanted[host, default: []].formUnion(missing.map(\.id))
        next(host)
    }

    private func next(_ host: String) {
        for id in (wanted[host] ?? []).sorted() {
            let parts = id.split(separator: "\n").map(String.init)
            let busy = listings.contains { $0.value.loading && $0.key.hasPrefix(key(host, parts[0]) + "\n") }
            guard !busy else { continue }
            wanted[host]?.remove(id)
            listings[key(host, id), default: Listing()].loading = true
            ask(host, ["op": "mcp.status", "engine": .string(parts[0]), "account": .string(parts[1])])
        }
    }

    func connect(_ host: String, _ service: ConnectorService, _ targets: [ConnectorTarget]) {
        let targets = targets.filter(\.signsIn)
        guard !targets.isEmpty, flow(host, service.id)?.running != true else { return }
        flows[key(host, service.id)] = ConnectorFlow(service: service, targets: targets)
        begin(host, service.id)
    }

    func again(_ host: String, _ service: String) { begin(host, service) }

    func dismiss(_ host: String, _ service: String) { flows.removeValue(forKey: key(host, service)) }

    func paste(_ host: String, _ service: String, _ address: String) {
        guard let flow = flow(host, service), flow.running else { return }
        flows[key(host, service)]?.step = .finishing
        ask(host, "mcp.callback", flow.target.account, tagged(host, service, ["server": .string(flow.target.server), "url": .string(address)]))
    }

    func reconnect(_ host: String, _ account: ConnectorAccount, _ server: String) {
        listings[key(host, account.id), default: Listing()].loading = true
        ask(host, "mcp.reconnect", account, ["server": .string(server)])
    }

    func remove(_ host: String, _ account: ConnectorAccount, _ server: String) {
        let id = serverKey(host, account.id, server)
        removing.insert(id)
        problems[id] = nil
        ask(host, "mcp.remove", account, ["server": .string(server), "ref": .string(id)])
    }

    func isRemoving(_ host: String, _ account: ConnectorAccount, _ server: String) -> Bool { removing.contains(serverKey(host, account.id, server)) }
    func problem(_ host: String, _ account: ConnectorAccount, _ server: String) -> String? { problems[serverKey(host, account.id, server)] }

    private func serverKey(_ host: String, _ account: String, _ server: String) -> String { "\(host)\n\(account)\n\(server)" }

    private func begin(_ host: String, _ service: String) {
        guard let flow = flow(host, service) else { return }
        if case .add(let url) = flow.target.kind {
            flows[key(host, service)]?.step = .adding
            ask(host, "mcp.add", flow.target.account, ["name": .string(flow.target.server), "url": .string(url), "ref": .string(key(host, service))])
        } else {
            authorize(host, service)
        }
    }

    private func authorize(_ host: String, _ service: String) {
        guard let target = flow(host, service)?.target else { return }
        flows[key(host, service)]?.step = .preparing
        ask(host, "mcp.auth", target.account, tagged(host, service, ["server": .string(target.server)]))
    }

    private func tagged(_ host: String, _ service: String, _ fields: [String: JSON]) -> [String: JSON] {
        host == "local" ? fields.merging(["ref": .string(key(host, service))]) { $1 } : fields
    }

    private func finishTarget(_ id: String) {
        guard var flow = flows[id] else { return }
        let host = id.split(separator: "\n", maxSplits: 1).first.map(String.init) ?? "local"
        if flow.at + 1 < flow.targets.count {
            flow.at += 1
            flows[id] = flow
            begin(host, flow.service.id)
        } else {
            flow.step = .done
            flows[id] = flow
            onConnected?(host, flow)
        }
    }

    private func ask(_ host: String, _ op: String, _ account: ConnectorAccount, _ fields: [String: JSON]) {
        var msg = fields
        msg["op"] = .string(op)
        msg["engine"] = .string(account.engine)
        msg["account"] = .string(account.account)
        ask(host, msg)
    }

    private func ask(_ host: String, _ fields: [String: JSON]) {
        var msg = fields
        if host != "local" { msg["host"] = .string(host) }
        send?(.object(msg))
    }

    func closed(_ host: String? = nil) {
        let gone = { (id: String) in host.map { id.hasPrefix($0 + "\n") } ?? true }
        for (id, listing) in listings where gone(id) && listing.loading {
            if listing.servers == nil && listing.error == nil { listings.removeValue(forKey: id) } else { listings[id]?.loading = false }
        }
        removing = removing.filter { !gone($0) }
        wanted = wanted.filter { host != nil && $0.key != host }
    }

    func take(_ msg: JSON) -> Bool {
        let host = msg["hostId"].string ?? "local"
        switch msg["op"].text {
        case "snapshot":
            engines = engines.filter { $0.key != "local" }
            name(host, msg["accounts"])
            resume("local")
            return false
        case "host.snapshot":
            closed(host)
            engines.removeValue(forKey: host)
            name(host, msg["accounts"])
            resume(host)
            return false
        case "accounts":
            name(host, msg["accounts"])
            engines.removeValue(forKey: host)
        case "engines":
            engines[host] = .object((msg["engines"].object ?? [:]).merging(["accounts": msg["accounts"]]) { own, _ in own })
        case "mcp":
            let id = key(host, account(of: msg))
            listings[id] = Listing(servers: msg["servers"].array?.compactMap(ConnectorServer.init), error: msg["error"].string)
            settleAdds(host, account(of: msg), listings[id]?.servers)
            finishConnected(host, account(of: msg))
            next(host)
        case "mcp.auth": authChanged(host, msg)
        case "mcp.change": changed(host, msg)
        case "error": return failed(host, msg)
        default: return false
        }
        return true
    }

    private func account(of msg: JSON) -> String { "\(msg["engine"].text)\n\(msg["account"].string ?? "default")" }

    private func name(_ host: String, _ list: JSON) {
        named[host] = list.list.compactMap { a in a["id"].string.map { NamedAccount(id: $0, engine: a["engine"].text, name: a["name"].string ?? $0) } }
    }

    private func resume(_ host: String) {
        for (id, flow) in flows where flow.running && id.hasPrefix(host + "\n") {
            switch flow.step {
            case .adding:
                unsure.insert(id)
                check(host, [flow.target.account], again: true)
            case .preparing: begin(host, flow.service.id)
            default: check(host, [flow.target.account], again: true)
            }
        }
    }

    private func running(_ host: String, _ account: String, _ server: String) -> String? {
        flows.first { $0.key.hasPrefix(host + "\n") && $0.value.running && $0.value.target.account.id == account && $0.value.target.server == server }?.key
    }

    private func settleAdds(_ host: String, _ account: String, _ servers: [ConnectorServer]?) {
        for id in unsure where id.hasPrefix(host + "\n") {
            guard let flow = flows[id], flow.step == .adding else { unsure.remove(id); continue }
            guard flow.target.account.id == account else { continue }
            unsure.remove(id)
            if let found = servers?.first(where: { $0.name == flow.target.server }) { added(id, connected: found.status == .connected) }
            else { begin(host, flow.service.id) }
        }
    }

    private func added(_ id: String, connected: Bool = false) {
        guard var flow = flows[id], let host = id.split(separator: "\n", maxSplits: 1).first.map(String.init) else { return }
        flow.targets[flow.at].kind = .auth
        flows[id] = flow
        if connected { finishTarget(id) } else { authorize(host, flow.service.id) }
    }

    private func finishConnected(_ host: String, _ account: String) {
        for (id, flow) in flows where id.hasPrefix(host + "\n") && flow.target.account.id == account {
            switch flow.step {
            case .signIn, .finishing: break
            default: continue
            }
            if servers(host, account).contains(where: { $0.name == flow.target.server && $0.status == .connected }) { finishTarget(id) }
        }
    }

    private func authChanged(_ host: String, _ msg: JSON) {
        guard let id = running(host, account(of: msg), msg["server"].text) else { return }
        switch msg["state"].text {
        case "open":
            if let url = msg["url"].string.flatMap(ConnectorRules.webPage) { flows[id]?.step = .signIn(url, paste: msg["paste"].bool ?? false) }
            else { flows[id]?.step = .failed("The host gave no sign-in page.") }
        case "done": finishTarget(id)
        case "failed": flows[id]?.step = .failed(ConnectorRules.shortError(msg["error"].string ?? "The sign-in failed."))
        default: break
        }
    }

    private func changed(_ host: String, _ msg: JSON) {
        let account = account(of: msg), server = msg["name"].text
        let error = msg["state"].text == "failed" ? ConnectorRules.shortError(msg["error"].string ?? "The change failed.") : nil
        if removing.remove(serverKey(host, account, server)) != nil {
            problems[serverKey(host, account, server)] = error
        } else if let id = running(host, account, server), case .adding = flows[id]?.step {
            if let error { flows[id]?.step = .failed(error) } else { added(id) }
        }
    }

    private func failed(_ host: String, _ msg: JSON) -> Bool {
        let op = msg["for"].text
        guard op.hasPrefix("mcp.") else { return false }
        let why = ConnectorRules.shortError(msg["message"].string ?? "The host refused that.")
        if op == "mcp.status" || op == "mcp.reconnect" {
            for id in unsure where id.hasPrefix(host + "\n") && (msg["engine"].isNull || flows[id]?.target.account.id == account(of: msg)) {
                unsure.remove(id)
                if flows[id]?.step == .adding { flows[id]?.step = .failed(why) }
            }
            if msg["engine"].string != nil {
                let id = key(host, account(of: msg))
                listings[id] = Listing(servers: listings[id]?.servers, error: why)
            } else {
                for id in listings.keys where id.hasPrefix(host + "\n") && listings[id]?.loading == true {
                    listings[id] = Listing(servers: listings[id]?.servers, error: why)
                }
            }
            next(host)
            return true
        }
        if op == "mcp.remove" {
            let refused = msg["ref"].string.map { [$0] } ?? removing.filter { $0.hasPrefix(host + "\n") }
            for id in refused where removing.remove(id) != nil { problems[id] = why }
            return true
        }
        let named = msg["ref"].string.flatMap { flows[$0]?.running == true ? $0 : nil }
        guard let id = named ?? (msg["ref"].isNull ? flows.first { $0.key.hasPrefix(host + "\n") && $0.value.running }?.key : nil) else { return msg["ref"].string != nil }
        flows[id]?.step = .failed(why)
        return true
    }
}
