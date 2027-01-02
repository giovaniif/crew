import Foundation

enum VoiceRules {
    static let silence: Duration = .milliseconds(1500)
    static let speakMax = 2500

    struct Phrases {
        var code = "Code block omitted."
        var table = "Table omitted."
        var link = "a link"
        var rest = "The rest is on screen."
        var approval = "Needs your approval."
        var failed = "The turn failed."
        var done = "Done."
        var sample = "Hi! This is how I read answers to you."

        func approval(for what: String) -> String { "\(approval.dropLast()): \(what)" }
        func failed(for why: String) -> String { "\(failed.dropLast()): \(why)" }

        static let english = Phrases()
        static let portuguese = Phrases(code: "O código está na tela.", table: "A tabela está na tela.", link: "um link", rest: "O resto está na tela.",
                                        approval: "Preciso da sua aprovação.", failed: "Não deu certo.", done: "Pronto.",
                                        sample: "Oi! É assim que eu leio as respostas para você.")
        static let spanish = Phrases(code: "El código está en pantalla.", table: "La tabla está en pantalla.", link: "un enlace", rest: "El resto está en pantalla.",
                                     approval: "Necesito tu aprobación.", failed: "No salió bien.", done: "Listo.",
                                     sample: "¡Hola! Así te leo las respuestas.")

        static func of(_ language: String) -> Phrases {
            switch language {
            case "pt": portuguese
            case "es": spanish
            default: english
            }
        }
    }

    private static let compiled = NSCache<NSString, NSRegularExpression>()

    private static func expression(_ pattern: String) -> NSRegularExpression? {
        if let known = compiled.object(forKey: pattern as NSString) { return known }
        guard let made = try? NSRegularExpression(pattern: pattern) else { return nil }
        compiled.setObject(made, forKey: pattern as NSString)
        return made
    }

    private static func sentence(_ s: String) -> String {
        guard !s.isEmpty else { return s }
        var t = Substring(s)
        while let c = t.last, "\"')]".contains(c) { t = t.dropLast() }
        if let end = t.last, ".!?:;…".contains(end) { return s }
        return s + "."
    }

