import SwiftUI
import CoreText

#if os(macOS)
import AppKit
#else
import UIKit
#endif

// Continuous column layout engine (ticket 13, replacing ticket 05's Paginator).
//
// A BuiltChapter (ticket 12's cached bionic paragraphs) is laid out ONCE as a
// single tall column: every word gets an absolute frame in chapter-column
// coordinates and a global line index. The reading view scrolls a viewport
// over this column and renders only the words near it (see ColumnView), so
// chapters of hundreds of thousands of words stay cheap — layout is O(words)
// off-main with memoized word widths, rendering is O(visible words).
//
// Word frames remain the load-bearing geometry: the amber pacing cursor,
// Dock-style magnification, click-to-scrub, drag selection and note
// underlines all read `LayoutWord.frame` exactly as they read per-page frames
// before — only the coordinate space changed (one chapter column instead of a
// page). `lines` is the windowing index: binary-searchable by y, it maps a
// vertical band to the word range that intersects it, and a y offset to the
// nearest word (the primitive tickets 14/16/19 build on).
//
//   BuiltChapter ──(ChapterLayoutEngine actor, off-main, LRU)──▶ ChapterLayout
//     words: [LayoutWord] · lines: [LayoutLine] · blocks (headers) · totalHeight

// MARK: - Tunables

/// Dock-style magnification. The current word scales to `maxScale`; same-line
/// neighbors swell with a raised-cosine falloff over `radius` words.
enum MagnifierTunables {
    /// Scale of the word under the cursor. 1.0 disables magnification.
    static let maxScale: CGFloat = 1.24
    /// Falloff radius in words (neighbors within this distance swell).
    static let radius: Double = 2.6
    /// Scale anchor: x centered, y near the baseline so words grow upward
    /// out of the line, like Dock icons growing off the shelf.
    static let anchor = UnitPoint(x: 0.5, y: 0.82)
    /// Extra ink opacity boost for the magnified word (0 = none).
    static let highlightPadding = CGSize(width: 10, height: 4)
    /// Fraction of the swollen words' extra width that same-line neighbors
    /// are pushed outward by (Dock push-apart). 1 = exact no-overlap
    /// compensation, 0 = words bleed into each other when magnified.
    static let pushApart: CGFloat = 1.0

    /// Raised-cosine falloff: 1 at distance 0 → 0 at `radius`.
    static func scale(distance: Double) -> CGFloat {
        guard distance < radius else { return 1 }
        let t = cos((distance / radius) * .pi / 2)
        return 1 + (maxScale - 1) * CGFloat(t * t)
    }
}

/// Tunables for the composable pacing engine (ticket 18; see PacingEngine).
/// The interval for a word is (60 / WPM) × weight; the engine folds the weight
/// from a pipeline of scorers over precomputed features. Every scorer's
/// contribution is a knob here so the user can dial strategies up/down and
/// taste-test. The DEFAULTS reproduce ticket 05's original weighted-WPM curve
/// exactly (length + punctuation + paragraph joints; difficulty off, grouping
/// off, boundary holds off) — the existing feel is the default profile.
/// Guides, never forces: the reader can pause, scrub, or click any word.
enum PacingTunables {
    static let range: ClosedRange<Double> = 100...600

    // --- Base curve (ticket 05; reproduced by Length/Punctuation/Paragraph scorers) ---
    /// Flat share of the interval every word gets regardless of length.
    static let baseShare = 0.55
    /// Additional weight per significant letter (5-letter word ≈ 1.0 total).
    static let perLetter = 0.09
    /// Extra beats after clause punctuation (, ; : — parentheses).
    static let clauseBonus = 0.45
    /// Extra beats after sentence punctuation (. ! ? …).
    static let sentenceBonus = 1.1
    /// Extra beat at a paragraph's last word — "patient at the joints".
    static let paragraphBonus = 0.7
    static let minWeight = 0.6
    static let maxWeight = 3.6

    // --- Difficulty scorer (ticket 15's shared signal; OFF by default) ---
    /// Beats added to the rarest word; 0 keeps today's feel. The primary
    /// taste-pass knob: raise to make rare/hard words dwell longer.
    static let difficultyStrength = 0.0
    /// Floor importance for function words / the least-costly words (mirrors
    /// ticket 15's never-fully-zero emphasis floor).
    static let functionWordFloor = 0.15

