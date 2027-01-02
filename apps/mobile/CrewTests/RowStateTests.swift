import SwiftUI
import XCTest
@testable import Crew

@MainActor
final class RowStateTests: XCTestCase {
    private func states() throws -> JSON {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "row-states", withExtension: "json"))
        return try XCTUnwrap(JSON.parse(Data(contentsOf: url)))
    }

    private func session(_ fields: JSON, _ more: [String: JSON] = [:]) throws -> SessionMeta {
        let whole: [String: JSON] = ["id": "s", "status": "idle"]
        return try XCTUnwrap(SessionMeta(.object(whole.merging(fields.object ?? [:]) { $1 }.merging(more) { $1 })))
    }

    func testSessionsReadTheSameAsOnTheWeb() throws {
        let cases = try states()["sessions"].list
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let state = try session(c["session"]).rowState(online: c["online"].bool == true)
            XCTAssertEqual(state.rawValue, c["state"].text, c["name"].text)
        }
    }

    func testMatesReadTheSameAsOnTheWeb() throws {
        let cases = try states()["mates"].list
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let chat = c["chat"].object == nil ? nil : try session(c["chat"], ["id": "chat"])
            let tasks = try c["tasks"].list.compactMap { OpenTask(try session($0)) }
            let fields: [String: JSON] = ["id": "mate", "name": "Mate"]
            let mate = try XCTUnwrap(AgentInfo(.object(fields.merging(c["agent"].object ?? [:]) { $1 })))
            XCTAssertEqual(mate.rowState(chat: chat, tasks: tasks, online: true).rawValue, c["state"].text, c["name"].text)
        }
    }

    func testEveryFaceHasEyesThatStandOutFromWhatIsBehindThem() throws {
        for face in AgentRules.faces {
            let renderer = ImageRenderer(content: MateFace(color: "rose", face: face, size: 100))
            renderer.scale = 1
            let image = try XCTUnwrap(renderer.cgImage)
            let eye = try brightness(image, x: 35, y: 45)
            let around = try brightness(image, x: 28, y: 45)
            XCTAssertGreaterThan(abs(eye - around), 0.25, face)
        }
    }

    private func brightness(_ image: CGImage, x: Int, y: Int) throws -> Double {
        var pixel = [UInt8](repeating: 0, count: 4)
        let context = try XCTUnwrap(CGContext(data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: -x, y: y - image.height + 1, width: image.width, height: image.height))
        return (0.299 * Double(pixel[0]) + 0.587 * Double(pixel[1]) + 0.114 * Double(pixel[2])) / 255
    }
}
