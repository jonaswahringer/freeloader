import SwiftUI

// Focus Stream (see PresentationMode.focusStream): the text moves, the eye
// does not. The active word sits pinned at one focal point — horizontally
// centered, 30% down the surface — and the chapter streams through it at the
// pacing loop's rhythm. A quiet line above and below preserves nearby context
// without asking the eye to scan a wall of moving text.
//
// Graduated from FocusStreamPrototype.html's Variant B ("centered context
// block"), the layout the user picked; the ramps below carry the prototype's
// tuned values over.
//
// Deliberately a RENDERER only: it draws `ChapterLayout.words` around the
// same `cursor` the page mode uses, so `playbackLoop()`, HOLD boundaries,
// checkpoints, WPM and persistence all keep working unchanged — the mode
// switch swaps the drawing, never the timing authority. A word's `frame` is
// ignored entirely; only its order matters here.
//
// Pausing does not leave the mode: the context lines SHARPEN (less blur, more
// ink) so the reader can re-read the neighborhood in place, and a tap on any
// visible word scrubs the cursor to it — the same click-to-scrub contract as
// the page. Selection and notes remain page-mode affordances; the switcher's
// help text says so.

/// Tuned in the HTML prototype; kept together so a taste pass is one screen.
enum FocusStreamTunables {
    /// Focal line's vertical position as a fraction of the surface height —
    /// 30% from the top (the user's "70% up from the bottom").
    static let focusFraction: CGFloat = 0.30
    /// Words shown on each side of the active word on the focus line.
    static let wordsBesideFocus = 2
    /// Words per context line above/below the focus line.
    static let wordsPerContextLine = 6
    /// Context lines in each direction (3 rows total with the focus line).
    static let contextDepth = 1

    /// Empty space between the active word's measured bounds and either side
    /// lane. This belongs to the center lane, so side content cannot consume it.
    static let protectedGap: CGFloat = 28
    /// Keep a useful sliver of each side lane in narrow windows. The active
    /// token shrinks or truncates inside its own lane instead of moving them.
    static let minimumSideLaneWidth: CGFloat = 72

    /// Line-level opacity by distance from the focus row, playing → paused.
    /// Paused values are the "sharpen on pause" state: the haze thins so the
    /// neighborhood becomes re-readable without leaving the stream.
    static let lineOpacity: [Double] = [1, 0.14]
    static let pausedLineOpacity: [Double] = [1, 0.42]

    static func lineBlur(depth: Int, paused: Bool) -> CGFloat {
        guard depth > 0 else { return 0 }
        let blur = 0.55 + CGFloat(depth) * 0.9
        return paused ? blur * 0.2 : blur
    }

    /// Per-word softening on the focus line's own halves — nearer neighbors
    /// stay readable (they are the phrase in flight), outer ones dissolve.
    static func tokenOpacity(distance: Int, paused: Bool) -> Double {
        let playing = distance == 1 ? 0.56 : 0.28
        let resting = distance == 1 ? 0.86 : 0.62
        return paused ? resting : playing
    }

    static func tokenBlur(distance: Int, paused: Bool) -> CGFloat {
        guard !paused else { return 0 }
        return distance == 1 ? 0 : 0.35
    }

    /// Vertical distance between rows, bounded so small windows still fit
    /// the context lines above the bottom bar.
    static func lineStep(for height: CGFloat) -> CGFloat {
        min(66, height / 12.5)
    }

    /// The focal word's type size, from the reader's chosen size. Roughly the
    /// prototype's size band, with a calmer jump from the nearby context.
    static func focusSize(for fontSize: CGFloat) -> CGFloat {
        min(max(fontSize * 1.7, 32), 52)
    }

    /// Context type size, from the same setting.
    static func contextSize(for fontSize: CGFloat) -> CGFloat {
        max(14, fontSize * 0.84)
    }

