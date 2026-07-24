import SwiftUI

// The render-window model (ticket 21 — smooth manual scroll).
//
// Ticket 13 windowed the column: only the words near the viewport render, and
// the window is driven by a COARSE quantized scroll band (`Band`) so state
// changes every `bandQuantum` points of scrolling, not every frame. Ticket 21
// moves that band OUT of ReadingView `@State` and into this small
// `@Observable` box, which confines what a band crossing invalidates:
//
//   before (ticket 13): band crossing → `@State scrollBand` write →
//     ALL of ReadingView.body re-evaluates (toolbar, bottom bar, overlays,
//     footer, and the whole ColumnView subtree) — the manual-scroll hitch.
//
//   after (ticket 21): band crossing → `band` write on this box →
//     only ColumnView.body re-evaluates (it is the sole reader of `band`,
//     via `renderWindow(in:fallbackViewportHeight:)`), and inside it only
//     the lines entering the window materialize (see ColumnLineView).
//     ReadingView.body never runs during a manual scroll.
//
// The write side is unchanged: ReadingView's `onScrollGeometryChange(for:
// Band.self)` still quantizes and Equatable-gates, so `band` is only written
// once per `bandQuantum` points — this box changes WHO observes the value,
// not how often it changes.
@Observable
@MainActor
final class ScrollWindowModel {
    /// Quantized viewport band. Equatable so the scroll geometry callback
    /// only fires `action` (and thus only writes `band`) on a real crossing.
    struct Band: Equatable {
        let index: Int
        let viewportHeight: CGFloat
    }

    /// Scroll distance (points) between band crossings — the ONLY cadence at
    /// which scrolling invalidates any SwiftUI view.
    static let bandQuantum: CGFloat = 256
    /// Extra points rendered above/below the viewport.
    static let windowBuffer: CGFloat = 700

    /// Current band, or nil before the first scroll callback (and reset on a
    /// chapter switch). Written by ReadingView's scroll geometry callback;
    /// read ONLY inside ColumnView.body.
    var band: Band?

    /// Quantizes a scroll geometry into a band (pure; used by the
    /// `onScrollGeometryChange` transform, which runs off the render path).
    static func band(from geometry: ScrollGeometry) -> Band {
        Band(
            index: Int((geometry.visibleRect.minY / bandQuantum).rounded(.down)),
            viewportHeight: geometry.containerSize.height
        )
    }

    /// The word range ColumnView materializes: the current band plus a
    /// buffer. Reading this inside ColumnView.body is what makes ColumnView
    /// (and nothing above it) the view a band crossing invalidates.
    /// `fallbackViewportHeight` covers the moment before the first scroll
    /// callback, when only the page geometry is known.
    func renderWindow(
        in column: ChapterLayout, fallbackViewportHeight: CGFloat
    ) -> Range<Int> {
        guard let band else {
            // Before the first scroll callback: render the top of the column.
            return column.wordRange(
                intersecting: 0...(max(fallbackViewportHeight, 400) + Self.windowBuffer)
            )
        }
        let minY = CGFloat(band.index) * Self.bandQuantum - Self.windowBuffer
        let maxY = CGFloat(band.index + 1) * Self.bandQuantum
            + band.viewportHeight + Self.windowBuffer
        return column.wordRange(intersecting: minY...maxY)
    }
}
