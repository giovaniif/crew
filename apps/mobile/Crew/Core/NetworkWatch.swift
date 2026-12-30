import Foundation
import Network

struct NetworkRoute: Equatable, Sendable {
    var usable: Bool
    var interfaces: [String]
    var gateways: [String]

    static func moved(from old: NetworkRoute?, to new: NetworkRoute) -> Bool {
        guard let old else { return false }
        return new.usable && new != old
    }
}

@MainActor
final class NetworkWatch {
    private let monitor = NWPathMonitor()
    private var route: NetworkRoute?
    private var settling: Task<Void, Never>?

    init(onMove: @escaping @MainActor () -> Void) {
        monitor.pathUpdateHandler = { [weak self] path in
            let route = NetworkRoute(
                usable: path.status == .satisfied,
                interfaces: path.availableInterfaces.map(\.name),
                gateways: path.gateways.map { "\($0)" }
            )
            Task { @MainActor in self?.saw(route, onMove) }
        }
        monitor.start(queue: DispatchQueue(label: "crew.network"))
    }

    private func saw(_ next: NetworkRoute, _ onMove: @escaping @MainActor () -> Void) {
        let moved = NetworkRoute.moved(from: route, to: next)
        route = next
        if moved || !next.usable { settling?.cancel() }
        guard moved else { return }
        settling = Task {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            onMove()
        }
    }

    deinit { monitor.cancel() }
}
