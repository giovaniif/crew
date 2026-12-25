import XCTest
@testable import Crew

private final class StubGate: URLProtocol {
    nonisolated(unsafe) static var answer: (URLRequest) -> (Int, [String: String], String) = { _ in (500, [:], "") }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let (status, headers, body) = Self.answer(request)
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: headers)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

@MainActor
final class HostLoginTests: XCTestCase {
    private let host = URL(string: "https://yard.test")!
    private let page = ["Content-Type": "text/html; charset=utf-8"]

    override func tearDown() async throws { HostLogin.forget(host.absoluteString) }

    private func cookie(_ header: String, from url: String = "https://yard.test") throws -> LoginCookie {
        LoginCookie(try XCTUnwrap(HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: URL(string: url)!).first))
    }

    private func ask(_ cookies: [LoginCookie] = [], _ answer: @escaping (URLRequest) -> (Int, [String: String], String)) async throws -> HealthCheck.Answer {
        StubGate.answer = answer
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubGate.self]
        return try await HealthCheck.run(host, cookies: cookies, session: URLSession(configuration: configuration))
    }

    func testACookieGoesOnlyWhereItsSiteSentIt() throws {
        let own = try cookie("gate=1; Path=/; Secure")
        XCTAssertTrue(own.goes(to: URL(string: "https://yard.test/ws")!))
        for other in ["https://evil.test/ws", "https://sub.yard.test/ws", "https://notyard.test/ws", "http://yard.test/ws"] {
            XCTAssertFalse(own.goes(to: URL(string: other)!), other)
        }
        let shared = try cookie("sso=1; Domain=example.test; Path=/", from: "https://crew.example.test")
        XCTAssertTrue(shared.goes(to: URL(string: "https://crew.example.test/health")!))
        XCTAssertFalse(shared.goes(to: URL(string: "https://badexample.test/health")!))
        let deep = try cookie("deep=1; Path=/admin")
        XCTAssertFalse(deep.goes(to: URL(string: "https://yard.test/administrator")!))
        XCTAssertFalse(deep.goes(to: URL(string: "https://yard.test/ws")!))
        let old = try cookie("old=1; Path=/; Max-Age=60")
        XCTAssertFalse(old.goes(to: host, now: .now.addingTimeInterval(120)))
    }

    func testASignInPageIsToldFromCrewAndFromAFailure() async throws {
        let page = self.page
        let gate = try await ask { _ in (401, page, "<form>") }
        XCTAssertEqual(gate, .signIn)
        let redirect = try await ask { _ in (302, ["Location": "https://login.test/"], "") }
        XCTAssertEqual(redirect, .signIn)
        let served = try await ask { _ in (200, page, "<form>") }
        XCTAssertEqual(served, .signIn)
        let basic = try await ask { _ in (401, ["WWW-Authenticate": "Basic realm=\"x\""], "") }
        XCTAssertEqual(basic, .passwordPrompt)
        let crew = try await ask { _ in (200, ["Content-Type": "text/plain"], "yardd 1.2.3 abc") }
        XCTAssertEqual(crew, .crew("1.2.3 abc"))
        do {
            _ = try await ask { _ in (502, page, "Bad gateway") }
            XCTFail("a broken host is not a sign-in page")
        } catch {}
    }

    func testTheSignInIsSentToTheHost() async throws {
        let answer = try await ask([cookie("gate=let-me-in; Path=/; Secure; HttpOnly"), cookie("other=1; Path=/admin")]) { request in
            request.value(forHTTPHeaderField: "Cookie") == "gate=let-me-in" ? (200, [:], "yardd 1") : (401, [:], "")
        }
        XCTAssertEqual(answer, .crew("1"))
    }

    func testARenewedCookieReplacesTheOldOneAndForgettingDeletesIt() throws {
        HostLogin.save([try cookie("gate=one; Path=/"), try cookie("theme=dark; Path=/")], for: host)
        let response = try XCTUnwrap(HTTPURLResponse(url: host, statusCode: 101, httpVersion: nil, headerFields: ["Set-Cookie": "gate=two; Path=/"]))
        HostLogin.renew(from: response, for: host)
        XCTAssertEqual(HostLogin.cookies(for: host).map(\.value).sorted(), ["dark", "two"])
        let other = URL(string: "https://other.test")!
        HostLogin.renew(from: response, for: other)
        XCTAssertTrue(HostLogin.cookies(for: other).isEmpty)
        HostLogin.forget(host.absoluteString)
        XCTAssertTrue(HostLogin.cookies(for: host).isEmpty)
    }

    func testTheKeychainKeepsTheSignIn() throws {
        let saved = [try cookie("gate=one; Path=/; Max-Age=3600")]
        let status = HostLogin.save(saved, for: host)
        try XCTSkipIf(status == errSecMissingEntitlement, "an unsigned simulator build has no Keychain")
        XCTAssertEqual(status, errSecSuccess)
        HostLogin.dropMemory()
        XCTAssertEqual(HostLogin.cookies(for: host).map(\.value), ["one"])
    }
}
