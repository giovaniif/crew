import SwiftUI

/// A form's subject: an agent's or automation's id (`new` for a new one), and its host.
struct FormRoute: Identifiable, Equatable {
    var host: String
    var id: String
}

/// One host's part of a list.
struct HostGroup<Item>: Identifiable {
    var host: String
    var list: [Item]
    var id: String { host }
}
