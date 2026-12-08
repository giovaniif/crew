import XCTest
@testable import Crew

@MainActor
final class MermaidArtifactTests: XCTestCase {
    func testSourceDecodesAsLiteralTextAndRejectsAnEmptyDocument() throws {
        func artifact(source: JSON, kind: String = "mermaid") throws -> CanvasArtifact {
            try XCTUnwrap(CanvasArtifact([
                "id": "m", "sessionId": "s", "title": "Flow", "kind": .string(kind),
                "updatedAt": 3, "revision": 1, "data": ["source": source],
            ]))
        }

        let source = "flowchart TD\n  A[\"<script>alert(1)</script>\"] --> B"
        XCTAssertEqual(MermaidDocument(try artifact(source: .string(source)))?.source, source)
        XCTAssertNil(MermaidDocument(try artifact(source: " \n ")))
        XCTAssertNil(MermaidDocument(try artifact(source: 9)))
        XCTAssertNil(MermaidDocument(try artifact(source: .string(source), kind: "board")))
    }

    func testRendererReportsParserLineAndWhetherAPreviousDiagramIsVisible() {
        XCTAssertEqual(MermaidRenderState(["ok": true]), .ready)
        XCTAssertEqual(MermaidRenderState(["detail": "Unexpected token", "line": 7, "hasPreview": true]),
                       .failed(detail: "Unexpected token", line: 7, hasPreview: true))
        XCTAssertEqual(MermaidRenderState(["detail": "Unexpected error", "line": -1]),
                       .failed(detail: "Unexpected error", line: nil, hasPreview: false))
        XCTAssertEqual(MermaidRenderState(["detail": "Unexpected error", "line": 1.5]),
                       .failed(detail: "Unexpected error", line: nil, hasPreview: false))
        XCTAssertEqual(MermaidRenderState(.null), .unavailable)
    }
}