    /// Width reserved for the active token and its protected space. The two
    /// side lanes divide everything left over evenly, keeping the focal point
    /// at the exact horizontal center.
    static func centerLaneWidth(for width: CGFloat, fontSize: CGFloat) -> CGFloat {
        let available = max(0, width - minimumSideLaneWidth * 2)
        let preferred = max(240, focusSize(for: fontSize) * 7.5)
        return min(preferred, available)
    }

    /// Only the active token fades. It always settles before the next plain
    /// WPM beat; slower structural beats simply leave it resting longer.
    static func transitionDuration(wpm: Double) -> Double {
        min(0.08, (60 / max(wpm, 40)) * 0.55)
    }
}

struct FocusStreamView: View {
    let layout: ChapterLayout
    let cursor: Int
    let isPlaying: Bool
    /// A HOLD boundary is engaged — the guide brightens to say "the stop is
    /// structural, nudge play to continue" (the page mode's held treatment).
    let held: Bool
    let fontSize: CGFloat
    let wordsPerMinute: Double
    let scheme: ColorScheme
    let reduceMotion: Bool
    let onTapWord: (Int) -> Void
    /// Ticket 48: the reader followed a link. Defaulted so the stream can be
    /// mounted by a preview or a test without one.
    var onActivateLink: (Int) -> Void = { _ in }

    /// Synthetic heading words carry no glyphs of their own on the page (the
    /// title block draws them) — here the title text stands in, in the brand
    /// amber, so a structural stop is visibly a title and not a blank beat.
    private var headingTitles: [Int: String] {
        var titles: [Int: String] = [:]
        for block in layout.blocks {
            guard let id = block.headingWordID else { continue }
            switch block.kind {
            case .chapterTitle(let title), .sectionTitle(let title):
                titles[id] = title
            case .kicker:
                break
            }
        }
        return titles
    }

    var body: some View {
        GeometryReader { geo in
            let focusY = geo.size.height * FocusStreamTunables.focusFraction
            let step = FocusStreamTunables.lineStep(for: geo.size.height)
            ZStack {
                if let row = layout.tableRow(containing: cursor) {
                    labeledTableRow(row)
                        .frame(width: min(geo.size.width * 0.78, 620))
                        .position(x: geo.size.width / 2, y: focusY)
                } else if let block = layout.fullBlock(containing: cursor) {
                    fullBlockCard(block, surface: geo.size)
                        .position(x: geo.size.width / 2, y: focusY)
                } else {
                    ForEach(1...FocusStreamTunables.contextDepth, id: \.self) { depth in
                        contextLine(depth: -depth)
                            .position(
                                x: geo.size.width / 2,
                                y: focusY - CGFloat(depth) * step
                            )
                        contextLine(depth: depth)
                            .position(
                                x: geo.size.width / 2,
                                y: focusY + CGFloat(depth) * step
                            )
                    }

                    focusLine(width: geo.size.width)
                        .position(x: geo.size.width / 2, y: focusY)
                }

                // The focal anchor — the one fixed mark the eye returns to.
                // Brighter while a HOLD owns the pause, so the structural stop
                // reads as intentional rather than as playback dying.
                Capsule()
                    .fill(ReadingPalette.brand(scheme).opacity(held ? 0.85 : 0.4))
                    .frame(width: 56, height: 2)
                    .position(
                        x: geo.size.width / 2,
                        y: focusY + FocusStreamTunables.focusSize(for: fontSize) * 0.72
                    )
            }
            // The context lines run wall-to-wall; a soft horizontal mask keeps
            // their cut edges from reading as hard clips.
            .mask(
                LinearGradient(
                    stops: [
                        .init(color: .clear, location: 0),
                        .init(color: .black, location: 0.06),
                        .init(color: .black, location: 0.94),
                        .init(color: .clear, location: 1),
                    ],
                    startPoint: .leading, endPoint: .trailing
                )
            )
        }
        .animation(reduceMotion ? nil : ReadingMotion.controls, value: isPlaying)
    }

    // MARK: Rows