    private static func replace(_ s: String, _ pattern: String, _ template: String) -> String {
        guard let re = expression(pattern) else { return s }
        return re.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: template)
    }

    private static func matches(_ s: String, _ pattern: String) -> [String]? {
        guard let re = expression(pattern),
              let m = re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) else { return nil }
        return (0..<m.numberOfRanges).map { i in
            Range(m.range(at: i), in: s).map { String(s[$0]) } ?? ""
        }
    }

    private static func withoutTags(_ line: String) -> String {
        var text = line
        while true {
            let next = replace(text, #"</?[a-zA-Z][^>]*>"#, "")
            if next == text { return text }
            text = next
        }
    }

    static func inlineSpeech(_ line: String, link: String = Phrases.english.link) -> String {
        var s = line
        s = replace(s, #"!\[[^\]]*\]\([^)]*\)"#, "")
        s = replace(s, #"\[([^\]]+)\]\([^)]*\)"#, "$1")
        s = replace(s, #"<?https?://[^\s>)]+>?"#, link)
        s = replace(s, #"`([^`]*)`"#, "$1")
        s = withoutTags(s)
        s = replace(s, #"\*\*|__|~~"#, "")
        s = replace(s, #"(^|[\s(])[*_](?=\S)"#, "$1")
        s = replace(s, #"(\S)[*_](?=[\s).,!?:;]|$)"#, "$1")
        return s
    }

    private static let fence = #"^\s{0,3}(```|~~~)"#
    private static let tableDelimiter = #"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$"#
    private static let heading = #"^\s{0,3}#{1,6}\s+(.*?)(\s+#+)?\s*$"#
    private static let listItem = #"^\s*(?:[-*+]|\d{1,9}[.)])\s+(.*)$"#
    private static let quote = #"^\s{0,3}>\s?(.*)$"#

    private static func lines(_ markdown: String) -> [String] {
        markdown.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").components(separatedBy: "\n")
    }

    static func speakable(_ markdown: String, max: Int = speakMax, phrases: Phrases = .english) -> String {
        let lines = lines(markdown)
        var parts: [String] = []
        var para: [String] = []
        func endPara() {
            let text = para.joined(separator: " ").trimmingCharacters(in: .whitespaces)
            if !text.isEmpty { parts.append(sentence(text)) }
            para = []
        }
        var i = 0
        while i < lines.count {
            let line = lines[i]
            if matches(line, fence) != nil {
                endPara()
                i += 1
                while i < lines.count, matches(lines[i], fence) == nil { i += 1 }
                parts.append(phrases.code)
                i += 1
                continue
            }
            if line.contains("|"), i + 1 < lines.count, matches(lines[i + 1], tableDelimiter) != nil {
                endPara()
                i += 2
                while i < lines.count, lines[i].contains("|"), !lines[i].trimmingCharacters(in: .whitespaces).isEmpty { i += 1 }
                parts.append(phrases.table)
                continue
            }
            if line.trimmingCharacters(in: .whitespaces).isEmpty {
                endPara()
                i += 1
                continue
            }
            if let m = matches(line, heading) ?? matches(line, listItem) {
                endPara()
                let text = inlineSpeech(m[1], link: phrases.link).trimmingCharacters(in: .whitespaces)
                if !text.isEmpty { parts.append(sentence(text)) }
                i += 1
                continue
            }
            let q = matches(line, quote)
            para.append(inlineSpeech(q?[1] ?? line, link: phrases.link).trimmingCharacters(in: .whitespaces))
            i += 1
        }
        let tail = para.joined(separator: " ").trimmingCharacters(in: .whitespaces)
        if !tail.isEmpty { parts.append(tail) }
        let text = replace(parts.joined(separator: " "), #"\s+"#, " ").trimmingCharacters(in: .whitespaces)
        return cap(text, max, phrases)
    }

    private static let settles = #"[.!?…:]["')\]*_]*\s|\n\s*\n|\n(?=\s*(?:[-*+]|\d{1,9}[.)]|#{1,6})\s)"#

    static func settledPart(_ markdown: String) -> String {
        let all = lines(markdown)
        var open: Int?
        for (i, line) in all.enumerated() where matches(line, fence) != nil { open = open == nil ? i : nil }
        var kept = open.map { Array(all[..<$0]) } ?? all
        while let last = kept.last, last.contains("|") { kept.removeLast() }
        let text = kept.joined(separator: "\n") + (kept.count < all.count ? "\n\n" : "")
        guard let re = expression(settles) else { return "" }
        let ends = re.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap { Range($0.range, in: text)?.upperBound }
        let end = ends.last { at in
            let head = text[..<at].dropLast()
            let line = text[(head.lastIndex(of: "\n").map { text.index(after: $0) } ?? text.startIndex)..<at]
            return line.count { $0 == "`" } % 2 == 0
        }
        return end.map { "\(text[..<$0])\n\n" } ?? ""
    }

    static func unsaid(_ text: String, after said: String, whole: Bool) -> String {
        if text.hasPrefix(said) { return text.dropFirst(said.count).trimmingCharacters(in: .whitespacesAndNewlines) }
        guard whole else { return "" }
        let same = zip(text, said).prefix { $0 == $1 }.count
        let head = text.prefix(same + 1)
        let from = head.lastIndex(of: " ").map { text.index(after: $0) } ?? text.startIndex
        return text[from...].trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func cap(_ text: String, _ max: Int, _ phrases: Phrases = .english) -> String {
        guard text.count > max else { return text }
        let head = String(text.prefix(max))
        let ends = [". ", "! ", "? "].compactMap { head.range(of: $0, options: .backwards)?.lowerBound }
        if let end = ends.max(), head.distance(from: head.startIndex, to: end) > max / 2 {
            return "\(head[...end]) \(phrases.rest)"
        }
        let cut = head.range(of: " ", options: .backwards).map { String(head[..<$0.lowerBound]) } ?? head
        return "\(cut.trimmingCharacters(in: .whitespaces))… \(phrases.rest)"
    }

    static func speechChunks(_ text: String, max: Int = 200) -> [String] {
        guard let re = expression(#"[^.!?]+(?:[.!?]+["')\]]*|$)"#) else { return [text] }
        let sentences = re.matches(in: text, range: NSRange(text.startIndex..., in: text))
            .compactMap { Range($0.range, in: text).map { String(text[$0]).trimmingCharacters(in: .whitespacesAndNewlines) } }
            .filter { !$0.isEmpty }
        var pieces: [String] = []
        for s in sentences {
            if s.count <= max { pieces.append(s); continue }
            var cur = ""
            for word in s.split(whereSeparator: \.isWhitespace) {
                if !cur.isEmpty, cur.count + 1 + word.count > max {
                    pieces.append(cur)
                    cur = String(word)
                } else { cur = cur.isEmpty ? String(word) : "\(cur) \(word)" }
            }
            if !cur.isEmpty { pieces.append(cur) }
        }
        var chunks: [String] = []
        for p in pieces {
            if let last = chunks.last, last.count + 1 + p.count <= max { chunks[chunks.count - 1] = "\(last) \(p)" } else { chunks.append(p) }
        }
        return chunks
    }

    private static let firstMax = 70
    private static let secondMax = 80
    private static let nextMax = 140

    private static func opener(_ text: String) -> String {
        let sentence = matches(text, #"^.{3,}?[.!?]+(?=\s|$)"#)?[0] ?? text
        if sentence.count <= firstMax { return sentence }
        let head = Array(sentence.prefix(firstMax + 1))
        if let clause = (12..<firstMax).last(where: { ",;:".contains(head[$0]) && head[$0 + 1].isWhitespace }) { return String(head[...clause]) }
        return speechChunks(sentence, max: firstMax).first ?? sentence
    }

    static func readingChunks(_ text: String, opening: Bool) -> [String] {
        let whole = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !opening { return speechChunks(whole, max: nextMax) }
        if whole.isEmpty { return [] }
        let first = opener(whole)
        let others = speechChunks(whole.dropFirst(first.count).trimmingCharacters(in: .whitespacesAndNewlines), max: secondMax)
        let later = speechChunks(others.dropFirst().joined(separator: " "), max: nextMax)
        return [first] + Array(others.prefix(1)) + later
    }

    struct Heard: Equatable {
        var text: String
        var final: Bool
    }

    struct Mark: Equatable {
        var i = 0
        var words = 0
    }

    static func heardText(_ results: [Heard], from: Mark = Mark()) -> String {
        guard from.i < results.count else { return "" }
        let head = results[from.i].text.split(whereSeparator: \.isWhitespace).dropFirst(from.words).joined(separator: " ")
        let rest = results[(from.i + 1)...].map { $0.text.trimmingCharacters(in: .whitespacesAndNewlines) }
        return ([head] + rest).filter { !$0.isEmpty }.joined(separator: " ")
    }

    static func markEnd(_ results: [Heard]) -> Mark {
        guard let last = results.last, !last.final else { return Mark(i: results.count) }
        return Mark(i: results.count - 1, words: last.text.split(whereSeparator: \.isWhitespace).count)
    }

    static func joinDictation(_ base: String, _ spoken: String) -> String {
        if spoken.isEmpty { return base }
        if base.isEmpty || base.last?.isWhitespace == true { return base + spoken }
        return "\(base) \(spoken)"
    }

    static func words(_ s: String) -> [String] {
        let cleaned = s.lowercased().unicodeScalars.map { CharacterSet.letters.contains($0) || CharacterSet.decimalDigits.contains($0) || $0 == "'" ? Character($0) : " " }
        return String(cleaned).split(separator: " ").map(String.init)
    }

    static func isEcho(_ heard: String, speaking: String) -> Bool {
        let got = words(heard)
        if got.isEmpty { return true }
        let said = Set(words(speaking))
        return Double(got.filter { said.contains($0) }.count) / Double(got.count) >= 0.7
    }

    static func isStopWord(_ text: String) -> Bool {
        let joined = words(text).joined(separator: " ")
        return matches(joined, #"^(?:ok(?:ay)? )?(?:stop(?: it| talking| speaking)?|quiet|be quiet|silence|shh+|hush|cancel|enough|par[ae](?: de falar)?|parou|chega|silêncio|quieto|cancela|basta|silencio|cállate)$"#) != nil
    }

    enum CueKind: Equatable { case answer, approval, failed, stopped }

    struct Cue: Equatable {
        var kind: CueKind
        var text: String
    }

    static func plainLine(_ s: String, _ max: Int = 160) -> String {
        var line = replace(s, #"```[^\n]*\n?"#, "")
        line = replace(line, #"!?\[([^\]]*)\]\([^)]*\)"#, "$1")
        line = replace(line, #"(?m)^\s{0,3}(#+|>|[-*+]|\d+\.)\s+"#, "")
        line = replace(line, #"[*_`~]"#, "")
        line = replace(line, #"\s+"#, " ").trimmingCharacters(in: .whitespaces)
        guard line.count > max else { return line }
        return String(line.prefix(max - 1)).trimmingCharacters(in: .whitespaces) + "…"
    }

    struct Saying: Equatable {
        var turn = ""
        var text = ""
    }

    private static func turnKey(_ items: [Item]) -> String {
        let start = ThreadReducer.turnStart(items)
        return start > 0 ? items[start - 1].id : "start"
    }

    static func saying(_ items: [Item], _ phrases: Phrases = .english) -> Saying {
        let parts = items[ThreadReducer.turnStart(items)...].compactMap { item -> String? in
            guard case .assistant(_, _, let text, let streaming) = item else { return nil }
            let said = speakable(streaming ? settledPart(text) : text, max: .max, phrases: phrases)
            return said.isEmpty ? nil : sentence(said)
        }
        return Saying(turn: turnKey(items), text: cap(parts.joined(separator: " "), speakMax, phrases))
    }

    static func cue(_ items: [Item], _ phrases: Phrases = .english) -> (key: String, turn: String, cue: Cue)? {
        let heading = turnKey(items)
        let turn = Array(items[ThreadReducer.turnStart(items)...])
        for it in turn.reversed() {
            if case .approval(let a) = it, a.decision == nil, !a.unanswered {
                let what = plainLine([a.title, a.detail].filter { !$0.isEmpty }.joined(separator: ": "), 200)
                return ("approval:\(a.key)", heading, Cue(kind: .approval, text: what.isEmpty ? phrases.approval : phrases.approval(for: what)))
            }
        }
        guard let end = turn.reversed().first(where: { if case .turn = $0 { return true }; return false }),
              case .turn(let k, _, _, let status) = end, status != "running" else { return nil }
        let key = "turn:\(k):\(status)"
        if status == "interrupted" { return (key, heading, Cue(kind: .stopped, text: "")) }
        if status == "failed" {
            var why = ""
            for it in turn.reversed() { if case .error(_, let m) = it { why = plainLine(m, 200); break } }
            return (key, heading, Cue(kind: .failed, text: why.isEmpty ? phrases.failed : phrases.failed(for: why)))
        }
        var text = ""
        for it in turn.reversed() {
            if case .assistant(_, _, let t, _) = it, !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { text = speakable(t, phrases: phrases); break }
        }
        return (key, heading, Cue(kind: .answer, text: text.isEmpty ? phrases.done : text))
    }

    enum Phase: Equatable { case off, listening, waiting, speaking }

    struct Mode: Equatable {
        var phase: Phase
        var after: After
        enum After: Equatable { case listen, wait, more }
        static let off = Mode(phase: .off, after: .listen)
    }

    enum Input: Equatable {
        case on, off
        case heard
        case silence(hasText: Bool)
        case sent
        case cue(Cue)
        case saying(String)
        case rest(String)
        case spoken
        case stop
        case failed
    }

    enum Effect: Equatable { case listen, unlisten, speak(String), add(String), hush, arm, disarm, send }

    static func step(_ mode: Mode, _ input: Input) -> (mode: Mode, effects: [Effect]) {
        let same = (mode, [Effect]())
        func speak(_ text: String, _ after: Mode.After) -> (Mode, [Effect]) {
            (Mode(phase: .speaking, after: after), (mode.phase == .speaking ? [.hush] : []) + [.listen, .speak(text)])
        }
        func settle(_ effects: [Effect]) -> (Mode, [Effect]) {
            mode.after == .listen ? (Mode(phase: .listening, after: .listen), effects) : (Mode(phase: .waiting, after: .listen), effects + [.unlisten])
        }
        let hear = (Mode(phase: .listening, after: .listen), [Effect.listen])
        if input == .on { return mode.phase == .off ? hear : same }
        if mode.phase == .off { return same }
        switch input {
        case .on: return same
        case .off, .failed:
            return (.off, [.disarm, .hush, .unlisten])
        case .heard:
            if mode.phase == .listening { return (mode, [.arm]) }
            if mode.phase == .speaking { return (Mode(phase: .listening, after: .listen), [.hush, .arm]) }
            return same
        case .silence(let hasText):
            return mode.phase == .listening && hasText ? (mode, [.disarm, .send]) : same
        case .sent:
            if mode.phase == .waiting { return same }
            return (Mode(phase: .waiting, after: .listen), (mode.phase == .speaking ? [.hush] : []) + [.disarm, .unlisten])
        case .cue(let cue):
            if cue.kind == .stopped { return mode.phase == .waiting ? hear : same }
            return speak(cue.text, cue.kind == .approval ? .wait : .listen)
        case .saying(let text):
            if mode.phase == .speaking, mode.after == .more { return (mode, [.add(text)]) }
            return mode.phase == .waiting ? speak(text, .more) : same
        case .rest(let text):
            if mode.phase == .speaking, mode.after == .more { return (Mode(phase: .speaking, after: .listen), text.isEmpty ? [] : [.add(text)]) }
            guard mode.phase == .waiting else { return same }
            return text.isEmpty ? hear : speak(text, .listen)
        case .spoken:
            return mode.phase == .speaking ? settle([]) : same
        case .stop:
            return mode.phase == .speaking ? settle([.hush]) : same
        }
    }
}
