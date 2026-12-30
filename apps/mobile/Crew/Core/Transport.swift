import Foundation

@MainActor
protocol YardTransport: AnyObject {
    var onMessage: ((JSON) -> Void)? { get set }
    var onClosed: ((String?) -> Void)? { get set }
    func start()
    func probe(within seconds: Double)
    func stop()
    func finish(with message: JSON)
    func send(_ msg: JSON)
}

extension YardTransport {
    func finish(with message: JSON) { send(message); stop() }
    func probe(within seconds: Double) {}
    func probe() { probe(within: 5) }
}

@MainActor
final class WebSocketTransport: NSObject, YardTransport, URLSessionWebSocketDelegate {
    var onMessage: ((JSON) -> Void)?
    var onClosed: ((String?) -> Void)?
    var onSignIn: ((Bool) -> Void)?

    private let host: URL
    private var session: URLSession?
    private var task: URLSessionWebSocketTask?
    private var pinger: Task<Void, Never>?
    private var refusal: Task<Void, Never>?
    private var generation = 0
    private var probeDeadline: Task<Void, Never>?
    private var probeID = 0
    private var probeSeconds = 0.0

    func probe(within seconds: Double) {
        guard let task, probeDeadline == nil || seconds < probeSeconds else { return }
        probeDeadline?.cancel()
        probeSeconds = seconds
        let gen = generation
        probeID += 1
        let id = probeID
        probeDeadline = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            self?.closed("The host stopped responding.", gen)
        }
        task.sendPing { [weak self] error in
            let failure = error.map(WebSocketTransport.describe)
            Task { @MainActor in
                guard let self, self.generation == gen, self.probeID == id else { return }
                self.probeDeadline?.cancel()
                self.probeDeadline = nil
                if let failure { self.closed(failure, gen) }
            }
        }
    }

    init(host: URL) { self.host = host }

    func start() {
        stop()
        generation += 1
        let gen = generation
        var components = URLComponents(url: host, resolvingAgainstBaseURL: false)!
        components.scheme = "wss"
        components.path = "/ws"
        components.queryItems = [URLQueryItem(name: "light", value: "1")]
        var request = URLRequest(url: components.url!)
        request.setValue(origin, forHTTPHeaderField: "Origin")
        request.timeoutInterval = 20
        request.signIn(with: HostLogin.cookies(for: host), asIf: host.appendingPathComponent("ws"))
        let session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)
        self.session = session
        let task = session.webSocketTask(with: request)
        task.maximumMessageSize = 64 * 1024 * 1024
        self.task = task
        task.resume()
        receive(task, gen)
    }

    private var origin: String {
        let port = host.port.map { ":\($0)" } ?? ""
        return "https://\(host.host ?? "")\(port)"
    }

    private func receive(_ task: URLSessionWebSocketTask, _ gen: Int) {
        task.receive { [weak self] result in
            switch result {
            case .success(let message):
                Task.detached(priority: .userInitiated) { [weak self] in
                    let json: JSON?
                    switch message {
                    case .string(let text): json = JSON.parse(text)
                    case .data(let data): json = WebSocketTransport.unpack(data)
                    @unknown default: json = nil
                    }
                    await self?.received(json, gen)
                }
            case .failure(let error):
                let status = (task.response as? HTTPURLResponse)?.statusCode
                Task { @MainActor in self?.failed(error, status, gen) }
            }
        }
    }

    private func failed(_ error: Error, _ status: Int?, _ gen: Int) {
        guard generation == gen else { return }
        switch Self.meaning(of: status) {
        case .signInEnded: signInEnded(gen)
        case .refused(let status): refused(status, gen)
        case .dropped: closed(Self.describe(error), gen)
        }
    }

    enum Meaning: Equatable {
        case signInEnded
        case refused(Int)
        case dropped
    }

    nonisolated static func meaning(of status: Int?) -> Meaning {
        switch status {
        case 401, 301, 302, 303, 307, 308: return .signInEnded
        case let status? where status == 403 || (200..<300).contains(status): return .refused(status)
        default: return .dropped
        }
    }

    private func signInEnded(_ gen: Int) {
        onSignIn?(true)
        closed("Sign in to the host again.", gen)
    }

    private func refused(_ status: Int, _ gen: Int) {
        guard refusal == nil else { return }
        let host = host
        refusal = Task { [weak self] in
            let check = try? await HealthCheck.run(host, cookies: HostLogin.cookies(for: host))
            guard let self, !Task.isCancelled, self.generation == gen else { return }
            switch check?.answer {
            case .signIn: self.signInEnded(gen)
            case .crew:
                self.onSignIn?(false)
                self.closed(status == 403
                    ? "The host refused this app's connection (403). Add \(self.origin) to YARD_ALLOW_ORIGIN on the host."
                    : "Something in front of the host answered instead of Crew (\(status)). It must pass WebSockets on to Crew.", gen)
            case .passwordPrompt, nil: self.closed("The host refused this app's connection (\(status)).", gen)
            }
        }
    }

    nonisolated static func unpack(_ packed: Data) -> JSON? {
        (try? (packed as NSData).decompressed(using: .zlib)).flatMap { JSON.parse($0 as Data) }
    }

    private func received(_ json: JSON?, _ gen: Int) {
        guard generation == gen, let task else { return }
        if let json { onMessage?(json) }
        if generation == gen { receive(task, gen) }
    }

    private func closed(_ reason: String?, _ gen: Int) {
        guard generation == gen else { return }
        generation += 1
        refusal?.cancel()
        refusal = nil
        probeDeadline?.cancel()
        probeDeadline = nil
        pinger?.cancel()
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        session?.invalidateAndCancel()
        session = nil
        onClosed?(reason ?? "The connection closed.")
    }

    func finish(with message: JSON) {
        guard let socket = task, let previous = session else { stop(); return }
        task = nil
        session = nil
        stop()
        socket.send(.string(message.encoded())) { _ in
            socket.cancel(with: .goingAway, reason: nil)
            previous.invalidateAndCancel()
        }
    }

    func stop() {
        generation += 1
        refusal?.cancel()
        refusal = nil
        probeDeadline?.cancel()
        probeDeadline = nil
        pinger?.cancel()
        pinger = nil
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        session?.invalidateAndCancel()
        session = nil
    }

    func send(_ msg: JSON) {
        let gen = generation
        task?.send(.string(msg.encoded())) { [weak self] error in
            guard let error else { return }
            let reason = WebSocketTransport.describe(error)
            Task { @MainActor in self?.closed(reason, gen) }
        }
    }

    nonisolated func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        MainActor.assumeIsolated {
            guard webSocketTask === task else { return }
            let gen = generation
            if let response = webSocketTask.response as? HTTPURLResponse { HostLogin.renew(from: response, for: host) }
            onSignIn?(false)
            pinger = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(20))
                    guard let self, !Task.isCancelled, self.generation == gen else { return }
                    self.probe()
                }
            }
        }
    }

    nonisolated func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        MainActor.assumeIsolated {
            guard webSocketTask === task else { return }
            closed("The host closed the connection.", generation)
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        MainActor.assumeIsolated {
            guard task === self.task, let error else { return }
            failed(error, (task.response as? HTTPURLResponse)?.statusCode, generation)
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                                newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    nonisolated static func describe(_ error: Error) -> String {
        let ns = error as NSError
        guard ns.domain == NSURLErrorDomain else { return error.localizedDescription }
        switch ns.code {
        case NSURLErrorNotConnectedToInternet: return "You're offline."
        case NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost, NSURLErrorTimedOut:
            return "Can't reach the host. Check the address, and your private network if it needs one."
        case NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasBadDate, NSURLErrorSecureConnectionFailed:
            return "The host's HTTPS certificate isn't trusted."
        case NSURLErrorNetworkConnectionLost: return "The connection dropped."
        default: return error.localizedDescription
        }
    }
}
