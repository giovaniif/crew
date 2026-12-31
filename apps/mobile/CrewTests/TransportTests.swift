import XCTest
@testable import Crew

final class TransportTests: XCTestCase {
    func testAPackedMessageIsRead() throws {
        let packed = try XCTUnwrap(Data(base64Encoded: "q1bKL1CyUspIzcnJV9JRylOyMtdRKkmtKAEKJhellisMA0KpFgA="))
        let message = try XCTUnwrap(WebSocketTransport.unpack(packed))
        XCTAssertEqual(message["op"], "hello")
        XCTAssertEqual(message["n"], 7)
        XCTAssertEqual(message["text"].text, String(repeating: "crew ", count: 40))
    }

    func testAnythingElseIsIgnored() {
        XCTAssertNil(WebSocketTransport.unpack(Data([1, 2, 3])))
    }

    func testASignInPageInPlaceOfTheSocketIsLookedInto() {
        XCTAssertEqual(WebSocketTransport.meaning(of: 200), .refused(200))
        XCTAssertEqual(WebSocketTransport.meaning(of: 403), .refused(403))
        XCTAssertEqual(WebSocketTransport.meaning(of: 302), .signInEnded)
        for dropped in [nil, 101, 502] as [Int?] {
            XCTAssertEqual(WebSocketTransport.meaning(of: dropped), .dropped)
        }
    }
}
