import XCTest

final class HomeFeedUITests: XCTestCase {
    @MainActor
    func testAllPillHasRoomAtTheStartOfTheScroller() {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-screen", "home"]
        app.launch()

        let all = app.buttons["All"]
        XCTAssertTrue(all.waitForExistence(timeout: 15))
        let scroller = app.scrollViews.containing(.button, identifier: "All").firstMatch
        XCTAssertTrue(scroller.exists)
        XCTAssertGreaterThanOrEqual(all.frame.minX - scroller.frame.minX, 8)
        all.tap()
        XCTAssertTrue(app.descendants(matching: .any)["slack-row-C01"].firstMatch.exists)
    }

    @MainActor
    func testReportBugFromSlackIncludesTheScreen() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-screen", "home"]
        app.launch()

        let conversation = app.descendants(matching: .any)["slack-row-C01"].firstMatch
        XCTAssertTrue(conversation.waitForExistence(timeout: 15))
        conversation.tap()
        let report = app.buttons["Report a bug"]
        XCTAssertTrue(report.waitForExistence(timeout: 10))
        report.tap()

        XCTAssertTrue(app.navigationBars["Report a bug"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.images["Screenshot of this screen"].exists)
        let preview = XCTAttachment(screenshot: app.screenshot())
        preview.name = "iPhone bug report preview"
        preview.lifetime = .keepAlways
        add(preview)
        let note = app.textViews["bug-report-note"]
        note.tap()
        note.typeText("Test report from Slack")
        app.buttons["Send report"].tap()
        XCTAssertTrue(app.alerts["Report sent"].waitForExistence(timeout: 10))
        app.alerts.buttons["OK"].tap()
        XCTAssertTrue(app.navigationBars["#deploys"].exists)
    }

    @MainActor
    func testHomeOpensSlackAndComposeOffersAllThreeActions() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-screen", "home"]
        app.launch()

        let slack = app.descendants(matching: .any).matching(identifier: "slack-row-C01").firstMatch
        XCTAssertTrue(slack.waitForExistence(timeout: 15))
        XCTAssertTrue(app.searchFields.firstMatch.exists || app.buttons["Search"].exists)
        slack.tap()
        let conversation = app.navigationBars["#deploys"]
        XCTAssertTrue(conversation.waitForExistence(timeout: 10))
        XCTAssertTrue(app.textFields["slack-conversation-C01"].exists)

        // The conversation uses the detail column, so going back returns to the mixed feed.
        let back = conversation.buttons["BackButton"]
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
        let prompt = app.descendants(matching: .any).matching(identifier: "prompt-composer").firstMatch
        XCTAssertTrue(prompt.waitForExistence(timeout: 5))
        prompt.tap()
        prompt.typeText("/rev")
        let skill = app.buttons["skill-review"]
        XCTAssertTrue(skill.waitForExistence(timeout: 5))
        skill.tap()
        XCTAssertTrue((prompt.value as? String)?.hasPrefix("/review ") == true)
    }
}
