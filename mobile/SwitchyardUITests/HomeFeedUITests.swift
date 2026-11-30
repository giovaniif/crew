import XCTest

final class HomeFeedUITests: XCTestCase {
    @MainActor
    func testHomeOpensSlackAndComposeOffersAllThreeActions() {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-screen", "home"]
        app.launch()

        let slack = app.descendants(matching: .any).matching(identifier: "slack-row-C01").firstMatch
        XCTAssertTrue(slack.waitForExistence(timeout: 15))
        slack.tap()
        XCTAssertTrue(app.staticTexts["Slack channel"].waitForExistence(timeout: 10))

        // The conversation uses the detail column, so going back returns to the mixed feed.
        let back = app.navigationBars.buttons.firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        back.tap()

        let compose = app.buttons["compose-menu"]
        XCTAssertTrue(compose.waitForExistence(timeout: 5))
        compose.tap()
        XCTAssertTrue(app.buttons["new-session"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Message in Slack"].exists)
        XCTAssertTrue(app.buttons["new-agent"].exists)

        app.buttons["new-session"].tap()
        XCTAssertTrue(app.navigationBars["New session"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Project"].exists)
    }
}