    // --- Grouping (easy adjacent runs → quick sweep; OFF by default) ---
    static let groupingEnabled = false
    /// Zipf at/above which a non-function word counts as "easy" for grouping.
    static let groupEasyZipf: Float = 5.0
    /// Minimum run length of easy words before a run is swept as a group.
    static let groupMinRun = 2
    /// Dwell multiplier applied to each word in a grouped run.
    static let groupSweep = 0.6

    // --- Structural holds / dwells (ticket 17 owns these defaults) ---
    // A HOLD pauses playback ON the boundary word until the reader nudges play,
    // which then resumes PAST the boundary — the digestion stop the user asked
    // for (600 WPM blew through section/chapter ends). Section & chapter ends
    // HOLD by default; headings do NOT hold (mid-flow sub-headings get a short
    // wall-clock dwell and auto-resume).
    static let holdAtSectionEnd = true
    static let holdAtChapterEnd = true
    static let holdAtHeading = false
    /// WALL-CLOCK seconds to wait at a section/chapter end when its HOLD is
    /// turned OFF — the ticket's "long wait" alternative to a hard stop. 0 by
    /// default because the hold does the digesting; set these (and clear the
    /// hold) for an auto-resuming long pause instead.
    static let sectionEndDwell = 0.0
    static let chapterEndDwell = 0.0
    /// Base WALL-CLOCK seconds the cursor rests ON a heading before flowing
    /// into the body — a "here's a new section" breath, scaled by heading level
    /// (see `headingLevelMultiplier`). Seconds, not weight, so the breath holds
    /// its length at 600 WPM instead of vanishing under the weight clamp.
    static let headingDwell = 1.1

    /// Heading dwell scales with depth: a chapter title (level 0) lingers
    /// longer than a section sub-heading (level 1). Fixed for unknown levels.
    static func headingLevelMultiplier(_ level: Int?) -> Double {
        switch level {
        case 0:  1.7   // chapter title — the fullest opening breath
        case 1:  1.0   // section sub-heading — a shorter beat
        default: 0.85  // deeper / unknown headings — briefer still
        }
    }

    static func interval(weight: Double, wpm: Double) -> Double {
        (60.0 / max(wpm, 40)) * weight
    }
}

/// Motion tokens for the reading experience (see /ios-animations).
enum ReadingMotion {
    /// Cursor hop + magnification swell: one spring covers both.
    static let cursor = Animation.smooth(duration: 0.26)
    /// Programmatic scroll rides (jump-back, restores, chevron paging).
    static let autoScroll = Animation.smooth(duration: 0.5)
    /// Chrome show/hide.
    static let controls = Animation.snappy(duration: 0.2)
}

/// Teleprompter auto-scroll while pacing plays (ticket 14). The viewport rides
/// so the amber cursor stays at a fixed vertical reading focus — the text
/// drifts past it. Two natural exceptions fall out of clamping the target to
/// the column's scroll range: at the chapter TOP the target pins to 0 (text
/// sits at its natural top, the cursor walks *down* to the focus before any
/// scrolling begins), and at the chapter END the target pins to the last
/// scrollable offset (the view rests at the natural bottom, the cursor walks
/// down the remaining lines to the last word).
///
/// Motion model: continuous per-*line* glide, not per-word. The target only
/// changes when the cursor crosses to a new line (words on one line share a
/// midY), so we re-issue a scroll once per line — every ~40pt. Each step is a
/// `.smooth` spring; because a spring preserves velocity when it's retargeted
/// before settling (ios-animations `spring-velocity-preservation`), the
/// rapid-fire line steps at high WPM blend into one continuous drift rather
/// than a stop-start pulse. At low WPM the steps are far apart and read as
/// calm, discrete settles. Reduce Motion drops the spring for instant per-line
/// jumps (each is only one line tall, and the cursor stays at the focus, so
/// there is no large disorienting travel).
enum AutoScrollTunables {
    /// Vertical reading focus as a fraction of viewport height. 0.5 = true
    /// center (teleprompter). Nudge upward (smaller) to keep more unread text
    /// visible below the focus.
    static let focus: CGFloat = 0.5
    /// Per-line glide. A `.smooth` spring so consecutive retargets preserve
    /// velocity and read as continuous motion at speed.
    static let glide = Animation.smooth(duration: 0.5)
    /// Minimum change in target offset (points) that re-issues a glide. Words
    /// on the same line produce an identical target, so this collapses the
    /// per-word ticks into one scroll per line.
    static let minStep: CGFloat = 1.0
}

// MARK: - Column models (Sendable snapshots)

