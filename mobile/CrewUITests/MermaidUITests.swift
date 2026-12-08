import XCTest

final class MermaidUITests: XCTestCase {
    @MainActor
    func testDiagramRendersFromTheBundleAndSourceRemainsReadable() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-screen", "artifact:d-canvas:reconnect"]
        app.launch()

        XCTAssertTrue(app.navigationBars["Session start, end to end"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.staticTexts["Pinch to zoom"].waitForExistence(timeout: 20))
        let webView = app.webViews.firstMatch
        XCTAssertTrue(webView.waitForExistence(timeout: 5))
        webView.pinch(withScale: 2, velocity: 1)
        webView.swipeUp()

        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "Mermaid diagram after pinch and pan"
        screenshot.lifetime = .keepAlways
        add(screenshot)

        app.buttons["Source"].tap()
        let source = app.staticTexts["mermaid-source"]
        XCTAssertTrue(source.waitForExistence(timeout: 5))
        XCTAssertTrue(source.label.contains("sequenceDiagram"))
        XCTAssertTrue(source.label.contains("WebSocket push"))
    }
}
