import SwiftUI

struct MermaidArtifactView: View {
    let reference: ArtifactReference
    let yard: Yard
    @Environment(\.colorScheme) private var colorScheme
    @State private var result: Result<MermaidDocument, YardError>?
    @State private var tab = Tab.diagram
    @State private var renderState = MermaidRenderState.drawing
    @State private var retry = 0

    private enum Tab: Hashable { case diagram, source }

    private struct LoadRequest: Equatable {
        let reference: ArtifactReference
        let attempt: Int
    }

    private var latest: ArtifactReference {
        for item in yard.items(reference.sessionId) {
            if case .artifact(_, let updated, _) = item, updated.id == reference.id { return updated }
        }
        return reference
    }

    var body: some View {
        let request = LoadRequest(reference: latest, attempt: retry)
        Group {
            switch result {
            case .success(let document):
                viewer(document)
            case .failure(let error):
                ContentUnavailableView {
                    Label("Couldn’t open Mermaid diagram", systemImage: "arrow.triangle.branch")
                } description: {
                    Text(error.message)
                } actions: {
                    Button("Retry") { retry += 1 }
                }
            case nil:
                ProgressView("Loading diagram")
            }
        }
        .task(id: request) {
            let reply = await yard.loadArtifact(request.reference)
            guard !Task.isCancelled else { return }
            result = reply.flatMap { artifact in
                if let document = MermaidDocument(artifact) { return .success(document) }
                return .failure(YardError("This artifact has no Mermaid source."))
            }
        }
    }

    private func viewer(_ document: MermaidDocument) -> some View {
        VStack(spacing: 12) {
            Picker("Mermaid view", selection: $tab) {
                Text("Diagram").tag(Tab.diagram)
                Text("Source").tag(Tab.source)
            }
            .pickerStyle(.segmented)

            ZStack(alignment: .bottomTrailing) {
                MermaidWebView(source: document.source, darkMode: colorScheme == .dark) { state in
                    renderState = state
                }
                .clipShape(RoundedRectangle(cornerRadius: 19))
                .opacity(tab == .diagram ? 1 : 0)
                .allowsHitTesting(tab == .diagram)
                .accessibilityHidden(tab != .diagram)

                if tab == .source {
                    ScrollView([.vertical, .horizontal]) {
                        Text(verbatim: document.source)
                            .font(.system(.body, design: .monospaced))
                            .textSelection(.enabled)
                            .accessibilityIdentifier("mermaid-source")
                            .fixedSize(horizontal: true, vertical: true)
                            .padding(12)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    .background(.quaternary, in: RoundedRectangle(cornerRadius: 19))
                } else if renderState == .ready {
                    Label("Pinch to zoom", systemImage: "arrow.up.left.and.arrow.down.right")
                        .font(.footnote.weight(.medium))
                        .padding(8)
                        .background(.regularMaterial, in: Capsule())
                        .padding(8)
                        .allowsHitTesting(false)
                } else if renderState == .drawing {
                    ProgressView("Drawing diagram")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .allowsHitTesting(false)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if case .failed(let detail, let line, let hasPreview) = renderState {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: "exclamationmark.triangle")
                    VStack(alignment: .leading, spacing: 4) {
                        Text(line.map { "Line \($0): \(detail)" } ?? detail)
                            .font(.subheadline.weight(.medium))
                        if hasPreview {
                            Text("Showing the last diagram that rendered.").font(.footnote)
                        }
                    }
                    Spacer(minLength: 0)
                    if tab == .diagram {
                        Button("Source") { tab = .source }
                    }
                }
                .padding(12)
                .background(Color.orange.opacity(0.15), in: RoundedRectangle(cornerRadius: 14))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }
}