    /// Focus Stream cannot preserve aligned columns without moving the focal
    /// word. Repeat the headers instead, so each row remains self-describing.
    private func labeledTableRow(_ row: LayoutTableRow) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            ForEach(Array(row.cells.enumerated()), id: \.offset) { index, value in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(row.headers.indices.contains(index) ? row.headers[index] : "Column \(index + 1)")
                        .font(.system(size: max(fontSize * 0.68, 12), weight: .semibold))
                        .foregroundStyle(ReadingPalette.brand(scheme))
                        .frame(width: 120, alignment: .trailing)
                    Text(value)
                        .font(.system(size: max(fontSize * 0.78, 14), design: .serif))
                        .foregroundStyle(ReadingPalette.ink(scheme))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(18)
        .background(ReadingPalette.boxFill(scheme), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(ReadingPalette.boxBorder(scheme), lineWidth: 1)
        )
    }

    /// The best of both worlds: prose streams, but a code listing or display
    /// formula is drawn WHOLE while the cursor is inside it — one line per
    /// beat loses a listing's shape, one symbol per beat loses an equation's
    /// meaning. Same swap-the-focal-point contract as `labeledTableRow`.
    @ViewBuilder
    private func fullBlockCard(_ block: LayoutFullBlock, surface: CGSize) -> some View {
        // Centered on the focal line, the card may grow toward the top edge;
        // this cap keeps it fully on screen with a small margin.
        let maxHeight = surface.height * FocusStreamTunables.focusFraction * 2 - 24
        switch block.kind {
        case .code:
            codeBlockCard(block.wordRange, maxHeight: maxHeight)
                .frame(width: min(surface.width * 0.82, 680))
        case .formula:
            formulaCard(block.wordRange)
                .frame(maxWidth: min(surface.width * 0.82, 680))
        }
    }

