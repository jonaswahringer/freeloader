import SwiftUI

// The windowed renderer for the continuous reading column (ticket 13,
// replacing PageView).
//
// The view owns the chapter's full coordinate space (a frame as tall as the
// whole column) but only materializes the words inside `window` — the range
// derived HERE from the observable scroll-window model (viewport band plus a
// buffer). Everything else is empty space, so a 200K-word chapter renders a
// few hundred Texts at a time while scrolling stays native.
//
// Invalidation architecture (ticket 21 — smooth manual scroll). What each
// kind of change re-evaluates:
//
//   • Scroll band crossing (every ScrollWindowModel.bandQuantum points):
//     `windowModel.band` is an @Observable property read only inside THIS
//     body, so a crossing invalidates ColumnView alone — ReadingView.body
//     (toolbar, bottom bar, overlays, footer) never runs during a manual
//     scroll. Inside, the words ForEach diffs ~a-viewport-of ColumnLineViews
//     by line index; only the lines entering/leaving the window materialize
//     or tear down. See ScrollWindowModel for the before/after.
//
//   • Cursor tick (playback, 4–10×/sec): the rendering granularity is the
//     layout LINE, not the word. Dock magnification and push-apart are
//     same-line effects, so `cursorID`-if-on-this-line is the only cursor
//     input a line has — a tick re-evaluates at most the two lines the
//     cursor left/entered (each an `.equatable()` ColumnLineView), and the
//     whole-chapter title-blocks layer (ColumnBlocksView) skips entirely
//     because it depends on the derived `ignitedHeadingID`, not the raw
//     cursor (nil for every body word).
//
//   • Unrelated ReadingView state (modals, checkpoint pulses…): this body
//     re-runs, but every line and the blocks layer compare equal — no glyph
//     work happens.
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
    /// Observable scroll window (ticket 21). Its `band` is read only in this
    /// view's body — a band crossing invalidates ColumnView, nothing above it.
    let windowModel: ScrollWindowModel
    /// Viewport height to window by before the first scroll callback lands.
    let fallbackViewportHeight: CGFloat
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
    /// Ticket 34: the copy item shows its brief "Copied" acknowledgement.
    let copyConfirmed: Bool
    /// Anchored notes intersecting this chapter (ticket 10), as global word
    /// ranges — rendered as faint amber underlines.
    let noteRanges: [Range<Int>]
    /// Ticket 33: this chapter's search matches as global word ranges. A wash
    /// layer like selection and notes — deliberately NOT a change to the words
    /// themselves, which would put per-match state back into the glyph path
    /// that tickets 21/22 spent their whole budget getting out of it.
    let searchRanges: [Range<Int>]
    /// Ticket 42: the sentence the PAUSED cursor sits in, or nil while playback
    /// runs (and while a selection or a modal owns the page). Another wash
    /// layer for the same reason as search and selection — the paused state
    /// must not reach the glyph path.
    let pausedSentence: Range<Int>?
    /// Suppresses the wash's fade-in (the only motion this view owns).
    let reduceMotion: Bool
    let onTapWord: (Int) -> Void
    /// Ticket 48: the reader activated the link the given word belongs to.
    /// Plain taps keep scrubbing the cursor, so this only ever fires from the
    /// deliberate gesture (⌘-click on macOS, a motionless press on iOS).
    var onActivateLink: (Int) -> Void = { _ in }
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
    /// Ticket 48. Tracked as plain state and read inside the EXISTING tap
    /// handler rather than added as a fourth gesture on the input plane: a new
    /// gesture would enter SwiftUI's arbitration with the selection drag and
    /// the spatial tap, which is the fragile part of this view.
    @State private var commandHeld = false
    /// The link id under the pointer, so the hover affordance changes only
    /// when it actually changes.
    @State private var hoveredLink: Int32?
    /// iOS: a press that moved is a selection sweep, not a link activation.
    @State private var pressMoved = false
    /// Tracks the pushed hand cursor so push/pop stay balanced.
    @State private var linkCursorShown = false
    /// Where an iOS press began, for the link branch in `dragEnded`.
    @State private var pressOrigin: CGPoint?

    /// Global word range to actually render (viewport + buffer), derived from
    /// the observable band. Reading it during body evaluation is what makes
    /// this view the one a band crossing invalidates.
    private var window: Range<Int> {
        windowModel.renderWindow(
            in: layout, fallbackViewportHeight: fallbackViewportHeight
        )
    }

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

    /// The heading word the cursor rests on, or nil for every body word — the
    /// ONLY cursor-derived value the title-blocks layer needs (ticket 21), so
    /// ordinary playback ticks never re-evaluate it. Deliberately NOT window-
    /// clamped: a title stays ignited even when scrolled out of the window,
    /// exactly as it did when blockView read the raw cursor.
    private var ignitedHeadingID: Int? {
        guard layout.words.indices.contains(cursor),
              layout.words[cursor].isHeading else { return nil }
        return cursor
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            // Everything drawn, collapsed to ONE accessibility element (22).
            contentLayers

            // The input plane (ticket 22). Both gestures attach HERE — to a
            // childless transparent view filling the column — instead of to the
            // content ZStack. A `.gesture` modifier makes SwiftUI attach
            // accessibility activation info to every node beneath it, and it
            // re-derives those attachments on each view-graph output update; with
            // the ~400 windowed glyphs underneath, a 20s scroll trace spent 81%
            // of main-thread CPU inside AccessibilityGestureModifier attachment
            // merging. An empty subtree makes that work O(1). Sits ABOVE the
            // content (identical hit area, same column coordinates) but BELOW the
            // selection menu, so the menu's own buttons still take their taps.
            Color.clear
                .contentShape(Rectangle())
                .gesture(selectionGesture)
                .gesture(spatialTapGesture)
                .accessibilityHidden(true)
                #if os(macOS)
                // Both live on the input plane for the same reason the
                // gestures do: a per-word `.onHover` is exactly the per-glyph
                // attachment ticket 22 removed.
                .onModifierKeysChanged(mask: .command) { _, modifiers in
                    commandHeld = !modifiers.isEmpty
                    if !commandHeld { setLinkCursor(false) }
                }
                .onContinuousHover(coordinateSpace: .local) { phase in
                    guard case .active(let point) = phase else {
                        hoveredLink = nil
                        return setLinkCursor(false)
                    }
                    // A tight radius: the hand must promise a link only when
                    // the pointer is actually ON one.
                    let id = nearestWord(to: point).flatMap {
                        $0.frame.insetBy(dx: -6, dy: -4).contains(point) ? $0.linkID : nil
                    }
                    guard id != hoveredLink else { return }
                    hoveredLink = id
                    // Shown only while ⌘ is down, because that is the only
                    // moment a click would actually follow the link.
                    setLinkCursor(commandHeld && id != nil)
                }
                #endif

            if menuVisible, let position = menuPosition {
                SelectionMenu(
                    scheme: scheme, canNote: canNote, copied: copyConfirmed,
                    onAction: onSelectionAction
                )
                    .position(position)
                    .transition(.scale(scale: 0.9).combined(with: .opacity))
            }
        }
        .frame(
            width: layout.spec.columnWidth, height: layout.totalHeight,
            alignment: .topLeading
        )
    }

    /// The drawn column. An explicit ZStack (not a Group — a Group would apply
    /// the accessibility modifiers to each layer separately) so it takes the
    /// parent's full proposal and the children's `.position` stays
    /// column-absolute, per ticket 21's lesson.
    private var contentLayers: some View {
        ZStack(alignment: .topLeading) {
            // Content-block chrome (ticket 20): box cards, quote rules, code
            // panels, list markers — drawn behind everything else so selection
            // washes and the cursor capsule read on top. Windowed like the words
            // so a chapter with hundreds of list items stays cheap.
            ForEach(visibleDecorations) { decoration in
                decorationView(decoration)
            }

            // Paused-sentence wash (ticket 42): the bottom-most wash, under
            // notes, search, selection and the cursor capsule — it is the
            // widest region any of them covers and the quietest thing on the
            // page, so everything else has to read on top of it. It exists to
            // answer "where am I, and where would I start again" the moment
            // the clock stops leaving the cursor somewhere arbitrary.
            ZStack(alignment: .topLeading) {
                ForEach(Array(pausedSentenceRects.enumerated()), id: \.offset) { _, rect in
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(ReadingPalette.pausedSentenceWash(scheme))
                        .frame(width: rect.width + 10, height: rect.height + 5)
                        .position(x: rect.midX, y: rect.midY + 1)
                }
            }
            .animation(
                reduceMotion ? nil : .easeOut(duration: 0.22), value: pausedSentence
            )

            // Note underlines: a thin amber pencil line beneath each noted
            // line — persistent, quieter than both cursor and selection.
            ForEach(Array(noteRects.enumerated()), id: \.offset) { _, rect in
                Capsule()
                    .fill(ReadingPalette.noteUnderline(scheme))
                    .frame(width: rect.width + 4, height: 2)
                    .position(x: rect.midX, y: rect.maxY + 3.5)
            }

            // Link rules (ticket 48): a thin cool underline per link, per
            // line. A wash layer rather than an underline attribute on the
            // word, for the same reason search and selection are — link-ness
            // must not reach the glyph path. Beneath the search and selection
            // washes because it is a permanent property of the text, and both
            // of those are transient reader intent that has to read on top.
            ForEach(Array(linkRuleRects.enumerated()), id: \.offset) { _, rect in
                Capsule()
                    .fill(ReadingPalette.linkRule(scheme))
                    .frame(width: rect.width + 2, height: 1)
                    .position(x: rect.midX, y: rect.maxY + 2.5)
            }

            // Search wash (ticket 33): every match in this chapter, in the
            // shelf's COOL hue rather than the page's amber — the page already
            // spends amber on the cursor, the selection and note underlines,
            // and a fourth would be indistinguishable among them. Cool also
            // says the right thing: it is the app pointing at the book, not
            // the book's own ink. Drawn beneath the selection wash so a
            // selection over a match still reads as a selection, and beneath
            // the cursor so the match the reader LANDED on is marked by the
            // amber cursor itself — no third treatment needed.
            ForEach(Array(searchRects.enumerated()), id: \.offset) { _, rect in
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .fill(SearchPalette.matchWash(scheme))
                    .frame(width: rect.width + 7, height: rect.height + 2)
                    .position(x: rect.midX, y: rect.midY + 1)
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

            // Headers are few per chapter — always rendered. Equatable on the
            // derived ignite id (not the raw cursor), so playback ticks
            // through body words never re-evaluate the titles.
            ColumnBlocksView(
                chapterID: layout.chapterID,
                spec: layout.spec,
                blocks: layout.blocks,
                scheme: scheme,
                ignitedHeadingID: ignitedHeadingID
            )
            .equatable()

            // The window's words, one Equatable sub-view per layout LINE
            // (ticket 21): a band crossing diffs line views by index and only
            // entering lines materialize; a cursor tick re-evaluates at most
            // the two lines it left/entered. Heading words are cursor stops
            // only — the title block draws their text, so their lines render
            // no glyph.
            ForEach(layout.lineRange(covering: window), id: \.self) { line in
                ColumnLineView(
                    chapterID: layout.chapterID,
                    spec: layout.spec,
                    lineIndex: line,
                    words: layout.words[layout.lines[line].wordRange],
                    cursorID: currentWord?.line == line ? cursor : nil,
                    magnify: magnify
                )
                .equatable()
            }
        }
        // One element for the whole column instead of one per glyph (22). The
        // per-word tree was never usable anyway — VoiceOver read a few hundred
        // disconnected fragments — and materializing it was the scroll's
        // dominant cost. Real spoken-reading support is a separate piece of work
        // (see the map's "Not yet specified").
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(accessibilityLabel))
    }

    /// Spatial tap: jump the cursor to the tapped word, ignite a tapped title,
    /// or (double tap) select the word and open the menu. Lives on the input
    /// plane above the content.
    private var spatialTapGesture: some Gesture {
        SpatialTapGesture().onEnded { tap in
            #if os(macOS)
            // Ticket 48: ⌘-click follows a link. Checked before everything
            // else so the tap never also scrubs the cursor, and gated on the
            // word actually being a link so ⌘-clicking prose is a normal tap.
            if commandHeld, let hit = nearestWord(to: tap.location), hit.isLink {
                lastTap = nil
                onActivateLink(hit.id)
                return
            }
            #endif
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
    }

    /// The column's single accessibility label (ticket 22) — the chapter title
    /// when the layout carries one, so the element is at least identifiable.
    private var accessibilityLabel: String {
        for block in layout.blocks {
            if case .chapterTitle(let text) = block.kind { return text }
        }
        return "Reading column"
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
                // Ticket 48: a press that never moved is the link gesture; one
                // that swept is a selection. Recorded here so `dragEnded` can
                // tell them apart without a second long-press gesture, which
                // would collide with this one.
                if hypot(
                    drag.location.x - drag.startLocation.x,
                    drag.location.y - drag.startLocation.y
                ) > 5 { pressMoved = true }
                pressOrigin = pressOrigin ?? drag.startLocation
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
        #if !os(macOS)
        // A motionless press on a link follows it instead of selecting the
        // word under it. Behaviour changes ONLY on link words, so ordinary
        // press-to-select and one-finger panning are untouched.
        if !pressMoved, let origin = pressOrigin,
           let hit = nearestWord(to: origin), hit.isLink {
            dragAnchor = nil
            dragRejected = false
            pressMoved = false
            pressOrigin = nil
            onSelectionChanged(nil)
            onActivateLink(hit.id)
            return
        }
        pressMoved = false
        pressOrigin = nil
        #endif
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

    /// Per-line rects for every search match that touches the window (33).
    private var searchRects: [CGRect] {
        searchRanges.flatMap(lineRects(of:))
    }

    /// One rect per (link, line) inside the render window (ticket 48).
    ///
    /// Grouped by link id AND line top, which is what gives a label wrapped
    /// across a line break one rule on each line, and keeps two different
    /// links sitting side by side from being joined into one rule. A single
    /// pass over the window — no per-word view, no per-word state.
    private var linkRuleRects: [CGRect] {
        var rects: [CGRect] = []
        var current: (id: Int32, rect: CGRect)?
        for word in windowWords {
            guard let id = word.linkID, !word.isHeading else {
                if let open = current { rects.append(open.rect) }
                current = nil
                continue
            }
            if let open = current, open.id == id,
               abs(open.rect.minY - word.frame.minY) < 1 {
                current = (id, open.rect.union(word.frame))
            } else {
                if let open = current { rects.append(open.rect) }
                current = (id, word.frame)
            }
        }
        if let open = current { rects.append(open.rect) }
        return rects
    }

    #if os(macOS)
    /// The hand cursor, pushed and popped in balanced pairs. Same
    /// `NSCursor.pointingHand` affordance the library shelf already uses.
    private func setLinkCursor(_ wanted: Bool) {
        if wanted, !linkCursorShown {
            linkCursorShown = true
            NSCursor.pointingHand.push()
        } else if !wanted, linkCursorShown {
            linkCursorShown = false
            NSCursor.pop()
        }
    }
    #endif

    /// Per-line rects for the paused sentence (ticket 42).
    private var pausedSentenceRects: [CGRect] {
        guard let pausedSentence else { return [] }
        return lineRects(of: pausedSentence)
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
        // Grown by roughly one item for ticket 34's Copy (sized on its wider
        // "Copied" state). Only ever a clamp against the column edges, so an
        // approximation costs at most a few points of drift near the margin.
        let halfWidth: CGFloat = canNote ? 174 : 134
        let width = layout.spec.columnWidth
        let x = min(max(first.midX, halfWidth), max(width - halfWidth, halfWidth))
        // Above the selection by default: in the middle of prose the capsule
        // lands in the leading between two lines, where it hides almost
        // nothing. The exception is the FIRST line under a title, where "just
        // above" is the title itself — and the capsule's `.ultraThinMaterial`
        // backdrop is opaque enough that it reads as the title being sliced
        // through, not as something sitting on top of it. (Selecting the first
        // word of chapter 1 is what made a perfectly-laid-out two-line chapter
        // title look clipped.) So above is allowed only when the band the
        // capsule would occupy is clear of every title block; otherwise it
        // goes below the selection, which is always prose.
        let above = first.minY - 30
        let clearsTitles = !layout.blocks.contains { block in
            block.headingWordID != nil
                && block.frame.maxY > above - Self.menuHalfHeight
                && block.frame.minY < above + Self.menuHalfHeight
        }
        let y = (first.minY > 52 && clearsTitles) ? above : last.maxY + 32
        return CGPoint(x: x, y: y)
    }

    /// Half of `SelectionMenu`'s fixed 32pt item height, rounded up for its
    /// border. Only ever used to keep the capsule off a title.
    private static let menuHalfHeight: CGFloat = 17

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
        case .attribution(let citation):
            // An em-dash lead-in, set quieter and smaller than the quote it
            // credits — the citation is the reader's way out of the quote, not
            // part of it.
            Text("— \(citation)")
                .font(.system(size: layout.spec.fontSize * 0.72, design: .serif))
                .italic()
                .foregroundStyle(ReadingPalette.inkFaded(scheme).opacity(0.85))
                .lineLimit(1)
                .frame(width: f.width, height: f.height, alignment: .topLeading)
                .position(x: f.midX, y: f.midY)
        case .code:
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(ReadingPalette.codePanel(scheme))
                .frame(width: f.width, height: f.height)
                .position(x: f.midX, y: f.midY)
        case .listMarker(let marker):
            Text(marker)
                .font(.system(
                    size: layout.spec.fontSize * 0.96,
                    weight: .semibold,
                    design: .serif
                ))
                .foregroundStyle(ReadingPalette.brand(scheme))
                .frame(width: max(f.width - 8, 4), height: f.height, alignment: .trailing)
                .position(x: max(f.width - 8, 4) / 2, y: f.midY)
        case .tableRow(let header, let dividers):
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: header ? 7 : 3, style: .continuous)
                    .fill(header
                        ? ReadingPalette.boxFill(scheme)
                        : ReadingPalette.paperGlow(scheme).opacity(0.45))
                RoundedRectangle(cornerRadius: header ? 7 : 3, style: .continuous)
                    .strokeBorder(ReadingPalette.boxBorder(scheme), lineWidth: 1)
                ForEach(Array(dividers.enumerated()), id: \.offset) { _, x in
                    Rectangle()
                        .fill(ReadingPalette.boxBorder(scheme))
                        .frame(width: 1, height: f.height)
                        .offset(x: x)
                }
            }
            .frame(width: f.width, height: f.height)
            .position(x: f.midX, y: f.midY)
        case .kicker(let label):
            // A plate's number, set above its legend in the same small caps a
            // box wears — the two are the same gesture, one with a card and one
            // without.
            Text(label.uppercased())
                .font(.system(size: layout.spec.fontSize * 0.6, weight: .semibold))
                .tracking(1.8)
                .foregroundStyle(ReadingPalette.brand(scheme))
                .lineLimit(1)
                .frame(width: f.width, height: f.height, alignment: .topLeading)
                .position(x: f.midX, y: f.midY)
        case .noteRule:
            Rectangle()
                .fill(ReadingPalette.boxBorder(scheme))
                .frame(width: f.width, height: 1)
                .position(x: f.midX, y: f.minY)
        case .noteMarker(let marker):
            // Right-aligned in its gutter, a hair above the note's first line —
            // the number is a reference, and it sits like one.
            Text(marker)
                .font(.system(size: layout.spec.asideSize * 0.95, design: .serif))
                .foregroundStyle(ReadingPalette.brand(scheme).opacity(0.75))
                .frame(width: max(f.width - 6, 4), height: f.height, alignment: .trailing)
                .position(x: max(f.width - 6, 4) / 2, y: f.midY)
        }
    }

}

