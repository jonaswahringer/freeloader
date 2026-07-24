import SwiftUI

// The windowed renderer for the continuous reading column (ticket 13,
// replacing PageView).
//
// The view owns the chapter's full coordinate space (a frame as tall as the
// whole column) but only materializes the words inside `window` — the range
// the reading view computed from the scroll viewport plus a buffer. Everything
// else is empty space, so a 200K-word chapter renders a few hundred Texts at
// a time while scrolling stays native.
//
// Every rendered word is its own Text positioned at its layout frame, so the
// Dock-style magnifier is pure visual scale: the word under the amber cursor
// grows to MagnifierTunables.maxScale, same-line neighbors swell with a
// raised-cosine falloff, and nothing ever reflows. A single amber capsule
// slides under the current word, and a spatial tap jumps the cursor to the
// nearest body word — or to a chapter/section title when the tap lands on one.
//
// Selection (ticket 08): a drag that starts on a word sweeps out a word range
// (per-line amber wash), releasing surfaces the Define/Explain/Note menu. On
// macOS a plain mouse drag does this directly (mouse drags don't pan a
// ScrollView); on iPad a short press-then-drag selects so one-finger pans
// still scroll.

struct ColumnView: View {
    let layout: ChapterLayout
    /// Global word range to actually render (viewport + buffer).
    let window: Range<Int>
    let scheme: ColorScheme
    /// Global word index of the cursor (may be outside the window).
    let cursor: Int
    let magnify: Bool
    /// In-progress or committed selection (global word indices).
    let selection: Range<Int>?
    /// True once a selection drag has ended — shows the Define/Explain menu.
    let menuVisible: Bool
    /// Whether the selection menu offers the Note action (needs a real book).
    let canNote: Bool
    /// Anchored notes intersecting this chapter (ticket 10), as global word
    /// ranges — rendered as faint amber underlines.
    let noteRanges: [Range<Int>]
    let onTapWord: (Int) -> Void
    let onSelectionChanged: (Range<Int>?) -> Void
    let onSelectionEnded: () -> Void
    let onSelectionAction: (SelectionAction) -> Void

    /// Transient drag state.
    @State private var dragAnchor: Int?
    @State private var dragRejected = false
    /// Last single-tap (word id + time): a second tap on the same word within
    /// `doubleTapWindow` upgrades to a one-word selection with the menu shown,
    /// so double-clicking the highlighted word reaches Define/Explain/Note.
    @State private var lastTap: (word: Int, at: Date)?
    private static let doubleTapWindow: TimeInterval = 0.35

    private var windowWords: ArraySlice<LayoutWord> {
        layout.words[window.clamped(to: 0..<layout.wordCount)]
    }

    /// Block chrome whose frame intersects the rendered window's vertical band
    /// (plus a margin so a card starting just above the window still draws).
    private var visibleDecorations: [LayoutDecoration] {
        let ww = windowWords
        guard let first = ww.first, let last = ww.last else { return layout.decorations }
        let minY = first.frame.minY - 500
        let maxY = last.frame.maxY + 500
        return layout.decorations.filter { $0.frame.maxY >= minY && $0.frame.minY <= maxY }
    }

