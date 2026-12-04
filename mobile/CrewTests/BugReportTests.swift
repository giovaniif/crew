import XCTest
@testable import Crew

final class BugReportTests: XCTestCase {
    func testRoutesLikeTheDesktopReporter() {
        let local = AgentInfo(["id": "local", "name": "Crew - Engineer", "instructions": "Handles bug reports."])!
        let remote = AgentInfo(["id": "box~fixer", "name": "Fixer", "host": "box"])!
        let named = AgentInfo(["id": "local-fixer", "name": "Engineer", "handle": "fixer"])!
        XCTAssertEqual(BugReport.recipient(in: [local, remote, named])?.id, named.id)
        XCTAssertEqual(BugReport.recipient(in: [local, remote])?.id, remote.id)
        XCTAssertEqual(BugReport.recipient(in: [local])?.id, local.id)
        XCTAssertNil(BugReport.recipient(in: []))
    }

    func testReportIncludesTheOriginalScreenAndTheTime() {
        let at = Date(timeIntervalSince1970: 0)
        let message = BugReport.message(note: "  Wrong channel\n", page: "#/slack/T01/C01?thread=123.456", at: at)
        XCTAssertEqual(message, """
        Bug report from the Crew app.

        Wrong channel

        Page: #/slack/T01/C01?thread=123.456
        Platform: iOS
        Sent: 1970-01-01T00:00:00Z
        """)
    }
}