struct LayoutWord: Sendable, Identifiable {
    /// Global word index within the chapter (== index in `ChapterLayout.words`).
    let id: Int
    let text: AttributedString
    let plain: String
    /// Frame in chapter-column coordinates (origin at the column's top-leading
    /// corner; y grows through the whole chapter).
    let frame: CGRect
    /// Global line index within the chapter — magnification falloff stays on
    /// one line, and lines are the windowing/scroll-mapping unit.
    let line: Int
    let sectionIndex: Int
    /// Precomputed pacing resolved off-main by PacingEngine: dwell weight,
    /// structural boundary class, HOLD flag, and grouping. The playback timer
    /// reads this directly — no engine work on the reading path. `var` only so
    /// the build pass can back-fill it after the chapter-level grouping pass.
    var pacing: WordPacing

    /// A synthetic word standing in for a heading title (ticket 17): the cursor
    /// stops on it and its title block "ignites", but it is NOT rendered as a
    /// glyph (the title block draws the text) and is excluded from selection,
    /// magnification and note anchoring. Its `frame` is the title block's frame.
    var isHeading: Bool { pacing.boundary == .heading }
}

/// The pacing engine's resolved per-word output (ticket 18). Stored on every
/// LayoutWord; read by the playback loop (`weight`, `holds`) and by ticket 17
/// (`boundary`) to render heading/boundary treatments.
struct WordPacing: Sendable, Equatable {
    /// Dwell weight; interval = (60/WPM) × weight.
    var weight: Double
    /// Structural role of this word's position (see PacingBoundary).
    var boundary: PacingBoundary
    /// If true, playback HOLDS on this word (pauses until the reader nudges
    /// play, which resumes past it). Ticket 17's section/chapter auto-stop.
    var holds: Bool
    /// WALL-CLOCK pause (seconds) added on top of the word's interval — a
    /// structural breath that must NOT shrink with WPM (ticket 17's heading
    /// dwell). 0 for ordinary words. Applied by the playback loop after the
    /// interval; independent of the WPM-scaled `weight`.
    var dwellSeconds: Double
    /// True when this word is swept together with the next as one group
    /// (grouping is off by default; frames are never merged).
    var groupsWithNext: Bool

    static let neutral = WordPacing(
        weight: 1, boundary: .none, holds: false, dwellSeconds: 0,
        groupsWithNext: false
    )
}

struct LayoutBlock: Sendable, Identifiable {
    enum Kind: Sendable {
        case kicker(String)
        case chapterTitle(String)
        case sectionTitle(String)
    }
    let id: Int
    let kind: Kind
    let frame: CGRect
    /// Index (in `ChapterLayout.words`) of the synthetic heading word the
    /// cursor stops on for this title, or nil for the kicker. When the cursor
    /// equals this, ticket 17 "ignites" the title (amber) instead of drawing
    /// the word capsule — the heading reads as a structural stop, not a sweep.
    var headingWordID: Int? = nil
}

/// One rendered line of words: the binary-searchable windowing index.
struct LayoutLine: Sendable {
    let minY: CGFloat
    let maxY: CGFloat
    /// Into `ChapterLayout.words` (global word indices; contiguous per line).
    let wordRange: Range<Int>
}

struct ChapterLayout: Sendable {
    let chapterID: String
    /// The layout spec these frames were built for — the view must render
    /// with this (not the current spec) so frames always match.
    let spec: ColumnLayoutSpec
    let words: [LayoutWord]
    let blocks: [LayoutBlock]
    let lines: [LayoutLine]
    /// Full column height (includes top/bottom insets).
    let totalHeight: CGFloat

    var wordCount: Int { words.count }

    func frame(ofWord index: Int) -> CGRect? {
        guard words.indices.contains(index) else { return nil }
        return words[index].frame
    }

    /// Words whose lines intersect the vertical band — the render window.
    /// O(log lines).
    func wordRange(intersecting band: ClosedRange<CGFloat>) -> Range<Int> {
        guard !lines.isEmpty else { return 0..<0 }
        // First line whose bottom reaches the band.
        var lo = 0, hi = lines.count
        while lo < hi {
            let mid = (lo + hi) / 2
            if lines[mid].maxY < band.lowerBound { lo = mid + 1 } else { hi = mid }
        }
        let first = lo
        // One past the last line whose top is inside the band.
        lo = first
        hi = lines.count
        while lo < hi {
            let mid = (lo + hi) / 2
            if lines[mid].minY <= band.upperBound { lo = mid + 1 } else { hi = mid }
        }
        guard first < lo else { return 0..<0 }
        return lines[first].wordRange.lowerBound..<lines[lo - 1].wordRange.upperBound
    }

