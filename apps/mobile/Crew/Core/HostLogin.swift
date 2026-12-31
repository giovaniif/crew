import Foundation
import Security

struct LoginCookie: Codable, Equatable, Sendable {
    let name: String
    let value: String
    let domain: String
    let path: String
    let expires: Date?

    init(_ cookie: HTTPCookie) {
        name = cookie.name
        value = cookie.value
        domain = cookie.domain.lowercased()
        path = cookie.path
        expires = cookie.expiresDate
    }

    func goes(to url: URL, now: Date = .now) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return false }
        if let expires, expires <= now { return false }
        let bare = domain.hasPrefix(".") ? String(domain.dropFirst()) : domain
        guard host == bare || (domain.hasPrefix(".") && host.hasSuffix("." + bare)) else { return false }
        let target = url.path.isEmpty ? "/" : url.path
        return target == path || target.hasPrefix(path.hasSuffix("/") ? path : path + "/")
    }

    func replaces(_ other: LoginCookie) -> Bool {
        name == other.name && domain == other.domain && path == other.path
    }
}

@MainActor
enum HostLogin {
    private static let service = "sh.giovani.switchyard.mobile.host-login"
    private static var known: [String: [LoginCookie]] = [:]

    static func cookies(for host: URL) -> [LoginCookie] {
        let account = host.absoluteString
        if let cookies = known[account] { return cookies }
        var query = item(account)
        query[kSecReturnData as String] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data,
              let cookies = try? JSONDecoder().decode([LoginCookie].self, from: data) else { return [] }
        known[account] = cookies
        return cookies
    }

    @discardableResult
    static func save(_ cookies: [LoginCookie], for host: URL) -> OSStatus {
        let account = host.absoluteString
        known[account] = cookies
        guard let data = try? JSONEncoder().encode(cookies) else { return errSecParam }
        var added = item(account)
        SecItemDelete(added as CFDictionary)
        added[kSecValueData as String] = data
        added[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(added as CFDictionary, nil)
    }

    static func forget(_ account: String) {
        known[account] = nil
        SecItemDelete(item(account) as CFDictionary)
    }

    static func dropMemory() { known = [:] }

    static func renew(from response: HTTPURLResponse, for host: URL) {
        let current = cookies(for: host)
        let next = renewed(current, by: response, from: host)
        if next != current { save(next, for: host) }
    }

    nonisolated static func renewed(_ current: [LoginCookie], by response: HTTPURLResponse, from url: URL) -> [LoginCookie] {
        guard !current.isEmpty, let headers = response.allHeaderFields as? [String: String] else { return current }
        let fresh = HTTPCookie.cookies(withResponseHeaderFields: headers, for: url).map(LoginCookie.init)
        return current.filter { old in !fresh.contains { $0.replaces(old) } } + fresh
    }

    private static func item(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }
}

extension URLRequest {
    mutating func signIn(with cookies: [LoginCookie], asIf url: URL) {
        httpShouldHandleCookies = false
        let sent = cookies.filter { $0.goes(to: url) }.map { "\($0.name)=\($0.value)" }
        if !sent.isEmpty { setValue(sent.joined(separator: "; "), forHTTPHeaderField: "Cookie") }
    }
}

final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest) async -> URLRequest? { nil }
}

enum HealthCheck {
    enum Answer: Equatable {
        case crew(String)
        case signIn
        case passwordPrompt
    }

    static func run(_ host: URL, cookies: [LoginCookie] = [], session: URLSession = .shared) async throws -> (answer: Answer, cookies: [LoginCookie]) {
        let (health, body, renewed) = try await ask(host.appendingPathComponent("health"), cookies, session)
        guard let answer = read(health, body) else { throw URLError(.badServerResponse) }
        guard case .crew = answer else { return (answer, cookies) }
        let (socket, page, latest) = try await ask(host.appendingPathComponent("ws"), renewed, session)
        switch read(socket, page) {
        case .signIn: return (.signIn, cookies)
        case .passwordPrompt: return (.passwordPrompt, cookies)
        case .crew, nil: return (answer, latest)
        }
    }

    private static func ask(_ url: URL, _ cookies: [LoginCookie], _ session: URLSession) async throws -> (HTTPURLResponse, Data, [LoginCookie]) {
        var request = URLRequest(url: url)
        request.timeoutInterval = 15
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.signIn(with: cookies, asIf: url)
        let (data, response) = try await session.data(for: request, delegate: NoRedirects())
        guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (response, data, HostLogin.renewed(cookies, by: response, from: url))
    }

    static func read(_ response: HTTPURLResponse, _ body: Data) -> Answer? {
        switch response.statusCode {
        case 200:
            if let text = String(data: body, encoding: .utf8), text.hasPrefix("yardd ") {
                return .crew(String(text.dropFirst(6)).trimmingCharacters(in: .whitespacesAndNewlines))
            }
            return response.mimeType == "text/html" ? .signIn : nil
        case 401:
            let asks = response.value(forHTTPHeaderField: "WWW-Authenticate")?.lowercased() ?? ""
            return asks.hasPrefix("basic") || asks.hasPrefix("digest") ? .passwordPrompt : .signIn
        case 301, 302, 303, 307, 308, 403: return .signIn
        default: return nil
        }
    }
}
