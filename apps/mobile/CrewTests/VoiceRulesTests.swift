import XCTest
@testable import Crew

final class VoiceRulesTests: XCTestCase {
    func testSpeakable() {
        XCTAssertEqual(VoiceRules.speakable("All tests pass. The build is green."), "All tests pass. The build is green.")
        XCTAssertEqual(VoiceRules.speakable("Here is the fix:\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\nThat's it."), "Here is the fix: Code block omitted. That's it.")
        XCTAssertEqual(VoiceRules.speakable("Start:\n```sh\nrm -rf build"), "Start: Code block omitted.")
        XCTAssertEqual(VoiceRules.speakable("Run `bun test` in `ui`."), "Run bun test in ui.")
        XCTAssertEqual(VoiceRules.speakable("See [the PR](https://github.com/x/y/pull/1) and https://example.com/a?b=c ![shot](a.png) now."), "See the PR and a link now.")
        XCTAssertEqual(VoiceRules.speakable("## Summary\n\n- **Fixed** the _flaky_ test\n- Removed ~~dead~~ code\n1. First\n> quoted line"),
                       "Summary. Fixed the flaky test. Removed dead code. First. quoted line")
        XCTAssertEqual(VoiceRules.speakable("Results:\n\n| Suite | Pass |\n|---|---|\n| ui | 120 |\n| yardd | 80 |\n\nAll good."), "Results: Table omitted. All good.")
        XCTAssertEqual(VoiceRules.speakable("Press <kbd>Esc</kbd> to stop."), "Press Esc to stop.")
        XCTAssertEqual(VoiceRules.speakable("Press <<b>kbd>Esc<</b>/kbd> to stop."), "Press Esc to stop.")
        XCTAssertEqual(VoiceRules.speakable("```\ncode\n```").trimmingCharacters(in: .whitespaces), "Code block omitted.")
        XCTAssertEqual(VoiceRules.speakable("   \n\n "), "")
    }

    func testLongAnswerIsCutAtASentence() {
        let md = (0..<200).map { "Sentence number \($0) is here." }.joined(separator: " ")
        let out = VoiceRules.speakable(md, max: 300)
        XCTAssertLessThanOrEqual(out.count, 340)
        XCTAssertTrue(out.hasSuffix("here. The rest is on screen."), out)
    }

    func testSpeechChunks() {
        XCTAssertEqual(VoiceRules.speechChunks("Hello there."), ["Hello there."])
        let text = "One two three. Four five six! Seven eight nine? Ten eleven twelve."
        let chunks = VoiceRules.speechChunks(text, max: 30)
        XCTAssertTrue(chunks.allSatisfy { $0.count <= 30 })
        XCTAssertEqual(chunks.joined(separator: " "), text)
        let words = Array(repeating: "word", count: 40).joined(separator: " ")
        XCTAssertEqual(VoiceRules.speechChunks(words, max: 50).joined(separator: " "), words)
        XCTAssertEqual(VoiceRules.speechChunks("  "), [])
    }

    func testEchoAndStopWords() {
        XCTAssertTrue(VoiceRules.isEcho("all tests pass the build", speaking: "All tests pass. The build is green."))
        XCTAssertFalse(VoiceRules.isEcho("wait run the linter first", speaking: "All tests pass. The build is green."))
        XCTAssertTrue(VoiceRules.isEcho("  ", speaking: "anything"))
        for word in ["Stop", " stop. ", "okay stop", "be quiet"] { XCTAssertTrue(VoiceRules.isStopWord(word), word) }
        for word in ["Para", "pare de falar", "Chega.", "Silêncio!", "Basta", "cállate"] { XCTAssertTrue(VoiceRules.isStopWord(word), word) }
        XCTAssertFalse(VoiceRules.isStopWord("stop the server and restart it"))
        XCTAssertFalse(VoiceRules.isStopWord("para o servidor e roda de novo"))
    }

    func testDictationJoins() {
        XCTAssertEqual(VoiceRules.joinDictation("", "fix the test"), "fix the test")
        XCTAssertEqual(VoiceRules.joinDictation("Please", "fix the test"), "Please fix the test")
        XCTAssertEqual(VoiceRules.joinDictation("Line one\n", "two"), "Line one\ntwo")
    }

    private func user(_ text: String, _ key: String = "u") -> Item { .user(key: key, text: text, attachments: [], steered: false) }
    private func answer(_ text: String, _ key: String = "a") -> Item { .assistant(key: key, itemId: key, text: text, streaming: false) }
    private func turn(_ status: String, _ key: String = "t") -> Item { .turn(key: key, start: 1, end: 2, status: status) }

