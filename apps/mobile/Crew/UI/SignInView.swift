import SwiftUI
import WebKit

struct SignInRoute: Identifiable, Equatable {
    let host: URL
    var id: String { host.absoluteString }
}

struct SignInView: View {
    let host: URL
    @Environment(AppModel.self) private var app
    @State private var loading = true
    @State private var failure: String?

    var body: some View {
        NavigationStack {
            SignInPage(host: host, loading: $loading, failure: $failure) { cookies in
                app.signedIn(host, cookies: cookies)
            }
            .ignoresSafeArea(edges: .bottom)
            .overlay {
                if let failure {
                    ContentUnavailableView("The page didn't open", systemImage: "wifi.exclamationmark", description: Text(failure))
                        .background(.background)
                } else if loading {
                    ProgressView()
                }
            }
            .navigationTitle(host.host ?? "Sign in")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { app.signIn = nil }
                }
            }
        }
        .interactiveDismissDisabled()
    }
}

private struct SignInPage: UIViewRepresentable {
    let host: URL
    @Binding var loading: Bool
    @Binding var failure: String?
    let done: ([LoginCookie]) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.websiteDataStore.httpCookieStore.add(context.coordinator)
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.allowsLinkPreview = false
        view.load(URLRequest(url: host))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) { context.coordinator.page = self }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.websiteDataStore.httpCookieStore.remove(coordinator)
        coordinator.stop()
        view.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKHTTPCookieStoreObserver {
        var page: SignInPage
        private var checking: Task<Void, Never>?
        private var finished = false

        init(_ page: SignInPage) { self.page = page }

        func stop() {
            finished = true
            checking?.cancel()
        }

        func cookiesDidChange(in store: WKHTTPCookieStore) { check(store) }

        func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
            page.loading = false
            check(view.configuration.websiteDataStore.httpCookieStore)
        }

        func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { failed(error) }

        func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { failed(error) }

        private func failed(_ error: any Error) {
            page.loading = false
            let code = (error as NSError).code
            guard !finished, code != NSURLErrorCancelled, (error as NSError).domain == NSURLErrorDomain else { return }
            page.failure = WebSocketTransport.describe(error)
        }

        private func check(_ store: WKHTTPCookieStore) {
            guard !finished else { return }
            checking?.cancel()
            checking = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(300))
                guard let host = self?.page.host, !Task.isCancelled else { return }
                let health = host.appendingPathComponent("health")
                let socket = host.appendingPathComponent("ws")
                let cookies = await store.allCookies().map(LoginCookie.init).filter { $0.goes(to: health) || $0.goes(to: socket) }
                guard !cookies.isEmpty, let check = try? await HealthCheck.run(host, cookies: cookies), case .crew = check.answer,
                      let self, !Task.isCancelled, !self.finished else { return }
                self.finished = true
                self.page.done(check.cookies)
            }
        }
    }
}
