import SwiftUI
import UIKit

/// Both pictures live in the same zooming view, so comparison stays registered while panning.
struct ImageZoomView: UIViewRepresentable {
    let image: UIImage
    let label: String
    let comparison: UIImage?
    let fraction: Double

    func makeUIView(context: Context) -> ImageViewport {
        ImageViewport(frame: .zero)
    }

    func updateUIView(_ view: ImageViewport, context: Context) {
        view.show(image, comparison: comparison, fraction: fraction)
        view.accessibilityLabel = label
    }
}

final class ImageViewport: UIScrollView, UIScrollViewDelegate {
    private let canvas = UIView()
    private let primary = UIImageView()
    private let overlay = UIImageView()
    private let reveal = CALayer()
    private let divider = UIView()
    private var lastSize = CGSize.zero
    private var fraction = 0.5

    override init(frame: CGRect) {
        super.init(frame: frame)
        delegate = self
        contentInsetAdjustmentBehavior = .never
        showsVerticalScrollIndicator = false
        showsHorizontalScrollIndicator = false
        minimumZoomScale = 1
        maximumZoomScale = 8
        isAccessibilityElement = true
        accessibilityIdentifier = "canvas-image-stage"
        accessibilityValue = "100%"
        backgroundColor = .black
        addSubview(canvas)
        for view in [primary, overlay] {
            view.contentMode = .scaleAspectFit
            canvas.addSubview(view)
        }
        overlay.backgroundColor = .black
        overlay.layer.mask = reveal
        reveal.backgroundColor = UIColor.black.cgColor
        divider.backgroundColor = .white
        divider.isUserInteractionEnabled = false
        canvas.addSubview(divider)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is unavailable") }

    func show(_ image: UIImage, comparison: UIImage?, fraction: Double) {
        let changed = primary.image !== image
        primary.image = image
        overlay.image = comparison
        overlay.isHidden = comparison == nil
        divider.isHidden = comparison == nil
        self.fraction = fraction
        if changed { fitImage() }
        layoutComparison()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if bounds.size != lastSize {
            lastSize = bounds.size
            fitImage()
        }
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { canvas }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        accessibilityValue = "\(Int((zoomScale * 100).rounded()))%"
        centerImage()
        layoutComparison()
    }

    private func fitImage() {
        guard let size = primary.image?.size, size.width > 0, size.height > 0,
              bounds.width > 0, bounds.height > 0 else { return }
        setZoomScale(1, animated: false)
        let fit = min(bounds.width / size.width, bounds.height / size.height)
        canvas.frame = CGRect(origin: .zero, size: CGSize(width: size.width * fit, height: size.height * fit))
        primary.frame = canvas.bounds
        overlay.frame = canvas.bounds
        contentSize = canvas.bounds.size
        centerImage()
        setContentOffset(CGPoint(x: -contentInset.left, y: -contentInset.top), animated: false)
        layoutComparison()
    }

    private func centerImage() {
        let x = max(0, (bounds.width - contentSize.width) / 2)
        let y = max(0, (bounds.height - contentSize.height) / 2)
        contentInset = UIEdgeInsets(top: y, left: x, bottom: y, right: x)
    }

    private func layoutComparison() {
        let edge = canvas.bounds.width * CGFloat(fraction)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        reveal.frame = CGRect(x: 0, y: 0, width: edge, height: canvas.bounds.height)
        divider.frame = CGRect(x: edge, y: 0, width: 2 / zoomScale, height: canvas.bounds.height)
        CATransaction.commit()
    }
}