    /// First word of the line at (or nearest below) a y offset — maps a
    /// scroll position back to a layout-independent word index. This is the
    /// primitive auto-scroll (14), resume (16) and checkpoints (19) build on.
    func wordIndex(nearestToY y: CGFloat) -> Int {
        guard !lines.isEmpty else { return 0 }
        var lo = 0, hi = lines.count
        while lo < hi {
            let mid = (lo + hi) / 2
            if lines[mid].maxY < y { lo = mid + 1 } else { hi = mid }
        }
        let line = lines[min(lo, lines.count - 1)]
        return line.wordRange.lowerBound
    }
}

// MARK: - Layout spec

struct ColumnLayoutSpec: Hashable, Sendable {
    var fontSize: CGFloat
    var columnWidth: CGFloat
    var dark: Bool

    var lineSpacing: CGFloat { fontSize * 0.58 }
    var paragraphSpacing: CGFloat { lineSpacing * 1.6 }
    /// Word gap: matches the reading view's wide-gap language
    /// (space width is measured; kern 0.28×size added on top).
    var extraKern: CGFloat { fontSize * 0.28 }
    /// Breathing room baked into the column coordinates.
    var topInset: CGFloat { 8 }
    var bottomInset: CGFloat { fontSize * 3 }
}

// MARK: - Layout engine actor