    func testCues() {
        let items = [user("old", "u0"), answer("Old answer", "a0"), turn("completed", "t0"), user("hi"), turn("completed"), answer("First."), answer("**Final** answer.", "a2")]
        XCTAssertEqual(VoiceRules.cue(items)?.cue, VoiceRules.Cue(kind: .answer, text: "Final answer."))
        XCTAssertNotEqual(VoiceRules.cue([user("hi"), turn("completed", "t1")])?.key, VoiceRules.cue([user("hi"), turn("completed", "t2")])?.key)
        XCTAssertEqual(VoiceRules.cue([user("hi"), turn("completed")])?.cue, VoiceRules.Cue(kind: .answer, text: "Done."))
        XCTAssertNil(VoiceRules.cue([user("hi"), turn("running"), answer("partial")]))
        XCTAssertNil(VoiceRules.cue([user("a", "u0"), turn("completed", "t0"), answer("Earlier"), user("b")]))
        XCTAssertNil(VoiceRules.cue([]))
        let ask = ApprovalItem(key: "p", requestId: "r", approvalKind: "command", title: "echo approved", detail: "needs to run a command")
        XCTAssertEqual(VoiceRules.cue([user("hi"), turn("running"), .approval(ask)])?.cue, VoiceRules.Cue(kind: .approval, text: "Needs your approval: echo approved: needs to run a command"))
        var allowed = ask
        allowed.decision = .allow
        XCTAssertNil(VoiceRules.cue([user("hi"), turn("running"), .approval(allowed)]))
        XCTAssertEqual(VoiceRules.cue([user("hi"), turn("failed"), .error(key: "e", message: "fake failure: the model is unavailable")])?.cue,
                       VoiceRules.Cue(kind: .failed, text: "The turn failed: fake failure: the model is unavailable"))
        XCTAssertEqual(VoiceRules.cue([user("hi"), turn("interrupted")])?.cue, VoiceRules.Cue(kind: .stopped, text: ""))
    }

    private func run(_ inputs: [VoiceRules.Input], from: VoiceRules.Mode = .off) -> (mode: VoiceRules.Mode, effects: [String]) {
        var mode = from
        var effects: [String] = []
        for input in inputs {
            let step = VoiceRules.step(mode, input)
            mode = step.mode
            effects += step.effects.map {
                switch $0 {
                case .listen: "listen"
                case .unlisten: "unlisten"
                case .speak(let t): "speak:\(t)"
                case .add(let t): "add:\(t)"
                case .hush: "hush"
                case .arm: "arm"
                case .disarm: "disarm"
                case .send: "send"
                }
            }
        }
        return (mode, effects)
    }

    func testVoiceMode() {
        XCTAssertEqual(run([.on]).mode.phase, .listening)
        XCTAssertEqual(run([.on]).effects, ["listen"])
        XCTAssertEqual(run([.on, .heard, .heard]).effects.suffix(2), ["arm", "arm"])

        let listening = run([.on]).mode
        XCTAssertEqual(run([.silence(hasText: false)], from: listening).effects, [])
        XCTAssertEqual(run([.silence(hasText: true)], from: listening).effects, ["disarm", "send"])
        XCTAssertEqual(run([.sent], from: listening).mode.phase, .waiting)
        XCTAssertEqual(run([.sent], from: listening).effects, ["disarm", "unlisten"])

        let waiting = run([.on, .sent]).mode
        let spoken = run([.cue(.init(kind: .answer, text: "All done."))], from: waiting)
        XCTAssertEqual(spoken.mode.phase, .speaking)
        XCTAssertEqual(spoken.effects, ["listen", "speak:All done."])
        XCTAssertEqual(run([.spoken], from: spoken.mode).mode.phase, .listening)

        let approval = run([.cue(.init(kind: .approval, text: "Needs your approval: x")), .spoken], from: waiting)
        XCTAssertEqual(approval.mode.phase, .waiting)
        XCTAssertEqual(approval.effects, ["listen", "speak:Needs your approval: x", "unlisten"])

        let stopped = run([.cue(.init(kind: .stopped, text: ""))], from: waiting)
        XCTAssertEqual(stopped.mode.phase, .listening)
        XCTAssertEqual(stopped.effects, ["listen"])

        let barge = run([.heard], from: spoken.mode)
        XCTAssertEqual(barge.mode.phase, .listening)
        XCTAssertEqual(barge.effects, ["hush", "arm"])

        let speaking = spoken.mode
        XCTAssertEqual(run([.stop], from: speaking).effects, ["hush"])
        XCTAssertEqual(run([.sent], from: speaking).effects, ["hush", "disarm", "unlisten"])
        for from in [speaking, listening, waiting] {
            XCTAssertEqual(run([.off], from: from).mode, .off)
        }
    }
    func testAnAnswerIsReadWhileItIsWritten() {
        let waiting = run([.on, .sent]).mode
        let first = run([.saying("One.")], from: waiting)
        XCTAssertEqual(first.effects, ["listen", "speak:One."])
        XCTAssertEqual(first.mode.after, .more)
        XCTAssertEqual(run([.saying("Two.")], from: first.mode).effects, ["add:Two."])
        XCTAssertEqual(run([.spoken], from: first.mode).mode.phase, .waiting, "the agent is still writing")
        let rest = run([.rest("Three.")], from: first.mode)
        XCTAssertEqual(rest.effects, ["add:Three."])
        XCTAssertEqual(run([.spoken], from: rest.mode).mode.phase, .listening)
        XCTAssertEqual(run([.rest("")], from: first.mode).effects, [])
        XCTAssertEqual(run([.rest("")], from: waiting).effects, ["listen"])
        XCTAssertEqual(run([.saying("One.")], from: run([.on]).mode).effects, [])
    }

