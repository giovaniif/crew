import Foundation

protocol YardCache: Sendable {
    func read(_ name: String) -> JSON?
    func write(_ name: String, _ value: JSON)
    func clear()
}

final class DiskCache: YardCache, @unchecked Sendable {
    static let kept = 48
    private let folder: URL
    private let queue = DispatchQueue(label: "crew.cache", qos: .utility)
    private var cleared = false

    init(host: URL, root: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]) {
        folder = Self.folders(host.absoluteString).reduce(root.appendingPathComponent("hosts", isDirectory: true)) { $0.appendingPathComponent($1, isDirectory: true) }
    }

    static func folders(_ host: String) -> [String] {
        var rest = Substring(host.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")
        var parts: [String] = []
        while !rest.isEmpty {
            parts.append(String(rest.prefix(200)))
            rest = rest.dropFirst(200)
        }
        return parts
    }

    static func fileName(_ text: String) -> String {
        String((text.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "").suffix(200))
    }

    private func url(_ name: String) -> URL { folder.appendingPathComponent(Self.fileName(name) + ".json") }

    func read(_ name: String) -> JSON? {
        queue.sync { try? Data(contentsOf: url(name)) }.flatMap { JSON.parse($0) }
    }

    func write(_ name: String, _ value: JSON) {
        queue.async { [self] in
            guard !cleared else { return }
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? Data(value.encoded().utf8).write(to: url(name), options: [.atomic, .completeFileProtection])
            prune()
        }
    }

    func clear() {
        queue.sync {
            cleared = true
            try? FileManager.default.removeItem(at: folder)
        }
    }

    private func prune() {
        let key = URLResourceKey.contentModificationDateKey
        guard let all = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [key]) else { return }
        let files = all.filter { $0.lastPathComponent.hasPrefix(Self.fileName("thread ")) }
        guard files.count > Self.kept else { return }
        let dated = files.map { ($0, (try? $0.resourceValues(forKeys: [key]))?.contentModificationDate ?? .distantPast) }
        for (file, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(Self.kept) { try? FileManager.default.removeItem(at: file) }
    }
}