    /// The full listing in a mono panel — the page's code treatment, brought
    /// to the stream. Each drawn line is still a tappable scrub target.
    private func codeBlockCard(_ range: Range<Int>, maxHeight: CGFloat) -> some View {
        let lines = Array(layout.words[range.clamped(to: layout.words.indices)])
        let lineSize = max(fontSize * 0.72, 12)
        // Estimated rows that fit the cap; beyond it the panel scrolls.
        let fits = lines.count <= Int(maxHeight / (lineSize * 1.5 + 3))

        let column = VStack(alignment: .leading, spacing: 3) {
            ForEach(lines, id: \.id) { line in
                Text(line.plain.isEmpty ? " " : line.plain)
                    .font(.system(size: lineSize, design: .monospaced))
                    .foregroundStyle(ReadingPalette.ink(scheme))
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .contentShape(Rectangle())
                    .onTapGesture { onTapWord(line.id) }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)

        return Group {
            if fits {
                column
            } else {
                ScrollView(.vertical) { column }
                    .frame(height: maxHeight)
            }
        }
        .background(
            ReadingPalette.codePanel(scheme),
            in: RoundedRectangle(cornerRadius: 12)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(ReadingPalette.boxBorder(scheme), lineWidth: 1)
        )
    }

    /// A display equation as one centered expression.
    private func formulaCard(_ range: Range<Int>) -> some View {
        let expression = layout.words[range.clamped(to: layout.words.indices)]
            .map(\.plain).joined(separator: " ")
        return Text(expression)
            .font(.system(size: max(fontSize * 1.15, 18), design: .serif))
            .italic()
            .foregroundStyle(ReadingPalette.ink(scheme))
            .multilineTextAlignment(.center)
            .contentShape(Rectangle())
            .onTapGesture { onTapWord(range.lowerBound) }
            .padding(.horizontal, 28)
            .padding(.vertical, 20)
            .background(
                ReadingPalette.boxFill(scheme),
                in: RoundedRectangle(cornerRadius: 12)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .strokeBorder(ReadingPalette.boxBorder(scheme), lineWidth: 1)
            )
    }

    /// One context line: a run of `wordsPerContextLine` words at `depth` rows
    /// from the focus (negative = already read, positive = upcoming), faded
    /// and blurred by distance. Ranges clamp at the chapter's ends, so the
    /// outer lines simply thin out near a chapter's first and last words.
    private func contextLine(depth: Int) -> some View {
        let magnitude = abs(depth)
        let span = FocusStreamTunables.wordsPerContextLine
        let edge = FocusStreamTunables.wordsBesideFocus
        let range: Range<Int> = depth < 0
            ? (cursor - edge - magnitude * span) ..< (cursor - edge - (magnitude - 1) * span)
            : (cursor + edge + (magnitude - 1) * span + 1) ..< (cursor + edge + magnitude * span + 1)
        let opacity = (isPlaying
            ? FocusStreamTunables.lineOpacity
            : FocusStreamTunables.pausedLineOpacity)[magnitude]

        return HStack(spacing: contextGap) {
            ForEach(words(in: range), id: \.id) { word in
                token(for: word, size: FocusStreamTunables.contextSize(for: fontSize))
            }
        }
        .fixedSize()
        // Past lines sit a shade duller than future ones (the prototype's
        // brown-vs-cream split): what is coming should glow slightly more
        // than what is done.
        .opacity(opacity * (depth < 0 ? 0.85 : 1))
        .blur(radius: FocusStreamTunables.lineBlur(depth: magnitude, paused: !isPlaying))
        .shadow(
            color: .black.opacity(scheme == .dark ? 0.5 : 0.12),
            radius: 4 + CGFloat(magnitude) * 2,
            y: depth < 0 ? -4 : 4
        )
        // Cursor updates arrive inside ReadingView's page-cursor animation.
        // Context is intentionally an instant swap so its geometry never
        // chases playback.
        .transaction { $0.animation = nil }
    }

    /// Three independent lanes. The fixed-width center owns both the active
    /// word and its safety gap; the equal flexible sides can clip but can
    /// never remeasure or displace the focal token.
    private func focusLine(width: CGFloat) -> some View {
        let laneWidth = FocusStreamTunables.centerLaneWidth(
            for: width, fontSize: fontSize
        )
        return HStack(spacing: 0) {
            focusHalf(before: true)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .clipped()
                .transaction { $0.animation = nil }

            currentToken
                .frame(width: laneWidth)

            focusHalf(before: false)
                .frame(maxWidth: .infinity, alignment: .leading)
                .clipped()
                .transaction { $0.animation = nil }
        }
        .frame(width: width)
    }

    private func focusHalf(before: Bool) -> some View {
        let edge = FocusStreamTunables.wordsBesideFocus
        let range: Range<Int> = before
            ? (cursor - edge) ..< cursor
            : (cursor + 1) ..< (cursor + edge + 1)
        return HStack(spacing: contextGap) {
            ForEach(words(in: range), id: \.id) { word in
                token(
                    for: word,
                    size: FocusStreamTunables.contextSize(for: fontSize) * 1.15,
                    distance: abs(word.id - cursor)
                )
            }
        }
        .fixedSize()
    }

    private var currentToken: some View {
        let word = layout.words.indices.contains(cursor) ? layout.words[cursor] : nil
        let heading = word.flatMap { headingTitles[$0.id] }
        let duration = FocusStreamTunables.transitionDuration(wpm: wordsPerMinute)
        return ZStack {
            Text(heading ?? word?.plain ?? "")
                .font(.system(
                    size: FocusStreamTunables.focusSize(for: fontSize),
                    weight: .medium,
                    design: word?.role == .code || word?.role == .inlineCode
                        ? .monospaced : .serif
                ))
                // The focused word draws its own Text rather than reusing
                // `token(for:)`, so the link treatment has to be repeated here
                // — without it a link stops looking like one at the exact
                // moment the reader arrives on it and could follow it.
                .foregroundStyle(
                    heading != nil ? ReadingPalette.brand(scheme)
                        : word?.isLink == true ? ReadingPalette.linkInk(scheme)
                        : ReadingPalette.ink(scheme)
                )
                .underline(
                    heading == nil && word?.isLink == true,
                    color: ReadingPalette.linkRule(scheme)
                )
                .lineLimit(1)
                .minimumScaleFactor(0.25)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, FocusStreamTunables.protectedGap)
                .shadow(
                    color: ReadingPalette.brand(scheme)
                        .opacity(scheme == .dark ? 0.28 : 0.14),
                    radius: 18
                )
                .id(cursor)
                .transition(.opacity.combined(with: .scale(scale: 0.985)))
        }
        .animation(
            reduceMotion ? nil : .easeOut(duration: duration),
            value: cursor
        )
    }

