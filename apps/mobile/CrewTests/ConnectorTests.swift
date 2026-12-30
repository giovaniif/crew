import XCTest
@testable import Crew

@MainActor
final class ConnectorTests: XCTestCase {
    private let claude = ConnectorAccount(engine: "claude", engineName: "Claude")
    private let codex = ConnectorAccount(engine: "codex", engineName: "Codex")

    private func connected() -> (Yard, FakeTransport) {
        let t = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: t)
        yard.start()
        t.say(["op": "snapshot", "accounts": [["id": "a1", "engine": "claude", "name": "Work"]],
               "sessions": [["id": "s1", "engine": "claude", "status": "running", "needsConnector": [["requestId": "r1", "service": "Linear"]]]],
               "agents": [["id": "m1", "name": "Rev", "engine": "claude", "mcp": ["github"]]]])
        t.say(["op": "engines", "engines": ["claude": ["installed": true, "loggedIn": true], "codex": ["installed": true, "loggedIn": false], "grok": ["installed": true]],
               "accounts": ["a1": ["loggedIn": true]]])
        t.sent = []
        return (yard, t)
    }

    private func ops(_ t: FakeTransport) -> [String] { t.sent.map { $0["op"].text } }

    func testOneServiceGathersItsNamesFromEveryAccount() {
        let ai = ConnectorServer(name: "claude.ai Linear", status: .needsAuth, source: "claudeai")
        let plugin = ConnectorServer(name: "plugin:linear:linear", source: "plugin")
        let other = ConnectorServer(name: "home-grown", source: "config")
        let services = ConnectorRules.group([(claude, [ai, plugin]), (codex, [other])])
        XCTAssertEqual(services.map(\.name), ["home-grown", "Linear"])
        let linear = services[1]
        XCTAssertEqual(linear.entry(for: claude)?.server.name, "plugin:linear:linear", "the one that works wins")
        XCTAssertEqual(linear.section, .connected)
        XCTAssertEqual(ai.shown.via, "claude.ai")
        XCTAssertEqual(plugin.shown.via, "linear plugin")
        XCTAssertTrue(other.removable)
        XCTAssertFalse(plugin.removable)
    }

    func testAClaudePluginsServerGoesWithItsPlugin() {
        let broken = ConnectorServer(name: "plugin:datadog:mcp", status: .failed, source: "plugin")
        let onClaude = ConnectorEntry(account: claude, server: broken)
        XCTAssertEqual(onClaude.plugin, "datadog")
        XCTAssertTrue(onClaude.removable)
        let onCodex = ConnectorEntry(account: codex, server: broken)
        XCTAssertNil(onCodex.plugin)
        XCTAssertFalse(onCodex.removable)
        let own = ConnectorEntry(account: claude, server: ConnectorServer(name: "linear"))
        XCTAssertNil(own.plugin)
        XCTAssertTrue(own.removable)
        XCTAssertFalse(ConnectorEntry(account: claude, server: ConnectorServer(name: "claude.ai Slack", source: "claudeai")).removable)
    }

    func testWhatConnectingMeansDependsOnTheState() throws {
        let linear = ConnectorService(named: "linear")
        XCTAssertEqual(ConnectorRules.target(linear, claude)?.kind, .add(url: "https://mcp.linear.app/mcp"))
        XCTAssertNil(ConnectorRules.target(ConnectorService(named: "GitHub"), claude), "no address to add")
        var out = claude
        out.signedOut = true
        XCTAssertNil(ConnectorRules.target(linear, out))
        let waiting = ConnectorRules.group([(claude, [ConnectorServer(name: "linear", status: .needsAuth)])])[0]
        XCTAssertEqual(ConnectorRules.target(waiting, claude)?.kind, .auth)
        let broken = ConnectorRules.group([(claude, [ConnectorServer(name: "linear", status: .failed)])])[0]
        XCTAssertEqual(ConnectorRules.target(broken, claude)?.kind, .retry)
        XCTAssertEqual(broken.section, .needs)
    }

    func testOwnServersNeedANameAndHttps() {
        XCTAssertNil(ConnectorRules.newServerProblem("my-server", "https://mcp.example.com/mcp"))
        XCTAssertNotNil(ConnectorRules.newServerProblem("my server", "https://mcp.example.com"))
        XCTAssertNotNil(ConnectorRules.newServerProblem("crew", "https://mcp.example.com"))
        XCTAssertNotNil(ConnectorRules.newServerProblem("x", "http://mcp.example.com"))
        XCTAssertNotNil(ConnectorRules.newServerProblem("x", "http://127.0.0.1:8080/mcp"))
        XCTAssertNil(ConnectorRules.newServerProblem("x", "http://127.0.0.1:8080/mcp", onHost: true))
        XCTAssertNotNil(ConnectorRules.newServerProblem("x", "http://10.0.0.5:8080/mcp", onHost: true))
        XCTAssertNil(ConnectorRules.webPage("javascript:alert(1)"))
    }

    func testSwitchesKeepEverythingElse() {
        XCTAssertFalse(ConnectorRules.isOn(nil, "claude.ai Metabase"))
        XCTAssertTrue(ConnectorRules.isOn(nil, "linear"))
        XCTAssertEqual(ConnectorRules.setting(["linear"], on: false, picked: nil, all: ["linear", "github", "metabase"]), ["github"])
        XCTAssertEqual(ConnectorRules.setting(["linear"], on: true, picked: ["github"], all: []), ["github", "linear"])
    }

    func testAccountsAreCheckedOnePerEngineAtATime() {
        let (yard, t) = connected()
        let accounts = yard.connectors.accounts("local")
        XCTAssertEqual(accounts.map(\.label), ["Claude", "Claude · Work", "Codex", "Grok"])
        XCTAssertTrue(accounts[2].signedOut)
        yard.connectors.check("local", accounts)
        XCTAssertEqual(t.sent.map { "\($0["engine"].text) \($0["account"].text)" }.sorted(), ["claude a1", "crew default"])
        t.say(["op": "mcp", "engine": "claude", "account": "a1", "servers": []])
        XCTAssertEqual(t.sent.last?["account"], "default")
        t.say(["op": "error", "for": "mcp.status", "engine": "claude", "account": "default", "message": "no answer"])
        XCTAssertEqual(yard.connectors.listing("local", claude)?.error, "no answer")
        XCTAssertNil(yard.problem)
    }

    func testConnectingAddsSignsInAndAnswersWhoeverAsked() async throws {
        let (yard, t) = connected()
        let store = yard.connectors
        let service = ConnectorService(named: "Linear")
        store.connect("local", service, [try XCTUnwrap(ConnectorRules.target(service, claude))])
        XCTAssertEqual(t.sent.last?["op"], "mcp.add")
        XCTAssertEqual(store.flow("local", "linear")?.step, .adding)
        t.say(["op": "mcp.change", "engine": "claude", "account": "default", "name": "linear", "state": "done"])
        XCTAssertEqual(t.sent.last?["op"], "mcp.auth")
        t.say(["op": "mcp.auth", "engine": "claude", "account": "default", "server": "linear", "state": "open", "url": "https://linear.app/oauth", "paste": true])
        XCTAssertEqual(store.flow("local", "linear")?.step, .signIn(URL(string: "https://linear.app/oauth")!, paste: true))
        store.paste("local", "linear", "http://localhost:9/callback?code=1")
        XCTAssertEqual(t.sent.last?["op"], "mcp.callback")
        t.say(["op": "mcp.auth", "engine": "claude", "account": "default", "server": "linear", "state": "done"])
        XCTAssertEqual(store.flow("local", "linear")?.step, .done)
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(t.sent.last?["op"], "connector.resolve")
        XCTAssertEqual(t.sent.last?["outcome"], "connected")
    }

    func testAFailedSignInCanBeTriedAgain() throws {
        let (yard, t) = connected()
        let store = yard.connectors
        let service = ConnectorService(named: "Linear")
        store.connect("local", service, [try XCTUnwrap(ConnectorRules.target(service, claude))])
        t.say(["op": "mcp.change", "engine": "claude", "account": "default", "name": "linear", "state": "failed", "error": "already there"])
        XCTAssertEqual(store.flow("local", "linear")?.step, .failed("already there"))
        store.again("local", "linear")
        XCTAssertEqual(ops(t).filter { $0 == "mcp.add" }.count, 2)
    }

    func testAfterTheAddWorkedOnlyTheSignInIsTriedAgain() throws {
        let (yard, t) = connected()
        let store = yard.connectors
        let service = ConnectorService(named: "Linear")
        store.connect("local", service, [try XCTUnwrap(ConnectorRules.target(service, claude))])
        t.say(["op": "mcp.change", "engine": "claude", "account": "default", "name": "linear", "state": "done"])
        t.say(["op": "mcp.auth", "engine": "claude", "account": "default", "server": "linear", "state": "failed", "error": "closed"])
        store.again("local", "linear")
        XCTAssertEqual(ops(t).filter { $0.hasPrefix("mcp.") }, ["mcp.add", "mcp.auth", "mcp.auth"])
    }

    func testAnAddCutShortIsCheckedBeforeItIsRepeated() throws {
        for (servers, next) in [([["name": "linear", "status": "needs-auth"]], "mcp.auth"), ([], "mcp.add")] as [([JSON], String)] {
            let (yard, t) = connected()
            let service = ConnectorService(named: "Linear")
            yard.connectors.connect("local", service, [try XCTUnwrap(ConnectorRules.target(service, claude))])
            t.onClosed?("gone")
            t.sent = []
            t.say(["op": "snapshot"])
            XCTAssertFalse(ops(t).contains("mcp.add"))
            t.say(["op": "mcp", "engine": "claude", "account": "default", "servers": .array(servers)])
            XCTAssertEqual(ops(t).last, next)
        }
    }

    func testARefusalReachesTheConnectorItIsAbout() throws {
        let (yard, t) = connected()
        let store = yard.connectors
        for name in ["Linear", "Sentry"] {
            let service = ConnectorService(named: name)
            store.connect("local", service, [try XCTUnwrap(ConnectorRules.target(service, claude))])
        }
        let ref = try XCTUnwrap(t.sent.last?["ref"])
        t.say(["op": "error", "for": "mcp.add", "ref": ref, "message": "no"])
        XCTAssertEqual(store.flow("local", "linear")?.step, .adding)
        XCTAssertEqual(store.flow("local", "sentry")?.step, .failed("no"))
        store.remove("local", claude, "one")
        store.remove("local", claude, "two")
        t.say(["op": "error", "for": "mcp.remove", "ref": t.sent.last?["ref"] ?? .null, "message": "no"])
        XCTAssertTrue(store.isRemoving("local", claude, "one"))
        XCTAssertFalse(store.isRemoving("local", claude, "two"))
    }

    func testASignInOnARemoteHostIsNotAwaitedByTheHub() {
        let (yard, t) = connected()
        for host in ["local", "box"] {
            yard.connectors.connect(host, ConnectorService(named: "linear"), [ConnectorTarget(kind: .auth, account: claude, server: "linear")])
            XCTAssertEqual(t.sent.last?["op"], "mcp.auth")
            XCTAssertEqual(t.sent.last?["ref"].isNull, host != "local")
        }
    }

    func testComingBackFromTheBrowserNoticesTheConnection() throws {
        let (yard, t) = connected()
        let store = yard.connectors
        t.say(["op": "mcp", "engine": "claude", "account": "default", "servers": [["name": "linear", "status": "needs-auth", "source": "user"]]])
        let service = store.service("local", named: "Linear", for: claude)
        store.connect("local", service, [try XCTUnwrap(ConnectorRules.target(service, claude))])
        t.say(["op": "mcp.auth", "engine": "claude", "account": "default", "server": "linear", "state": "open", "url": "https://linear.app/oauth"])
        t.onClosed?("gone")
        t.sent = []
        t.say(["op": "snapshot"])
        XCTAssertTrue(ops(t).contains("mcp.status"))
        t.say(["op": "mcp", "engine": "claude", "account": "default", "servers": [["name": "linear", "status": "connected", "source": "user"]]])
        XCTAssertEqual(store.flow("local", "linear")?.step, .done)
    }

    func testACheckCutShortIsAskedAgain() {
        let (yard, t) = connected()
        let account = yard.connectors.accounts("local")[0]
        yard.connectors.check("local", [account])
        yard.refresh()
        XCTAssertNotEqual(yard.connectors.listing("local", account)?.loading, true)
        t.say(["op": "snapshot", "sessions": []])
        t.sent = []
        yard.connectors.check("local", [account])
        XCTAssertTrue(ops(t).contains("mcp.status"))
    }

    func testAPastedAddressIsNoticedAfterADrop() throws {
        let (yard, t) = connected()
        let account = yard.connectors.accounts("local")[0], linear = ConnectorService(named: "linear")
        yard.connectors.connect("local", linear, [ConnectorTarget(kind: .auth, account: account, server: "linear")])
        t.say(["op": "mcp.auth", "engine": "claude", "server": "linear", "state": "open", "url": "https://linear.app/ok", "paste": true])
        yard.connectors.paste("local", "linear", "http://localhost:1/callback?code=x")
        t.onClosed?("gone")
        t.say(["op": "snapshot", "sessions": []])
        t.say(["op": "mcp", "engine": "claude", "servers": [["name": "linear", "status": "connected"]]])
        XCTAssertEqual(yard.connectors.flow("local", "linear")?.step, .done)
    }

    func testRemovingShowsWhyItFailed() {
        let (yard, t) = connected()
        let store = yard.connectors
        store.remove("local", claude, "linear")
        XCTAssertTrue(store.isRemoving("local", claude, "linear"))
        t.say(["op": "mcp.change", "engine": "claude", "account": "default", "name": "linear", "state": "failed", "error": "nope"])
        XCTAssertFalse(store.isRemoving("local", claude, "linear"))
        XCTAssertEqual(store.problem("local", claude, "linear"), "nope")
    }

    func testAMateGainsAConnectorWithoutLosingItsOthers() async throws {
        let (yard, t) = connected()
        let mate = try XCTUnwrap(yard.agents.first)
        async let result = yard.setConnector(["linear"], on: true, for: mate)
        try await Task.sleep(for: .milliseconds(30))
        XCTAssertEqual(t.sent.last?["agent"]["mcp"], ["github", "linear"])
        t.say(["op": "agent.saved", "ref": t.sent.last?["ref"] ?? .null])
        let refusal = await result
        XCTAssertNil(refusal)
    }
}
