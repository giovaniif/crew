import Foundation

struct MermaidDocument: Equatable {
    let source: String

    init?(_ artifact: CanvasArtifact) {
        guard artifact.reference.kind == "mermaid", let source = artifact.data["source"]?.string,
              !source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        self.source = source
    }
}

enum MermaidRenderState: Equatable {
    case drawing
    case ready
    case failed(detail: String, line: Int?, hasPreview: Bool)

    static let unavailable = Self.failed(detail: "The Mermaid renderer couldn’t open.", line: nil, hasPreview: false)

    init(_ reply: JSON) {
        if reply["ok"].bool == true {
            self = .ready
        } else if let detail = reply["detail"].string, !detail.isEmpty {
            let line = reply["line"].double.flatMap { Int(exactly: $0) }.flatMap { $0 > 0 ? $0 : nil }
            self = .failed(detail: detail, line: line, hasPreview: reply["hasPreview"].bool == true)
        } else {
            self = .unavailable
        }
    }
}
