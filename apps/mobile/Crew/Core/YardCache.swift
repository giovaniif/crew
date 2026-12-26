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

    init(host: URL, root: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]) {
        folder = root.appendingPathComponent("hosts", isDirectory: true).appendingPathComponent(Self.fileName(host.absoluteString), isDirectory: true)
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
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? Data(value.encoded().utf8).write(to: url(name), options: [.atomic, .completeFileProtection])
            prune()
        }
    }

    func clear() {
        queue.sync { try? FileManager.default.removeItem(at: folder) }
    }

    private func prune() {
        let key = URLResourceKey.contentModificationDateKey
        guard let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [key]), files.count > Self.kept else { return }
        let dated = files.map { ($0, (try? $0.resourceValues(forKeys: [key]))?.contentModificationDate ?? .distantPast) }
        for (file, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(Self.kept) { try? FileManager.default.removeItem(at: file) }
    }
}