    private var currentWord: LayoutWord? {
        guard window.contains(cursor), layout.words.indices.contains(cursor) else {
            return nil
        }
        return layout.words[cursor]
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            // Content-block chrome (ticket 20): box cards, quote rules, code
            // panels, list markers — drawn behind everything else so selection
            // washes and the cursor capsule read on top. Windowed like the words
            // so a chapter with hundreds of list items stays cheap.
            ForEach(visibleDecorations) { decoration in
                decorationView(decoration)
            }

            // Note underlines: a thin amber pencil line beneath each noted
            // line — persistent, quieter than both cursor and selection.
            ForEach(Array(noteRects.enumerated()), id: \.offset) { _, rect in
                Capsule()
                    .fill(ReadingPalette.noteUnderline(scheme))
                    .frame(width: rect.width + 4, height: 2)
                    .position(x: rect.midX, y: rect.maxY + 3.5)
            }

            // Selection wash: one rounded rect per selected line, behind
            // both the cursor capsule and the text.
            ForEach(Array(selectionRects.enumerated()), id: \.offset) { _, rect in
                RoundedRectangle(cornerRadius: 5, style: .continuous)
                    .fill(ReadingPalette.selectionHighlight(scheme))
                    .frame(width: rect.width + 9, height: rect.height + 4)
                    .position(x: rect.midX, y: rect.midY + 1)
            }

            // The amber cursor: one capsule sliding beneath the line. Skipped
            // when the cursor rests on a heading — the title block "ignites"
            // instead (a structural stop reads differently from a word sweep).
            if let current = currentWord, !current.isHeading {
                let pad = MagnifierTunables.highlightPadding
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .fill(ReadingPalette.cursorHighlight(scheme))
                    .frame(
                        width: current.frame.width + pad.width,
                        height: current.frame.height + pad.height
                    )
                    .scaleEffect(
                        magnify && current.magnifies ? MagnifierTunables.maxScale : 1,
                        anchor: MagnifierTunables.anchor
                    )
                    .position(x: current.frame.midX, y: current.frame.midY + 1)
            }

            // Headers are few per chapter — always rendered.
            ForEach(layout.blocks) { block in
                blockView(block)
            }

            // Heading words are cursor stops only — the title block draws their
            // text, so they never render a glyph here.
            ForEach(windowWords) { word in
                if !word.isHeading {
                    WordGlyph(word: word, scale: scale(for: word), xOffset: xOffset(for: word))
                        .equatable()
                }
            }

            if menuVisible, let position = menuPosition {
                SelectionMenu(scheme: scheme, canNote: canNote, onAction: onSelectionAction)
                    .position(position)
                    .transition(.scale(scale: 0.9).combined(with: .opacity))
            }
        }
        .frame(
            width: layout.spec.columnWidth, height: layout.totalHeight,
            alignment: .topLeading
        )
        .contentShape(Rectangle())
        .gesture(selectionGesture)
        .gesture(
            SpatialTapGesture().onEnded { tap in
                // Title blocks draw the heading text; the synthetic heading word
                // is hit-tested here so a tap ignites the structural stop.
                if let headingID = nearestHeading(at: tap.location) {
                    lastTap = nil
                    if selection != nil {
                        onSelectionAction(.dismiss)
                    } else {
                        onTapWord(headingID)
                    }
                    return
                }
                guard let hit = nearestWord(to: tap.location) else {
                    if selection != nil { onSelectionAction(.dismiss) }
                    return
                }
                if let last = lastTap, last.word == hit.id,
                   Date().timeIntervalSince(last.at) < Self.doubleTapWindow {
                    lastTap = nil
                    onSelectionChanged(hit.id..<(hit.id + 1))
                    onSelectionEnded()
                } else {
                    lastTap = (hit.id, Date())
                    if selection != nil {
                        onSelectionAction(.dismiss)
                    } else {
                        onTapWord(hit.id)
                    }
                }
            }
        )
    }

    // MARK: Selection drag

    #if os(macOS)
    /// Mouse drags never pan a macOS ScrollView, so a plain drag selects.
    private var selectionGesture: some Gesture {
        DragGesture(minimumDistance: 5)
            .onChanged { value in
                dragChanged(start: value.startLocation, location: value.location)
            }
            .onEnded { _ in dragEnded() }
    }
    #else
    /// On iPad a bare drag must stay a scroll pan — selection is a short
    /// press-then-drag (like text selection loupes).
    private var selectionGesture: some Gesture {
        LongPressGesture(minimumDuration: 0.25)
            .sequenced(before: DragGesture(minimumDistance: 0))
            .onChanged { value in
                guard case .second(true, let drag?) = value else { return }
                dragChanged(start: drag.startLocation, location: drag.location)
            }
            .onEnded { value in
                if case .second = value { dragEnded() }
            }
    }
    #endif

    private func dragChanged(start: CGPoint, location: CGPoint) {
        if dragAnchor == nil && !dragRejected {
            if let hit = selectionHit(start, maxCost: 460) {
                dragAnchor = hit.id
            } else {
                dragRejected = true
            }
        }
        if let anchor = dragAnchor, let current = selectionHit(location) {
            let lo = min(anchor, current.id)
            let hi = max(anchor, current.id)
            onSelectionChanged(lo..<(hi + 1))
        }
    }

    private func dragEnded() {
        let wasSelecting = dragAnchor != nil
        dragAnchor = nil
        dragRejected = false
        if wasSelecting { onSelectionEnded() }
    }

    /// Word nearest the point for selection: line distance dominates, then
    /// horizontal distance — so sweeping below a line still tracks it.
    /// `maxCost` gates drag *starts* (must begin close to actual text).
    /// Scans only the rendered window (drags happen in the visible band).
    private func selectionHit(
        _ point: CGPoint, maxCost: CGFloat = .infinity
    ) -> LayoutWord? {
        var best: (word: LayoutWord, cost: CGFloat)?
        for word in windowWords {
            if word.isHeading { continue }  // headings aren't selectable
            let f = word.frame
            let dy = max(0, max(f.minY - point.y, point.y - f.maxY))
            let dx = max(0, max(f.minX - point.x, point.x - f.maxX))
            let cost = dy * 100 + dx
            if cost < (best?.cost ?? .infinity) { best = (word, cost) }
        }
        guard let best, best.cost <= maxCost else { return nil }
        return best.word
    }

    /// One rect per selected line inside the render window.
    private var selectionRects: [CGRect] {
        guard let selection else { return [] }
        return lineRects(of: selection)
    }

    /// Per-line rects for every note range that touches the window.
    private var noteRects: [CGRect] {
        noteRanges.flatMap(lineRects(of:))
    }

    /// Groups a global word range into one rect per rendered line.
    private func lineRects(of range: Range<Int>) -> [CGRect] {
        let clamped = range
            .clamped(to: 0..<layout.wordCount)
            .clamped(to: window.clamped(to: 0..<layout.wordCount))
        guard !clamped.isEmpty else { return [] }
        var rects: [CGRect] = []
        var current: CGRect?
        for word in layout.words[clamped] {
            if word.isHeading { continue }  // headings don't wear selection/note washes
            if let c = current, abs(c.minY - word.frame.minY) < 1 {
                current = c.union(word.frame)
            } else {
                if let c = current { rects.append(c) }
                current = word.frame
            }
        }
        if let c = current { rects.append(c) }
        return rects
    }

    /// Menu floats above the selection's first line (below the last line
    /// when the selection starts too close to the column top), clamped into
    /// the column.
    private var menuPosition: CGPoint? {
        guard let first = selectionRects.first, let last = selectionRects.last else {
            return nil
        }
        let halfWidth: CGFloat = canNote ? 128 : 95
        let width = layout.spec.columnWidth
        let x = min(max(first.midX, halfWidth), max(width - halfWidth, halfWidth))
        let y = first.minY > 52 ? first.minY - 30 : last.maxY + 32
        return CGPoint(x: x, y: y)
    }

    /// Dock falloff: only the cursor's own line swells, by word distance.
    /// Code lines and headings never magnify (ticket 20 — swelling a whole
    /// verbatim line is noise).
    private func scale(for word: LayoutWord) -> CGFloat {
        guard magnify, word.magnifies,
              let current = currentWord, current.magnifies,
              word.line == current.line
        else { return 1 }
        return MagnifierTunables.scale(distance: Double(abs(word.id - current.id)))
    }

    /// Dock push-apart: neighbors on the cursor's line shift outward so the
    /// swollen words never overlap. A word moves by half the cursor word's
    /// extra width, the full extra width of every swollen word between them
    /// (ids on one line are contiguous), and half its own — the spacing each
    /// pair needs to keep its original gap.
    private func xOffset(for word: LayoutWord) -> CGFloat {
        guard magnify,
              let current = currentWord,
              word.id != current.id,
              word.line == current.line
        else { return 0 }
        var shift = (extraWidth(of: current) + extraWidth(of: word)) / 2
        for id in (min(word.id, current.id) + 1)..<max(word.id, current.id) {
            shift += extraWidth(of: layout.words[id])
        }
        let direction: CGFloat = word.id > current.id ? 1 : -1
        return direction * shift * MagnifierTunables.pushApart
    }

    /// Width a word gains from magnification (0 when outside the falloff).
    private func extraWidth(of word: LayoutWord) -> CGFloat {
        word.frame.width * (scale(for: word) - 1)
    }

    /// Synthetic heading word for a tap inside a chapter/section title block.
    private func nearestHeading(at point: CGPoint) -> Int? {
        for block in layout.blocks {
            guard let id = block.headingWordID else { continue }
            let frame = block.frame.insetBy(dx: -6, dy: -6)
            if frame.contains(point) { return id }
        }
        return nil
    }

    /// Word whose (slightly inflated) frame contains or is nearest the point.
    private func nearestWord(to point: CGPoint) -> LayoutWord? {
        var best: (word: LayoutWord, distance: CGFloat)?
        for word in windowWords {
            if word.isHeading { continue }
            let f = word.frame.insetBy(dx: -6, dy: -4)
            if f.contains(point) { return word }
            // Same line band only — no jumping across lines on a miss.
            guard point.y >= f.minY, point.y <= f.maxY else { continue }
            let dx = point.x < f.minX ? f.minX - point.x : point.x - f.maxX
            if dx < 24, dx < (best?.distance ?? .infinity) {
                best = (word, dx)
            }
        }
        return best?.word
    }

    /// Draws one content-block decoration (ticket 20) at its column frame.
    @ViewBuilder
    private func decorationView(_ decoration: LayoutDecoration) -> some View {
        let f = decoration.frame
        switch decoration.kind {
        case .box(let label):
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(ReadingPalette.boxFill(scheme))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(ReadingPalette.boxBorder(scheme), lineWidth: 1)
                )
                .overlay(alignment: .topLeading) {
                    if let label {
                        Text(label.uppercased())
                            .font(.system(size: layout.spec.fontSize * 0.6, weight: .semibold))
                            .tracking(1.8)
                            .foregroundStyle(ReadingPalette.brand(scheme))
                            .padding(.leading, layout.spec.boxPadding)
                            .padding(.top, layout.spec.boxPadding * 0.85)
                    }
                }
                .frame(width: f.width, height: f.height)
                .position(x: f.midX, y: f.midY)
        case .quote:
            Capsule()
                .fill(ReadingPalette.brand(scheme).opacity(0.5))
                .frame(width: f.width, height: f.height)
                .position(x: f.midX, y: f.midY)
        case .code:
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(ReadingPalette.codePanel(scheme))
                .frame(width: f.width, height: f.height)
                .position(x: f.midX, y: f.midY)
        case .listMarker(let marker):
            Text(marker)
                .font(.system(size: layout.spec.fontSize * 0.92, design: .serif))
                .foregroundStyle(ReadingPalette.brand(scheme).opacity(0.85))
                .frame(width: max(f.width - 10, 4), height: f.height, alignment: .trailing)
                .position(x: max(f.width - 10, 4) / 2, y: f.midY)
        }
    }

    @ViewBuilder
    private func blockView(_ block: LayoutBlock) -> some View {
        // Ticket 17 "ignite": when the cursor stops on this heading, the title
        // itself lights amber (the reader's-focus language) with a soft glow and
        // an underline that sweeps in — distinct from the word-sweep capsule so a
        // structural boundary reads as a boundary, not another highlighted word.
        let ignited = block.headingWordID != nil && block.headingWordID == cursor
        Group {
            switch block.kind {
            case .kicker(let text):
                Text(text.uppercased())
                    .font(.system(size: 12, weight: .semibold))
                    .tracking(3.2)
                    .foregroundStyle(ReadingPalette.brand(scheme))
            case .chapterTitle(let text):
                headingTitle(text, size: layout.spec.fontSize * 1.9,
                             weight: .bold, ignited: ignited)
            case .sectionTitle(let text):
                headingTitle(text, size: layout.spec.fontSize * 1.25,
                             weight: .semibold, ignited: ignited)
            }
        }
        .frame(width: block.frame.width, alignment: .topLeading)
        .position(x: block.frame.midX, y: block.frame.midY)
    }

    @ViewBuilder
    private func headingTitle(
        _ text: String, size: CGFloat, weight: Font.Weight, ignited: Bool
    ) -> some View {
        Text(text)
            .font(.system(size: size, weight: weight, design: .serif))
            .foregroundStyle(
                ignited ? ReadingPalette.brand(scheme) : ReadingPalette.ink(scheme)
            )
            .shadow(
                color: ReadingPalette.brand(scheme).opacity(ignited ? 0.45 : 0),
                radius: ignited ? 14 : 0
            )
            .overlay(alignment: .bottomLeading) {
                Capsule()
                    .fill(ReadingPalette.brand(scheme).opacity(0.7))
                    .frame(height: 2)
                    .frame(maxWidth: ignited ? .infinity : 0, alignment: .leading)
                    .offset(y: 7)
            }
    }
}

/// A single positioned word. Equatable so a cursor tick only re-renders the
/// handful of words whose scale changed.
struct WordGlyph: View, Equatable {
    let word: LayoutWord
    let scale: CGFloat
    let xOffset: CGFloat

    static func == (lhs: WordGlyph, rhs: WordGlyph) -> Bool {
        lhs.word.id == rhs.word.id
            && lhs.scale == rhs.scale
            && lhs.xOffset == rhs.xOffset
            && lhs.word.frame == rhs.word.frame
    }

    var body: some View {
        Text(word.text)
            .fixedSize()
            .scaleEffect(scale, anchor: MagnifierTunables.anchor)
            .position(x: word.frame.midX + xOffset, y: word.frame.midY)
    }
}
