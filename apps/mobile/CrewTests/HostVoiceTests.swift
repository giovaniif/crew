import XCTest
@testable import Crew

@MainActor
final class HostVoiceTests: XCTestCase {
    private var sent: [JSON] = []

    private func status(installed: Bool = true, language: String = "pt", download: JSON = .null) -> JSON {
        ["op": "voice.status", "voice": ["available": false, "language": .string(language),
                                         "live": ["installed": .bool(installed), "languages": ["pt", "en"], "sizeMb": 831, "download": download]]]
    }

    private func host(_ replies: [String: JSON], others: [String] = []) -> HostVoice {
        let host = HostVoice()
        host.send = { [weak self] in self?.sent.append($0) }
        host.ask = { replies[$0["host"].string ?? "local"] ?? ["op": "error"] }
        host.others = { others }
        return host
    }

    func testTheNearestHostThatHearsIsUsed() async {
        let near = host(["local": status()])
        await near.refresh()
        XCTAssertEqual(near.place, HostVoice.Place(host: "local", language: "pt"))
        XCTAssertEqual(near.language, "pt")

        let far = host(["local": status(installed: false), "mac": status(language: "auto")], others: ["mac"])
        await far.refresh()
        XCTAssertEqual(far.place?.host, "mac")
        XCTAssertNil(far.language)
        XCTAssertEqual(far.status?.live?.sizeMb, 831)
        far.warm()
        XCTAssertEqual(sent.last?["host"].string, "mac")

        let none = host(["local": status(language: "ja")])
        await none.refresh()
        XCTAssertNil(none.place)
        XCTAssertEqual(none.language, "ja")
        XCTAssertNil(none.listen { _ in })

        let loading = host(["local": status(download: ["received": 200, "total": 800])])
        await loading.refresh()
        XCTAssertEqual(loading.status?.live?.progress, 0.25)
        XCTAssertNil(loading.place)
    }

    func testWordsArriveWhileTalking() async throws {
        let host = host(["local": status()])
        await host.refresh()
        var heard: [String] = []
        var transcript = Transcript()
        let id = try XCTUnwrap(host.listen { msg in
            if transcript.hear(msg) { heard.append(transcript.results.map(\.text).joined(separator: " ")) } else { heard.append(msg["kind"].text) }
        })
        host.audio(id, "AAAA")
        XCTAssertTrue(host.take(["op": "voice.live", "id": .string(id), "kind": "partial", "segment": 0, "text": "oi"]))
        XCTAssertTrue(host.take(["op": "voice.live", "id": .string(id), "kind": "final", "segment": 0, "text": "oi tudo"]))
        XCTAssertTrue(host.take(["op": "voice.live", "id": .string(id), "kind": "partial", "segment": 1, "text": "bem"]))
        XCTAssertTrue(host.take(["op": "voice.live", "id": "someone-else", "kind": "partial", "segment": 0, "text": "no"]))
        host.finish(id)
        XCTAssertTrue(host.take(["op": "voice.live", "id": .string(id), "kind": "done"]))
        host.audio(id, "AAAA")
        XCTAssertEqual(heard, ["oi", "oi tudo", "oi tudo bem", "done"])
        XCTAssertEqual(sent.map { $0["op"].text }, ["voice.live.start", "voice.live.audio", "voice.live.stop"])
        XCTAssertFalse(host.take(["op": "session"]))
    }

    func testALostConnectionEndsEveryLine() async {
        let host = host(["local": status()])
        await host.refresh()
        var ends = 0
        _ = host.listen { if $0["kind"].text == "error" { ends += 1 } }
        _ = host.speak("oi", voice: 0, speed: 1) { if $0["kind"].text == "error" { ends += 1 } }
        host.lost(host: "mac")
        XCTAssertEqual(ends, 0)
        XCTAssertNotNil(host.place)
        host.lost()
        XCTAssertEqual(ends, 2)
        XCTAssertNil(host.place)
        XCTAssertNil(host.status)
    }

    func testADroppedHostIsNotShownAsInUse() async {
        let host = host(["local": status(installed: false), "mac": status()], others: ["mac"])
        await host.refresh()
        XCTAssertEqual(host.status?.hears, true)
        host.lost(host: "mac")
        XCTAssertNil(host.status)
        XCTAssertEqual(host.language, "pt")
    }

    func testADownloadIsFollowedWhileAnotherHostHears() async {
        let host = HostVoice()
        var asked = 0
        host.others = { ["mac"] }
        host.ask = { [self] message in
            if message["host"].string == "mac" { return status() }
            asked += 1
            return asked < 3 ? status(installed: false, download: ["received": 200, "total": 800]) : status()
        }
        await host.watch(every: .milliseconds(1))
        XCTAssertEqual(asked, 3)
        XCTAssertEqual(host.place?.host, "local")
    }

    func testTheReaderPlaysInOrderAndCatchesUp() async {
        let host = host(["local": status()])
        await host.refresh()
        var played: [Int] = []
        var caughtUp: [Bool] = []
        var unread: [String] = []
        let reader = HostReader(host: host, voice: 3, speed: 1.2, play: { played.append($0.count) }, caughtUp: { caughtUp.append($0) }, failed: { unread.append($0) })
        reader.add("Pronto. Os testes passaram.")
        let asked = sent.filter { $0["op"].text == "voice.speak" }
        XCTAssertEqual(asked.map { $0["text"].text }, ["Pronto.", "Os testes passaram."])
        XCTAssertEqual(asked.first?["voice"].int, 3)
        XCTAssertEqual(asked.first?["language"].string, "pt")
        for line in asked {
            _ = host.take(["op": "voice.audio", "id": line["id"], "kind": "audio", "rate": 24000, "data": .string(Pcm.encode([0, 0.5, -0.5]))])
            _ = host.take(["op": "voice.audio", "id": line["id"], "kind": "spoken"])
        }
        XCTAssertEqual(played, [3, 3])
        XCTAssertEqual(caughtUp, [false, true])

        reader.add("Mais uma coisa.")
        host.lost()
        XCTAssertEqual(unread, ["Mais uma coisa."])
        reader.add("Nada.")
        XCTAssertEqual(unread.count, 1)
    }

    func testHushTellsTheHostToStop() async {
        let host = host(["local": status()])
        await host.refresh()
        let reader = HostReader(host: host, voice: 0, speed: 1, play: { _ in }, caughtUp: { _ in }, failed: { _ in XCTFail("hushed") })
        reader.add("Uma frase.")
        reader.hush()
        XCTAssertEqual(sent.last?["op"].string, "voice.speak.cancel")
        host.lost()
    }

    func testSoundKeepsItsShape() {
        let samples: [Float] = [0, 0.25, -0.25, 1, -1]
        for (a, b) in zip(samples, Pcm.decode(Pcm.encode(samples))) { XCTAssertEqual(a, b, accuracy: 0.001) }
        XCTAssertEqual(Pcm.decode("not base64!"), [])
        XCTAssertEqual(Pcm.decode(""), [])

        var down = Downsampler(from: 48_000)
        let tone = (0..<48_000).map { Float(sin(2 * .pi * 440 * Double($0) / 48_000)) }
        var out: [Float] = []
        for start in stride(from: 0, to: tone.count, by: 1_000) {
            tone[start..<min(tone.count, start + 1_000)].withUnsafeBufferPointer { out += down.push($0) }
        }
        XCTAssertEqual(out.count, 16_000, accuracy: 1)
        let crossings = zip(out, out.dropFirst()).filter { $0 < 0 && $1 >= 0 }.count
        XCTAssertEqual(crossings, 440, accuracy: 1)
    }
}