/// One layout line of the render window (ticket 21) — the diffing unit
/// between the whole column and the per-word glyphs. Equatable on the cheap
/// keys that actually change what it draws: its slice bounds (stable per
/// layout), the layout's identity (chapterID + spec — frames are a pure
/// function of those), whether the cursor sits on THIS line (magnification
/// and push-apart are same-line effects; `cursorID` is nil from every other
/// line's point of view), and the magnify flag. Selection and notes never
/// touch glyphs (their washes are separate layers), so they are not inputs.
struct ColumnLineView: View, Equatable {
    let chapterID: String
    let spec: ColumnLayoutSpec
    /// Global line index (== identity in the enclosing ForEach).
    let lineIndex: Int
    /// This line's words, sliced from `ChapterLayout.words` — slice indices
    /// are GLOBAL word ids (word.id == its index), which the push-apart walk
    /// relies on. Not compared directly (the keys above pin it down).
    let words: ArraySlice<LayoutWord>
    /// Global id of the pacing cursor IF it rests on this line, else nil.
    let cursorID: Int?
    let magnify: Bool

    static func == (lhs: ColumnLineView, rhs: ColumnLineView) -> Bool {
        lhs.lineIndex == rhs.lineIndex
            && lhs.cursorID == rhs.cursorID
            && lhs.magnify == rhs.magnify
            && lhs.words.startIndex == rhs.words.startIndex
            && lhs.words.endIndex == rhs.words.endIndex
            && lhs.chapterID == rhs.chapterID
            && lhs.spec == rhs.spec
    }