    func testOnlySettledTextIsRead() {
        XCTAssertEqual(VoiceRules.settledPart("The tests pass. The bui"), "The tests pass. \n\n")
        XCTAssertEqual(VoiceRules.settledPart("The tests pa"), "")
        XCTAssertEqual(VoiceRules.speakable(VoiceRules.settledPart("Run this:\n\n```sh\nbun test. Now")), "Run this:")
        XCTAssertEqual(VoiceRules.settledPart("Open `a. b"), "")
        XCTAssertEqual(VoiceRules.speakable(VoiceRules.settledPart("Totals:\n\n| a | b |")), "Totals:")
        let whole = "First sentence. Second one is longer! Then `code. here` and a list:\n\n- one\n- two\n\nThe end."
        let read = VoiceRules.speakable(whole)
        for n in 0...whole.count {
            let part = VoiceRules.speakable(VoiceRules.settledPart(String(whole.prefix(n))))
            XCTAssertTrue(read.hasPrefix(part), "\(part) | \(read)")
        }
    }

    func testWhatIsLeftToSay() {
        XCTAssertEqual(VoiceRules.unsaid("One. Two.", after: "One.", whole: false), "Two.")
        XCTAssertEqual(VoiceRules.unsaid("Other text.", after: "One.", whole: false), "")
        XCTAssertEqual(VoiceRules.unsaid("One. Three more.", after: "One. Two.", whole: true), "Three more.")
        XCTAssertEqual(VoiceRules.unsaid("One.", after: "One.", whole: true), "")
    }

    func testSayingFollowsTheTurn() {
        let writing: Item = .assistant(key: "b", itemId: "b", text: "Found it. Now I am chan", streaming: true)
        let items = [user("old", "u0"), answer("Old.", "a0"), turn("completed", "t0"), user("hi", "u1"), answer("Looking", "a1"), writing]
        XCTAssertEqual(VoiceRules.saying(items), VoiceRules.Saying(turn: "u1", text: "Looking. Found it."))
        XCTAssertEqual(VoiceRules.cue([user("hi", "u1"), turn("completed")])?.turn, "u1")
        XCTAssertEqual(VoiceRules.cue([user("oi"), turn("completed")], .portuguese)?.cue.text, "Pronto.")
        XCTAssertEqual(VoiceRules.speakable("Veja:\n```\nx\n```", phrases: .of("pt")), "Veja: O código está na tela.")
    }

    func testReadingStartsWithAShortPiece() {
        let text = "Changed the three files you asked for, including the long one about sessions that start twice. Then the tests passed. " + String(repeating: "Another sentence goes here. ", count: 12)
        let chunks = VoiceRules.readingChunks(text, opening: true)
        XCTAssertEqual(chunks.first, "Changed the three files you asked for,")
        XCTAssertTrue(chunks.dropFirst().allSatisfy { $0.count <= 140 })
        XCTAssertEqual(chunks.joined(separator: " "), text.trimmingCharacters(in: .whitespaces))
        XCTAssertEqual(VoiceRules.readingChunks("Pronto.", opening: true), ["Pronto."])
        XCTAssertEqual(VoiceRules.readingChunks(" ", opening: true), [])
    }

    func testWordsAlreadyUsedStayUsed() {
        let list = [VoiceRules.Heard(text: "one two", final: true), VoiceRules.Heard(text: "three four", final: false)]
        XCTAssertEqual(VoiceRules.heardText(list), "one two three four")
        let mark = VoiceRules.markEnd(list)
        XCTAssertEqual(mark, VoiceRules.Mark(i: 1, words: 2))
        XCTAssertEqual(VoiceRules.heardText([list[0], VoiceRules.Heard(text: "three four five", final: true)], from: mark), "five")
        XCTAssertEqual(VoiceRules.heardText([list[0]], from: VoiceRules.markEnd([list[0]])), "")
    }
}