    // MARK: Tokens

    private var contextGap: CGFloat {
        max(6, fontSize * 0.32)
    }

    /// One word of atmosphere. `distance` engages the focus line's per-word
    /// ramp; context lines fade as whole lines instead, so they pass nil.
    private func token(
        for word: LayoutWord, size: CGFloat, distance: Int? = nil
    ) -> some View {
        let heading = headingTitles[word.id]
        return Text(heading ?? word.plain)
            .font(.system(
                size: heading != nil ? size * 0.9 : size,
                weight: heading != nil ? .semibold : .regular,
                design: word.role == .code || word.role == .inlineCode
                    ? .monospaced : .serif
            ))
            .foregroundStyle(
                heading != nil ? ReadingPalette.brand(scheme)
                    : word.isLink ? ReadingPalette.linkInk(scheme)
                    : ReadingPalette.ink(scheme)
            )
            // A per-glyph underline is fine HERE: the stream draws a handful
            // of tokens, not a windowed column. The no-per-word-state rule is
            // a ColumnView rule, and it is about hundreds of positioned Texts.
            .underline(word.isLink && heading == nil, color: ReadingPalette.linkRule(scheme))
            .lineLimit(1)
            .opacity(distance.map {
                FocusStreamTunables.tokenOpacity(distance: $0, paused: !isPlaying)
            } ?? 1)
            .blur(radius: distance.map {
                FocusStreamTunables.tokenBlur(distance: $0, paused: !isPlaying)
            } ?? 0)
            .contentShape(Rectangle())
            // The page's click-to-scrub contract, kept: any visible word is a
            // legal place to send the cursor.
            .onTapGesture { onTapWord(word.id) }
            // Ticket 48: the same deliberate gesture the page uses, on the
            // only surface the stream has. There is no selection drag here to
            // collide with, so a plain long press is enough.
            .modifier(FocusStreamLinkActivation(
                enabled: word.isLink, activate: { onActivateLink(word.id) }
            ))
    }

    /// The words in `range` that have something to draw — clamped to the
    /// chapter, minus glyphless synthetic words with no title to stand in.
    private func words(in range: Range<Int>) -> [LayoutWord] {
        let clamped = range.clamped(to: layout.words.indices)
        return layout.words[clamped].filter {
            !$0.plain.isEmpty || headingTitles[$0.id] != nil
        }
    }
}

/// Attaches the link gesture only to link tokens (ticket 48).
///
/// A modifier rather than an inline `if`, because a conditional gesture would
/// change a token's view identity as the cursor moves past it and re-trigger
/// the stream's transitions. macOS follows on ⌘-click, matching the page;
/// elsewhere a long press does, since there is no modifier key to hold.
private struct FocusStreamLinkActivation: ViewModifier {
    let enabled: Bool
    let activate: () -> Void

    func body(content: Content) -> some View {
        #if os(macOS)
        content.onTapGesture {
            if enabled, NSEvent.modifierFlags.contains(.command) { activate() }
        }
        #else
        content.onLongPressGesture(minimumDuration: 0.4) {
            if enabled { activate() }
        }
        #endif
    }
}
