import Foundation
import CoreGraphics
import ImageIO
import PDFKit
import UniformTypeIdentifiers

/// Ticket 24 — capture a book's real cover at import time, but **only when
/// page 1 is confidently a designed cover**.
///
/// Two things force this shape:
///
/// - `Book` keeps only a bare `sourceFileName` and `PDFImporter` drops
///   security-scoped access when it returns, so the PDF is unreachable
///   afterwards. Cover capture happens during import or never.
/// - Page 1 is a cover in most commercial PDFs and a title page, a blank, or
///   the first page of content in others, and nothing in the file says which.
///   Rather than presenting a white rectangle with a title on it as a cover,
///   this refuses what it can't recognise and the shelf draws a generated
///   subject cover instead — which looks deliberate rather than broken.
///
/// ## Calibration (2026-07-25, the user's 9-book library)
///
/// Measured page 0 against pages 1–4 of every book in `~/localdocs/books`
/// (throwaway CLI harness, same technique tickets 06 and 20 used). Page 0 was
/// the real cover in **all 9**, verified by eye:
///
/// | | ink | words |
/// |---|---|---|
/// | covers (n=9) | 0.24 – 1.00 | 0 – 20 |
/// | title/front-matter pages | 0.01 – 0.10 | 4 – 46 |
/// | body-text pages | 0.02 – 0.20 | 106 – 914 |
///
/// The two families separate cleanly, but *neither signal alone does it*: a
/// dense mathematics page reaches ink 0.20, brushing the lightest cover
/// (O'Reilly's white-field animal covers sit at 0.24), and a title page has as
/// few words as a cover. Ink **and** word count together leave a wide gap.
///
/// A first cut of this gate demanded ink ≥ 0.55 or a large saturated area, on
/// the reasoning that covers are full-bleed and colourful. Rendering the real
/// books showed that rejecting 4 of 9 genuine covers, including every
/// white-field O'Reilly one — the reasoning was fine and the thresholds were
/// fiction. Re-tune against a render, not against intuition.
enum CoverExtraction {
    enum Tuning {
        /// Stored cover width in pixels — 400 covers the 132pt hero card at 3×.
        static let renderWidth = 400
        /// Below this a pixel is paper, not ink.
        static let whitePoint = 0.92
        /// Lightest real cover measured 0.24; the heaviest text page 0.20.
        static let minInkFraction = 0.22
        /// Heaviest real cover measured 20 words; the lightest body page 106.
        /// This is what stops a dense page of prose passing as a cover.
        static let maxWords = 60
        /// Luminance spread — detail, not brightness. Rules out a page that is
        /// one solid colour, which every other test would happily accept.
        static let minLuminanceSpread = 0.06
    }

    /// Renders page 1 and returns PNG data, or nil when it isn't confidently a
    /// cover. Safe to call off the main actor.
    static func coverPNG(url: URL) -> Data? {
        guard let doc = PDFDocument(url: url), !doc.isLocked,
              let page = doc.page(at: 0), let cgPage = page.pageRef
        else { return nil }

        let words = (page.string ?? "").split(whereSeparator: { $0.isWhitespace }).count
        guard words <= Tuning.maxWords else { return nil }
        return coverPNG(page: cgPage)
    }

    /// Renders and gates on the pixels alone — the word-count test lives in the
    /// caller, which is the layer that has a `PDFPage` to ask.
    static func coverPNG(page: CGPDFPage) -> Data? {
        let box = page.getBoxRect(.cropBox)
        guard box.width > 1, box.height > 1 else { return nil }

        let width = Tuning.renderWidth
        let scale = CGFloat(width) / box.width
        let height = max(1, Int((box.height * scale).rounded()))
        let bounds = CGRect(x: 0, y: 0, width: width, height: height)

        guard let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
        ) else { return nil }

        // PDF pages carry no background of their own; paper is white.
        ctx.setFillColor(gray: 1, alpha: 1)
        ctx.fill(bounds)
        ctx.interpolationQuality = .high
        ctx.concatenate(page.getDrawingTransform(
            .cropBox, rect: bounds, rotate: 0, preserveAspectRatio: true
        ))
        ctx.clip(to: box)
        ctx.drawPDFPage(page)

        guard let stats = analyze(ctx: ctx, width: width, height: height) else { return nil }
        guard stats.ink >= Tuning.minInkFraction else { return nil }
        guard stats.spread >= Tuning.minLuminanceSpread else { return nil }
        guard let image = ctx.makeImage() else { return nil }
        return png(from: image)
    }

    // MARK: Recogniser

    private struct Stats {
        /// Share of pixels darker than paper.
        let ink: Double
        /// Standard deviation of luminance.
        let spread: Double
    }

    private static func analyze(ctx: CGContext, width: Int, height: Int) -> Stats? {
        guard let raw = ctx.data else { return nil }
        let bytesPerRow = ctx.bytesPerRow
        let pixels = raw.bindMemory(to: UInt8.self, capacity: bytesPerRow * height)

        var inked = 0
        var samples = 0
        var sum = 0.0
        var sumSquares = 0.0

        // Every other pixel in both directions: ~20k samples at 400pt wide,
        // far more than this decision needs.
        for y in stride(from: 0, to: height, by: 2) {
            for x in stride(from: 0, to: width, by: 2) {
                let offset = y * bytesPerRow + x * 4
                let r = Double(pixels[offset]) / 255
                let g = Double(pixels[offset + 1]) / 255
                let b = Double(pixels[offset + 2]) / 255
                let luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b

                if luminance < Tuning.whitePoint { inked += 1 }
                sum += luminance
                sumSquares += luminance * luminance
                samples += 1
            }
        }

        guard samples > 0 else { return nil }
        let count = Double(samples)
        let mean = sum / count
        let variance = max(0, sumSquares / count - mean * mean)
        return Stats(ink: Double(inked) / count, spread: variance.squareRoot())
    }

    private static func png(from image: CGImage) -> Data? {
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            data, UTType.png.identifier as CFString, 1, nil
        ) else { return nil }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return data as Data
    }
}
