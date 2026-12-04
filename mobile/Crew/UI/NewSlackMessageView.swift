import SwiftUI

struct NewSlackMessageView: View {
    let yard: Yard
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var recipient: Recipient?
    @State private var opening = false
    @State private var problem: String?

    private struct Recipient: Equatable {
        let team: String
        let channel: String
        let name: String
    }

    var body: some View {
        NavigationStack {
            Group {
                if let recipient {
                    message(recipient)
                } else if yard.slack.connected {
                    destinations
                } else if yard.link == .online {
                    ConnectSlackView(host: yard.host)
                } else if case .offline(let problem) = yard.link {
                    ContentUnavailableView("Crew host is offline", systemImage: "wifi.slash", description: Text(problem))
                } else {
                    ProgressView("Connecting to Crew…")
                }
            }
            .navigationTitle("Message in Slack")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { dismiss() }
                }
            }
        }
        .task(id: yard.slack.connected) { await yard.slackPeople() }
    }

    private var destinations: some View {
        let search = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let conversations = yard.slack.inbox.filter { search.isEmpty || $0.name.localizedStandardContains(search) }
        let people = yard.slack.people.filter { search.isEmpty || $0.name.localizedStandardContains(search) }
        return List {
            if opening { ProgressView("Opening direct message…") }
            if let problem { ErrorCard(message: problem) }
            if !conversations.isEmpty {
                Section("Conversations") {
                    ForEach(conversations) { conversation in
                        Button {
                            recipient = Recipient(team: conversation.team, channel: conversation.channel, name: conversation.name)
                        } label: {
                            HStack(spacing: 12) {
                                SlackConversationFace(c: conversation, size: 32)
                                Text(conversation.name)
                            }
                        }
                        .disabled(opening)
                    }
                }
            }
            if !people.isEmpty {
                Section("People") {
                    ForEach(people) { person in
                        Button {
                            open(person)
                        } label: {
                            HStack(spacing: 12) {
                                SlackFace(name: person.name, src: person.face, size: 32)
                                Text(person.name)
                            }
                        }
                        .disabled(opening)
                    }
                }
            }
            if !search.isEmpty && people.isEmpty && conversations.isEmpty {
                ContentUnavailableView.search(text: search)
            }
        }
        .searchable(text: $query, prompt: "Find a person or channel")
    }

    private func message(_ recipient: Recipient) -> some View {
        VStack {
            List {
                Section("To") {
                    Button {
                        self.recipient = nil
                    } label: {
                        HStack {
                            Text(recipient.name)
                            Spacer()
                            Text("Change").foregroundStyle(.tint)
                        }
                    }
                }
            }
            SlackComposer(yard: yard, team: recipient.team, channel: recipient.channel, thread: nil,
                          placeholder: "Message \(recipient.name)", onSent: {
                app.showAutomations = false
                app.selection = .slack(team: recipient.team, channel: recipient.channel)
                dismiss()
            })
            .id(recipient.channel)
        }
    }

    private func open(_ person: SlackPerson) {
        opening = true
        problem = nil
        Task {
            let result = await yard.slackOpenDM(user: person.id)
            opening = false
            switch result {
            case .success(.slack(let team, let channel)):
                recipient = Recipient(team: team, channel: channel, name: person.name)
            case .success:
                problem = "Could not open this Slack conversation."
            case .failure(let error):
                problem = error.message
            }
        }
    }
}
