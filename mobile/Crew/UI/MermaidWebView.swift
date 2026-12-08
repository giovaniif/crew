import SwiftUI
import WebKit

struct MermaidWebView: UIViewRepresentable {
    let source: String
    let darkMode: Bool
    let onRender: (MermaidRenderState) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.contentInsetAdjustmentBehavior = .never
        context.coordinator.load(view)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.onRender = onRender
        context.coordinator.update(Request(source: source, darkMode: darkMode), in: view)
    }

    struct Request: Equatable {
        let source: String
        let darkMode: Bool
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        var onRender: ((MermaidRenderState) -> Void)?
        private let page = Bundle.main.url(forResource: "CrewMermaid", withExtension: "html")
        private var loaded = false
        private var pending: Request?
        private var requested: Request?
        private var rendering: Task<Void, Never>?

        func load(_ view: WKWebView) {
            guard let page else {
                Task { onRender?(.unavailable) }
                return
            }
            view.loadFileURL(page, allowingReadAccessTo: page)
        }

        func update(_ request: Request, in view: WKWebView) {
            pending = request
            render(in: view)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            loaded = true
            render(in: webView)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
            onRender?(.unavailable)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
            onRender?(.unavailable)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            onRender?(.unavailable)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction
        ) async -> WKNavigationActionPolicy {
            let isPage = navigationAction.request.url?.standardizedFileURL == page?.standardizedFileURL
            return isPage && navigationAction.targetFrame?.isMainFrame == true ? .allow : .cancel
        }

        private func render(in view: WKWebView) {
            guard loaded, let pending, pending != requested else { return }
            requested = pending
            rendering?.cancel()
            rendering = Task { [weak self, weak view] in
                guard let view, !Task.isCancelled else { return }
                self?.onRender?(.drawing)
                let state: MermaidRenderState
                do {
                    let result = try await view.callAsyncJavaScript(
                        "return renderDiagram(source, darkMode)",
                        arguments: ["source": pending.source, "darkMode": pending.darkMode],
                        in: nil, contentWorld: .page
                    )
                    state = MermaidRenderState(JSON(any: result ?? NSNull()))
                } catch {
                    state = .unavailable
                }
                if !Task.isCancelled { self?.onRender?(state) }
            }
        }
    }
}
