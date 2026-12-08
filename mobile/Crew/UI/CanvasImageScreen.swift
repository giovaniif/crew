import ImageIO
import SwiftUI
import UIKit

struct CanvasImageScreen: View {
    let yard: Yard
    let reference: ArtifactReference
    @Environment(\.dismiss) private var dismiss
    @State private var result: Result<[CanvasImage], YardError>?
    @State private var attempt = 0

    var body: some View {
        Group {
            switch result {
            case .success(let images) where !images.isEmpty:
                CanvasImageGallery(yard: yard, sessionId: reference.sessionId, images: images, close: { dismiss() })
            case .success:
                message("No images yet", detail: "Images in this session will appear here.", symbol: "photo")
            case .failure(let error):
                message("Couldn’t open images", detail: error.message, symbol: "photo.badge.exclamationmark", retry: true)
            case nil:
                message("Loading images", detail: nil, symbol: "photo")
            }
        }
        .background(Color.black.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .task(id: attempt) {
            result = nil
            let reply = await yard.loadArtifact(reference)
            guard !Task.isCancelled else { return }
            result = reply.map { CanvasImage.gallery(artifact: $0, thread: yard.items(reference.sessionId)) }
        }
    }

    private func message(_ title: String, detail: String?, symbol: String, retry: Bool = false) -> some View {
        VStack {
            HStack {
                Button("Close", systemImage: "xmark") { dismiss() }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.glass)
                Spacer()
            }
            .padding()
            if let detail {
                ContentUnavailableView {
                    Label(title, systemImage: symbol)
                } description: {
                    Text(detail)
                } actions: {
                    if retry { Button("Retry") { attempt += 1 } }
                }
            } else {
                ProgressView(title).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }
}

private struct CanvasImageGallery: View {
    let images: [CanvasImage]
    let close: () -> Void
    @State private var pictures: ImagePictures
    @State private var selected = 0
    @State private var comparison: Int?
    @State private var fraction = 0.5

    init(yard: Yard, sessionId: String, images: [CanvasImage], close: @escaping () -> Void) {
        self.images = images
        self.close = close
        _pictures = State(initialValue: ImagePictures(yard: yard, sessionId: sessionId))
    }

    var body: some View {
        let image = images[selected]
        let other = comparison.map { images[$0] }
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button("Close", systemImage: "xmark", action: close)
                    .labelStyle(.iconOnly)
                    .buttonStyle(.glass)
                VStack(spacing: 3) {
                    Text(image.name)
                        .font(.headline)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .accessibilityIdentifier("canvas-image-name")
                    Text("\(selected + 1) of \(images.count)")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)
                if images.count > 1 {
                    Button(other == nil ? "Compare images" : "Close comparison", systemImage: "rectangle.split.2x1") {
                        fraction = 0.5
                        comparison = other == nil ? (selected == 0 ? 1 : selected - 1) : nil
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.glass)
                    .accessibilityIdentifier("canvas-image-compare")
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)

            ImageStage(pictures: pictures, image: image, comparison: other, fraction: $fraction)
                .id(image.id)

            if let other {
                VStack(spacing: 2) {
                    HStack {
                        Text(other.name).lineLimit(1)
                        Spacer(minLength: 12)
                        Text(image.name).lineLimit(1)
                    }
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    Slider(value: $fraction, in: 0...1)
                        .tint(.white)
                        .accessibilityLabel("Comparison")
                        .accessibilityValue(Text("\(Int(fraction * 100)) percent"))
                        .accessibilityIdentifier("canvas-image-slider")
                }
                .padding(.horizontal, 16)
            }

            ScrollView(.horizontal) {
                LazyHStack(spacing: 8) {
                    ForEach(images.indices, id: \.self) { index in
                        let item = images[index]
                        Button {
                            if comparison == nil {
                                selected = index
                            } else if index != selected {
                                comparison = index
                                fraction = 0.5
                            }
                        } label: {
                            ImageThumbnail(pictures: pictures, image: item)
                                .overlay {
                                    RoundedRectangle(cornerRadius: 9)
                                        .strokeBorder(index == selected ? .white : index == comparison ? Color.accentColor : .clear, lineWidth: 2)
                                }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(item.name)
                        .accessibilityAddTraits(index == selected ? .isSelected : [])
                        .accessibilityValue(index == comparison ? "Comparison image" : "")
                    }
                }
                .padding(.horizontal, 16)
            }
            .scrollIndicators(.hidden)
            .frame(height: 88)
        }
    }
}

private struct ImageStage: View {
    let pictures: ImagePictures
    let image: CanvasImage
    let comparison: CanvasImage?
    @Binding var fraction: Double
    @State private var primary: Result<UIImage, YardError>?
    @State private var alternate: Result<UIImage, YardError>?
    @State private var comparedID: String?
    @State private var retry = 0

    var body: some View {
        Group {
            switch primary {
            case .success(let bitmap):
                ImageZoomView(image: bitmap, label: image.name, comparison: comparedID == comparison?.id ? alternateBitmap : nil, fraction: fraction)
                    .overlay(alignment: .bottom) {
                        if comparison != nil {
                            if comparedID != comparison?.id || alternate == nil {
                                ProgressView().padding(10).background(.regularMaterial, in: Capsule())
                            } else if case .failure(let error) = alternate {
                                failure(error.message)
                            }
                        }
                    }
            case .failure(let error):
                failure(error.message)
            case nil:
                ProgressView("Loading image")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task(id: retry) {
            primary = nil
            let result = await pictures.load(image, maxDimension: 2800)
            if !Task.isCancelled { primary = result }
        }
        .task(id: ComparisonRequest(id: comparison?.id, retry: retry)) {
            alternate = nil
            guard let comparison else { return }
            let result = await pictures.load(comparison, maxDimension: 2800)
            guard !Task.isCancelled else { return }
            comparedID = comparison.id
            alternate = result
        }
    }

    private var alternateBitmap: UIImage? {
        if case .success(let bitmap) = alternate { return bitmap }
        return nil
    }

    private func failure(_ detail: String) -> some View {
        VStack(spacing: 8) {
            Text(detail).font(.footnote).multilineTextAlignment(.center)
            Button("Retry") { retry += 1 }
                .buttonStyle(.bordered)
        }
        .padding(12)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
        .padding(8)
    }

    private struct ComparisonRequest: Equatable {
        let id: String?
        let retry: Int
    }
}

private struct ImageThumbnail: View {
    let pictures: ImagePictures
    let image: CanvasImage
    @State private var thumbnail: UIImage?

    var body: some View {
        VStack(spacing: 0) {
            Group {
                if let thumbnail {
                    Image(uiImage: thumbnail)
                        .resizable()
                        .scaledToFill()
                } else {
                    Image(systemName: "photo")
                        .font(.title3)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .frame(width: 88, height: 52)
            .clipped()
            Text(image.name)
                .font(.caption2)
                .lineLimit(1)
                .truncationMode(.middle)
                .padding(.horizontal, 5)
                .frame(width: 88, height: 20)
        }
        .background(.white.opacity(0.13), in: RoundedRectangle(cornerRadius: 9))
        .clipShape(RoundedRectangle(cornerRadius: 9))
        .task(id: image.id) {
            let result = await pictures.load(image, maxDimension: 180)
            if !Task.isCancelled, case .success(let bitmap) = result { thumbnail = bitmap }
        }
    }
}

@MainActor
private final class ImagePictures {
    private let yard: Yard
    private let sessionId: String
    private let bytes = NSCache<NSString, NSData>()
    private let bitmaps = NSCache<NSString, UIImage>()
    private var loading: [String: Task<Result<Data, YardError>, Never>] = [:]

    init(yard: Yard, sessionId: String) {
        self.yard = yard
        self.sessionId = sessionId
        bytes.totalCostLimit = 20 * 1024 * 1024
        bitmaps.totalCostLimit = 48 * 1024 * 1024
    }

    func load(_ image: CanvasImage, maxDimension: Int) async -> Result<UIImage, YardError> {
        let key = "\(maxDimension):\(image.id)" as NSString
        if let bitmap = bitmaps.object(forKey: key) { return .success(bitmap) }
        let result = await imageData(image)
        return result.flatMap { data in
            let options = [kCGImageSourceShouldCache: false] as CFDictionary
            let size: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxDimension,
            ]
            guard let source = CGImageSourceCreateWithData(data as CFData, options),
                  let rendered = CGImageSourceCreateThumbnailAtIndex(source, 0, size as CFDictionary) else {
                return .failure(YardError("This image format couldn’t be displayed on iPhone."))
            }
            let bitmap = UIImage(cgImage: rendered)
            bitmaps.setObject(bitmap, forKey: key, cost: rendered.bytesPerRow * rendered.height)
            return .success(bitmap)
        }
    }

    private func imageData(_ image: CanvasImage) async -> Result<Data, YardError> {
        let key = image.id as NSString
        if let data = bytes.object(forKey: key) { return .success(data as Data) }
        if let pending = loading[image.id] { return await pending.value }
        let job = Task { await yard.canvasImageData(image, sessionId: sessionId) }
        loading[image.id] = job
        let result = await job.value
        if case .success(let data) = result { bytes.setObject(data as NSData, forKey: key, cost: data.count) }
        loading[image.id] = nil
        return result
    }
}
