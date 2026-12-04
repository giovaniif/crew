import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct BugReportButton: View {
    let yard: Yard
    let page: String
    @State private var anchor = UIView()
    @State private var draft: ReportDraft?
    @State private var sent = false
    @State private var showConfirmation = false

    var body: some View {
        Button("Report a bug", systemImage: "ladybug") {
            draft = ReportDraft(page: page, screenshot: screenshot())
        }
        .background {
            ReportWindowAnchor(view: anchor)
                .frame(width: 0, height: 0)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .sheet(item: $draft, onDismiss: {
            if sent {
                sent = false
                showConfirmation = true
            }
        }) { draft in
            BugReportView(yard: yard, draft: draft) { sent = true }
        }
        .alert("Report sent", isPresented: $showConfirmation) {
            Button("OK", role: .cancel) {}
        }
    }

    private func screenshot() -> UIImage? {
        guard let window = anchor.window, !window.bounds.isEmpty else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.opaque = true
        format.preferredRange = .standard
        return UIGraphicsImageRenderer(bounds: window.bounds, format: format).image { _ in
            _ = window.drawHierarchy(in: window.bounds, afterScreenUpdates: false)
        }
    }
}

/// Capture the window containing the button, including when Crew has another window open.
private struct ReportWindowAnchor: UIViewRepresentable {
    let view: UIView
    func makeUIView(context: Context) -> UIView { view }
    func updateUIView(_ uiView: UIView, context: Context) {}
}

private struct ReportDraft: Identifiable {
    let id = UUID()
    let page: String
    let screenshot: UIImage?
}

private struct BugReportView: View {
    let yard: Yard
    let draft: ReportDraft
    let onSent: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var note = ""
    @State private var includeScreenshot = true
    @State private var photo: PhotosPickerItem?
    @State private var photos: [Photo] = []
    @State private var uploaded: [UUID: Attachment] = [:]
    @State private var uploadHost: String?
    @State private var loadingPhoto = false
    @State private var sending = false
    @State private var problem: String?

    private struct Photo: Identifiable {
        var id = UUID()
        let data: Data
        let name: String
        let mime: String
    }

    private var mate: AgentInfo? { BugReport.recipient(in: yard.agents) }
    private var screenshot: UIImage? { includeScreenshot ? draft.screenshot : nil }
    private var canSend: Bool {
        !sending && !loadingPhoto && mate != nil &&
            (screenshot != nil || !photos.isEmpty || !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("What went wrong?") {
                    TextEditor(text: $note)
                        .frame(minHeight: 90)
                        .accessibilityLabel("What went wrong?")
                        .accessibilityIdentifier("bug-report-note")
                }
                Section {
                    if let screenshot {
                        Image(uiImage: screenshot)
                            .resizable().scaledToFit().frame(maxHeight: 180)
                            .accessibilityLabel("Screenshot of this screen")
                        Button("Remove screenshot", systemImage: "trash") { includeScreenshot = false }
                    }
                    ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
                        Button("Remove photo \(index + 1)", systemImage: "xmark.circle") {
                            photos.removeAll { $0.id == photo.id }
                            uploaded.removeValue(forKey: photo.id)
                        }
                    }
                    PhotosPicker(selection: $photo, matching: .images) {
                        Label("Add photo", systemImage: "photo")
                    }
                    .disabled(loadingPhoto || photos.count + (screenshot == nil ? 0 : 1) >= 20)
                } footer: {
                    Text(mate.map { "Sends to \($0.name) on your Crew host." } ?? "Add a mate called Fixer on this host to receive reports.")
                }
                if let problem {
                    Text(problem).foregroundStyle(.red)
                }
            }
            .disabled(sending)
            .navigationTitle("Report a bug")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }.disabled(sending)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(sending ? "Sending…" : "Send report") { send() }.disabled(!canSend)
                }
            }
            .interactiveDismissDisabled(sending)
        }
        .onChange(of: photo) { _, item in
            if let item { addPhoto(item) }
        }
    }

    private func addPhoto(_ item: PhotosPickerItem) {
        loadingPhoto = true
        problem = nil
        Task {
            defer {
                photo = nil
                loadingPhoto = false
            }
            let type = item.supportedContentTypes.first { $0.conforms(to: .image) }
            guard let data = try? await item.loadTransferable(type: Data.self), !data.isEmpty else {
                problem = "This photo could not be opened."
                return
            }
            guard data.count <= 10 * 1024 * 1024 else {
                problem = "This photo is over the 10 MB limit."
                return
            }
            let name = "photo-\(photos.count + 1).\(type?.preferredFilenameExtension ?? "jpg")"
            photos.append(Photo(data: data, name: name, mime: type?.preferredMIMEType ?? "image/jpeg"))
        }
    }

    private func send() {
        guard canSend, let mate else { return }
        sending = true
        problem = nil
        if uploadHost != mate.host {
            uploaded = [:]
            uploadHost = mate.host
        }
        let message = BugReport.message(note: note, page: draft.page, at: .now)
        Task {
            defer { sending = false }
            do {
                var attachments: [Attachment] = []
                if let screenshot {
                    if let attachment = uploaded[draft.id] {
                        attachments.append(attachment)
                    } else {
                        guard let data = screenshot.jpegData(compressionQuality: 0.9) else {
                            throw YardError("This screenshot could not be read.")
                        }
                        attachments.append(try await upload(Photo(id: draft.id, data: data, name: "screenshot.jpg", mime: "image/jpeg"), to: mate.host))
                    }
                }
                for photo in photos {
                    attachments.append(try await upload(photo, to: mate.host))
                }
                _ = try await yard.askAgent(mate.id, text: message, attachments: attachments).get()
                onSent()
                dismiss()
            } catch let error as YardError {
                problem = error.message
            } catch {
                problem = error.localizedDescription
            }
        }
    }

    private func upload(_ photo: Photo, to host: String) async throws -> Attachment {
        if let attachment = uploaded[photo.id] { return attachment }
        let attachment = try await yard.upload(name: photo.name, mime: photo.mime, data: photo.data, sessionId: nil, host: host).get()
        uploaded[photo.id] = attachment
        return attachment
    }
}