    /// The cursor's word when it is on this line (always inside the slice).
    private var current: LayoutWord? {
        guard let cursorID, words.indices.contains(cursorID) else { return nil }
        return words[cursorID]
    }

    var body: some View {
        // The explicit ZStack matters: a custom view whose body ROOT is a bare
        // ForEach does not flatten into the enclosing container — its children
        // get an implicit stack layout that divides the size proposal, and the
        // glyphs' absolute `.position` coordinates resolve against the wrong
        // space (symptom: only the first word of each line renders, the rest
        // land thousands of points down the column). The ZStack takes the full
        // column proposal from the parent, so positions stay column-absolute.
        ZStack(alignment: .topLeading) {
            // Heading words are cursor stops only — the title block draws
            // their text, so they never render a glyph here.
            ForEach(words) { word in
                if !word.isHeading {
                    WordGlyph(word: word, scale: scale(for: word), xOffset: xOffset(for: word))
                        .equatable()
                }
            }
        }
    }

    /// Dock falloff: only the cursor's own line swells, by word distance —
    /// and `current` is non-nil only on that line. Code lines and headings
    /// never magnify (ticket 20 — swelling a whole verbatim line is noise).
    private func scale(for word: LayoutWord) -> CGFloat {
        guard magnify, word.magnifies, let current, current.magnifies else {
            return 1
        }
        return MagnifierTunables.scale(distance: Double(abs(word.id - current.id)))
    }

