import SwiftUI

// Focus Stream (see PresentationMode.focusStream): the text moves, the eye
// does not. The active word sits pinned at one focal point — horizontally
// centered, 30% down the surface — and the chapter streams through it at the
// pacing loop's rhythm. Around it, seven fixed lines: three of what was just
// read above, the focus line, three of what is coming below, each one more
// blurred, dimmer and deeper in shadow than the last, so the past and future
// read as atmosphere rather than as competing text.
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
    static let wordsBesideFocus = 4
    /// Words per context line above/below the focus line.
    static let wordsPerContextLine = 8
    /// Context lines in each direction (7 rows total with the focus line).
    static let contextDepth = 3

    /// Line-level opacity by distance from the focus row, playing → paused.
    /// Paused values are the "sharpen on pause" state: the haze thins so the
    /// neighborhood becomes re-readable without leaving the stream.
    static let lineOpacity: [Double] = [1, 0.44, 0.18, 0.06]
    static let pausedLineOpacity: [Double] = [1, 0.66, 0.38, 0.16]

    static func lineBlur(depth: Int, paused: Bool) -> CGFloat {
        guard depth > 0 else { return 0 }
        let blur = 1.1 + CGFloat(depth) * 2.15
        return paused ? blur * 0.35 : blur
    }

    /// Per-word softening on the focus line's own halves — nearer neighbors
    /// stay readable (they are the phrase in flight), outer ones dissolve.
    static func tokenOpacity(distance: Int, paused: Bool) -> Double {
        let base = max(0.14, 0.76 - Double(distance) * 0.1)
        return paused ? min(1, base + 0.2) : base
    }

    static func tokenBlur(distance: Int, paused: Bool) -> CGFloat {
        let blur = min(4.8, 0.65 + CGFloat(distance) * 0.48)
        return paused ? blur * 0.35 : blur
    }

    /// Vertical distance between rows, bounded so small windows still fit
    /// seven lines above the bottom bar.
    static func lineStep(for height: CGFloat) -> CGFloat {
        min(66, height / 12.5)
    }

    /// The focal word's type size, from the reader's chosen size. Roughly the
    /// prototype's 42–66px band at the app's 15–27pt setting range.
    static func focusSize(for fontSize: CGFloat) -> CGFloat {
        min(max(fontSize * 2.1, 34), 60)
    }

    /// Context type size, from the same setting.
    static func contextSize(for fontSize: CGFloat) -> CGFloat {
        max(14, fontSize * 0.84)
    }

    /// Per-word stream motion. Deliberately quicker than the page cursor's
    /// 0.26s: at 475 WPM a word arrives every ~126ms, and a spring still
    /// settling when the next word lands reads as a continuous smear — the
    /// prototype's 220ms had the same problem at speed. This overrides the
    /// `withAnimation(ReadingMotion.cursor)` that `advance()` wraps cursor
    /// changes in (`.animation(_:value:)` wins inside its subtree).
    static let stream = Animation.smooth(duration: 0.14)
}

struct FocusStreamView: View {
    let layout: ChapterLayout
    let cursor: Int
    let isPlaying: Bool
    /// A HOLD boundary is engaged — the guide brightens to say "the stop is
    /// structural, nudge play to continue" (the page mode's held treatment).
    let held: Bool
    let fontSize: CGFloat
    let scheme: ColorScheme
    let reduceMotion: Bool
    let onTapWord: (Int) -> Void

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
        // Every cursor change animates with the stream's own (quicker)
        // motion — including taps/landings that arrive unanimated. Reduce
        // Motion swaps instantly; the whole mode is motion, and the ramps
        // alone still carry the depth.
        .animation(reduceMotion ? nil : FocusStreamTunables.stream, value: cursor)
        .animation(reduceMotion ? nil : ReadingMotion.controls, value: isPlaying)
    }

    // MARK: Rows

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
    }

    /// The focus line: two flexible halves flanking the pinned word — the
    /// prototype's `1fr auto 1fr` grid, which is what keeps the active word
    /// at the same horizontal position no matter how long its neighbors run.
    private func focusLine(width: CGFloat) -> some View {
        HStack(spacing: 16) {
            focusHalf(before: true)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .clipped()

            currentToken

            focusHalf(before: false)
                .frame(maxWidth: .infinity, alignment: .leading)
                .clipped()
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
        return Text(heading ?? word?.plain ?? "")
            .font(.system(
                size: FocusStreamTunables.focusSize(for: fontSize),
                weight: .medium,
                design: word?.role == .code ? .monospaced : .serif
            ))
            .foregroundStyle(
                heading != nil ? ReadingPalette.brand(scheme) : ReadingPalette.ink(scheme)
            )
            .lineLimit(1)
            .fixedSize()
            .shadow(
                color: ReadingPalette.brand(scheme).opacity(scheme == .dark ? 0.28 : 0.14),
                radius: 18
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
                design: word.role == .code ? .monospaced : .serif
            ))
            .foregroundStyle(
                heading != nil
                    ? ReadingPalette.brand(scheme) : ReadingPalette.ink(scheme)
            )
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