actor ChapterLayoutEngine {
    static let shared = ChapterLayoutEngine()

    private struct Key: Hashable {
        let chapterID: String
        let spec: ColumnLayoutSpec
    }

    private var cache: [Key: ChapterLayout] = [:]
    private var lru: [Key] = []
    private let capacity = 6

    func layout(_ chapter: BuiltChapter, spec: ColumnLayoutSpec) async -> ChapterLayout {
        let key = Key(chapterID: chapter.sourceID, spec: spec)
        if let hit = cache[key] {
            touch(key)
            return hit
        }
        let result = await Task.detached(priority: .userInitiated) {
            Self.build(chapter, spec: spec)
        }.value
        cache[key] = result
        touch(key)
        while lru.count > capacity, let oldest = lru.first {
            lru.removeFirst()
            cache[oldest] = nil
        }
        return result
    }

    private func touch(_ key: Key) {
        if let i = lru.firstIndex(of: key) { lru.remove(at: i) }
        lru.append(key)
    }

    // MARK: Font helpers (CoreText; same New York serif SwiftUI draws)

    #if os(macOS)
    private static func serifFont(size: CGFloat, weight: NSFont.Weight) -> NSFont {
        let sys = NSFont.systemFont(ofSize: size, weight: weight)
        guard let desc = sys.fontDescriptor.withDesign(.serif),
              let serif = NSFont(descriptor: desc, size: size) else { return sys }
        return serif
    }
    #else
    private static func serifFont(size: CGFloat, weight: UIFont.Weight) -> UIFont {
        let sys = UIFont.systemFont(ofSize: size, weight: weight)
        guard let desc = sys.fontDescriptor.withDesign(.serif) else { return sys }
        return UIFont(descriptor: desc, size: size)
    }
    #endif

    private static func lineWidth(_ attr: NSAttributedString) -> CGFloat {
        let line = CTLineCreateWithAttributedString(attr)
        return CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
    }

    private static func wrappedHeight(_ attr: NSAttributedString, width: CGFloat) -> CGFloat {
        let setter = CTFramesetterCreateWithAttributedString(attr)
        let size = CTFramesetterSuggestFrameSizeWithConstraints(
            setter, CFRange(location: 0, length: 0), nil,
            CGSize(width: width, height: .greatestFiniteMagnitude), nil
        )
        return ceil(size.height)
    }

    // MARK: The layout pass (pure; runs detached off-main)

    private static func build(_ chapter: BuiltChapter, spec: ColumnLayoutSpec) -> ChapterLayout {
        let bold = serifFont(size: spec.fontSize, weight: .bold)
        let regular = serifFont(size: spec.fontSize, weight: .regular)

        // ascender is positive, descender negative on both platforms.
        let lineHeight = ceil(regular.ascender - regular.descender)
        let lineAdvance = lineHeight + spec.lineSpacing

        // NSAttributedString.Key.font ("NSFont") is what CoreText reads too.
        let spaceWidth = lineWidth(NSAttributedString(
            string: " ", attributes: [.font: regular]
        ))
        let gap = spaceWidth + spec.extraKern

        var widthCache: [String: CGFloat] = [:]
        func measure(_ word: String) -> CGFloat {
            if let w = widthCache[word] { return w }
            let attr = NSMutableAttributedString(
                string: word,
                attributes: [.font: regular]
            )
            let boldEnd = Bionic.boldPrefixEnd(of: word)
            let boldRange = NSRange(word.startIndex..<boldEnd, in: word)
            if boldRange.length > 0 {
                attr.addAttribute(.font, value: bold, range: boldRange)
            }
            let w = lineWidth(attr)
            widthCache[word] = w
            return w
        }

        // Header / title metrics (measured with the fonts the view uses).
        let titleFont = serifFont(size: spec.fontSize * 1.9, weight: .bold)
        let sectionFont = serifFont(size: spec.fontSize * 1.25, weight: .semibold)
        let kickerHeight: CGFloat = 16

        var words: [LayoutWord] = []
        // Per-word pacing inputs gathered during layout; resolved into
        // `WordPacing` in one off-main pass after the whole chapter is laid out
        // (grouping needs neighbor context, boundaries need lookahead).
        // `headingLevel` is non-nil for the synthetic heading words (ticket 17).
        var pacingInputs: [(
            features: WordFeatures, punct: PunctuationClass,
            paraEnd: Bool, headingLevel: Int?
        )] = []
        var blocks: [LayoutBlock] = []
        var lines: [LayoutLine] = []
        var blockID = 0
        var lineIndex = 0
        var y = spec.topInset

        // Insert a synthetic heading word (ticket 17) the cursor can stop on:
        // it occupies the title block's frame and its own line (so it windows
        // and centers), but renders no glyph — the title block draws the text.
        // Its `.heading` boundary drives the wall-clock dwell + ignite treatment.
        func appendHeadingWord(level: Int, sectionIndex: Int, frame: CGRect) -> Int {
            let idx = words.count
            words.append(LayoutWord(
                id: idx,
                text: AttributedString(),
                plain: "",
                frame: frame,
                line: lineIndex,
                sectionIndex: sectionIndex,
                pacing: .neutral
            ))
            pacingInputs.append((
                features: .neutral, punct: .none, paraEnd: false, headingLevel: level
            ))
            lines.append(LayoutLine(
                minY: frame.minY, maxY: frame.maxY, wordRange: idx..<(idx + 1)
            ))
            lineIndex += 1
            return idx
        }

        // Chapter header at the top of the column.
        blocks.append(LayoutBlock(
            id: blockID, kind: .kicker(chapter.kicker),
            frame: CGRect(x: 0, y: y, width: spec.columnWidth, height: kickerHeight)
        ))
        blockID += 1
        y += kickerHeight + 14
        let titleHeight = wrappedHeight(
            NSAttributedString(string: chapter.title, attributes: [.font: titleFont]),
            width: spec.columnWidth
        ) + 6
        let chapterTitleFrame = CGRect(
            x: 0, y: y, width: spec.columnWidth, height: titleHeight
        )
        blocks.append(LayoutBlock(
            id: blockID, kind: .chapterTitle(chapter.title), frame: chapterTitleFrame
        ))
        blockID += 1
        // The chapter title is a level-0 heading stop (the fullest opening beat).
        let chapterHeadingIdx = appendHeadingWord(
            level: 0, sectionIndex: 0, frame: chapterTitleFrame
        )
        blocks[blocks.count - 1].headingWordID = chapterHeadingIdx
        y += titleHeight + spec.lineSpacing * 2

        for (sectionIndex, section) in chapter.sections.enumerated() {
            if let title = section.title {
                let h = wrappedHeight(
                    NSAttributedString(string: title, attributes: [.font: sectionFont]),
                    width: spec.columnWidth
                ) + 4
                y += spec.lineSpacing
                let sectionTitleFrame = CGRect(
                    x: 0, y: y, width: spec.columnWidth, height: h
                )
                blocks.append(LayoutBlock(
                    id: blockID, kind: .sectionTitle(title), frame: sectionTitleFrame
                ))
                blockID += 1
                // A level-1 heading stop for the sub-section.
                let headingIdx = appendHeadingWord(
                    level: 1, sectionIndex: sectionIndex, frame: sectionTitleFrame
                )
                blocks[blocks.count - 1].headingWordID = headingIdx
                y += h + spec.lineSpacing * 0.8
            }

            for paragraph in section.paragraphs {
                // Slice the built paragraph into per-word attributed runs.
                let slices = wordSlices(of: paragraph)
                guard !slices.isEmpty else { continue }

                var x: CGFloat = 0
                var lineStartWord = words.count

                for (i, slice) in slices.enumerated() {
                    let width = measure(slice.plain)
                    if x > 0, x + width > spec.columnWidth {
                        // Wrap: close the line record, move down.
                        lines.append(LayoutLine(
                            minY: y, maxY: y + lineHeight,
                            wordRange: lineStartWord..<words.count
                        ))
                        lineIndex += 1
                        lineStartWord = words.count
                        x = 0
                        y += lineAdvance
                    }
                    let isParagraphEnd = i == slices.count - 1
                    words.append(LayoutWord(
                        id: words.count,
                        text: slice.text,
                        plain: slice.plain,
                        frame: CGRect(x: x, y: y, width: width, height: lineHeight),
                        line: lineIndex,
                        sectionIndex: sectionIndex,
                        pacing: .neutral
                    ))
                    pacingInputs.append((
                        features: WordFeatureStore.shared.features(for: slice.plain),
                        punct: PacingClassifier.punctuation(of: slice.plain),
                        paraEnd: isParagraphEnd,
                        headingLevel: nil
                    ))
                    x += width + gap
                }
                // Close the paragraph's last line.
                lines.append(LayoutLine(
                    minY: y, maxY: y + lineHeight,
                    wordRange: lineStartWord..<words.count
                ))
                lineIndex += 1
                y += lineHeight + spec.paragraphSpacing
            }
        }

        // Resolve pacing once for the whole chapter (off-main). Structural
        // boundaries are derived here with lookahead: the last word overall is
        // the chapter end; a word whose successor changes section is a section
        // end. The playback timer later only reads each word's resolved WordPacing.
        if !words.isEmpty {
            let contexts: [WordPacingContext] = words.indices.map { idx in
                let input = pacingInputs[idx]
                // Synthetic heading words are forced to `.heading` (they carry
                // the level that scales the dwell) — never a body boundary.
                if let level = input.headingLevel {
                    return WordPacingContext(
                        features: input.features,
                        boundary: .heading,
                        punctuation: .none,
                        isParagraphEnd: false,
                        headingLevel: level
                    )
                }
                let isChapterEnd = idx == words.count - 1
                // A word ends its section when the NEXT word (the next section's
                // heading, or its first body word) belongs to another section.
                let isSectionEnd = !isChapterEnd
                    && words[idx + 1].sectionIndex != words[idx].sectionIndex
                let boundary = PacingClassifier.boundary(
                    isChapterEnd: isChapterEnd,
                    isSectionEnd: isSectionEnd,
                    isParagraphEnd: input.paraEnd,
                    punctuation: input.punct
                )
                return WordPacingContext(
                    features: input.features,
                    boundary: boundary,
                    punctuation: input.punct,
                    isParagraphEnd: input.paraEnd
                )
            }
            let pacings = PacingEngine.standard.resolveChapter(contexts)
            for idx in words.indices { words[idx].pacing = pacings[idx] }
        }

        return ChapterLayout(
            chapterID: chapter.sourceID,
            spec: spec,
            words: words,
            blocks: blocks,
            lines: lines,
            totalHeight: y + spec.bottomInset
        )
    }

    /// Splits a built paragraph into (attributed, plain) word pairs using the
    /// word ranges ticket 12 recorded — no re-attribution, just slicing.
    private static func wordSlices(
        of paragraph: BuiltParagraph
    ) -> [(text: AttributedString, plain: String)] {
        var result: [(AttributedString, String)] = []
        result.reserveCapacity(paragraph.wordRanges.count)
        let chars = paragraph.text.characters
        var cursor = chars.startIndex
        var cursorOffset = 0
        for range in paragraph.wordRanges {
            guard range.count > 0 else { continue }
            guard let start = chars.index(
                cursor, offsetBy: range.lowerBound - cursorOffset, limitedBy: chars.endIndex
            ), let end = chars.index(
                start, offsetBy: range.count, limitedBy: chars.endIndex
            ) else { break }
            cursor = start
            cursorOffset = range.lowerBound
            let sub = AttributedString(paragraph.text[start..<end])
            result.append((sub, String(chars[start..<end])))
        }
        return result
    }
}