    /// Dock push-apart: neighbors on the cursor's line shift outward so the
    /// swollen words never overlap. A word moves by half the cursor word's
    /// extra width, the full extra width of every swollen word between them
    /// (ids on one line are contiguous, so they all live in this slice), and
    /// half its own — the spacing each pair needs to keep its original gap.
    private func xOffset(for word: LayoutWord) -> CGFloat {
        guard magnify, let current, word.id != current.id else { return 0 }
        var shift = (extraWidth(of: current) + extraWidth(of: word)) / 2
        for id in (min(word.id, current.id) + 1)..<max(word.id, current.id) {
            shift += extraWidth(of: words[id])
        }
        let direction: CGFloat = word.id > current.id ? 1 : -1
        return direction * shift * MagnifierTunables.pushApart
    }

    /// Width a word gains from magnification (0 when outside the falloff).
    private func extraWidth(of word: LayoutWord) -> CGFloat {
        word.frame.width * (scale(for: word) - 1)
    }
}

/// The whole-chapter title blocks (kicker, chapter title, section titles) —
/// isolated behind an Equatable barrier (ticket 21) so cursor ticks through
/// body words never re-evaluate them: the only cursor-derived input is
/// `ignitedHeadingID`, which stays nil during an ordinary sweep and changes
/// exactly when a heading ignites/extinguishes (preserving ticket 17's
/// animated treatment — the id change happens inside the caller's cursor
/// animation transaction).
struct ColumnBlocksView: View, Equatable {
    let chapterID: String
    let spec: ColumnLayoutSpec
    /// Not compared — pinned down by chapterID + spec like a line's words.
    let blocks: [LayoutBlock]
    let scheme: ColorScheme
    /// `LayoutBlock.headingWordID` of the ignited title, or nil.
    let ignitedHeadingID: Int?

    static func == (lhs: ColumnBlocksView, rhs: ColumnBlocksView) -> Bool {
        lhs.ignitedHeadingID == rhs.ignitedHeadingID
            && lhs.scheme == rhs.scheme
            && lhs.chapterID == rhs.chapterID
            && lhs.spec == rhs.spec
    }

    var body: some View {
        // Explicit ZStack for the same reason as ColumnLineView: a bare
        // ForEach body root would give the positioned title blocks an implicit
        // stack layout instead of the column's absolute coordinate space.
        ZStack(alignment: .topLeading) {
            ForEach(blocks) { block in
                blockView(block)
            }
        }
    }

    @ViewBuilder
    private func blockView(_ block: LayoutBlock) -> some View {
        // Ticket 17 "ignite": when the cursor stops on this heading, the title
        // itself lights amber (the reader's-focus language) with a soft glow and
        // an underline that sweeps in — distinct from the word-sweep capsule so a
        // structural boundary reads as a boundary, not another highlighted word.
        let ignited = block.headingWordID != nil && block.headingWordID == ignitedHeadingID
        Group {
            switch block.kind {
            case .kicker(let text):
                Text(text.uppercased())
                    .font(.system(size: 12, weight: .semibold))
                    .tracking(3.2)
                    .foregroundStyle(ReadingPalette.brand(scheme))
            case .chapterTitle(let text):
                headingTitle(text, size: spec.fontSize * spec.chapterTitleScale,
                             weight: .bold, ignited: ignited)
            case .sectionTitle(let text):
                headingTitle(text, size: spec.fontSize * spec.sectionTitleScale,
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
