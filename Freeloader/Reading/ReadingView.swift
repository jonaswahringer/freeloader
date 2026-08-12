import SwiftUI
import SwiftData

// 0.5s: a warm paper page — one serene serif column with rhythmic bold
// word-starts, floating on parchment; a single amber word marks the reader.
// User: an easily-pulled-away reader settling in for a focused session.
// Emotional intent: CALM / FOCUSED — zero chrome, the screen IS the page.
//
// Ticket 13: the chapter flows as ONE continuous scrollable column — no page
// boundaries, no page turns. An amber cursor sweeps word-by-word at the
// reader's WPM (length- and punctuation-weighted), magnifying the current
// word Dock-style.
//
// Ticket 14: while pacing plays the view rides the scroll teleprompter-style
// so the cursor stays at a fixed vertical reading focus — the text drifts up
// past it (see AutoScrollTunables). At the chapter top the text sits at its
// natural top and the cursor walks down to the focus before scrolling begins;
// at the chapter end the view rests at its natural bottom and the cursor walks
// the last lines to the final word. The reader can pause, click any word to
// scrub (centering re-locks on the new word), or grab the scroll — which
// releases centering and pauses so we never fight their hand; play re-captures.
// Pacing guides, never forces.
//
// Performance model (tickets 12 + 13 + 21): bionic AttributedStrings are
// built off-main by ChapterBuilder (LRU cache + neighbor prefetch);
// ChapterLayoutEngine (also an actor, off-main, CoreText measurement) turns a
// BuiltChapter into one tall column of absolutely-positioned word frames.
// Only the words near the viewport are rendered (ColumnView windowing), the
// quantized scroll band lives in an @Observable ScrollWindowModel read only
// by ColumnView (so manual scrolling never re-evaluates this body), and the
// column diffs per layout LINE (Equatable ColumnLineViews), so 200K-word
// chapters scroll natively. The playback loop is a single async task
// sleeping per-word intervals — one small withAnimation per tick, and the
// line/glyph Equatable barriers mean only the one or two lines the cursor
// touched re-render.
//
// Position model (consumed by tickets 14/16/19): the persisted unit is the
// WORD INDEX within the chapter (ReadingPosition.chapterIndex + .wordIndex) —
// layout-independent, so it survives resizes and font changes. The scroll
// side is derived geometry: ChapterLayout.frame(ofWord:) maps a word to its
// column rect, ChapterLayout.wordIndex(nearestToY:) maps a scroll offset
// back to a word, and scrollToCursor(_:animated:) rides the viewport to the
// cursor.

// MARK: - Palette (seed 38°, analogous, WCAG-validated)

enum ReadingPalette {
    static func paper(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.05, brightness: 0.09)
            : Color(hue: 0.1056, saturation: 0.03, brightness: 0.985)
    }

    static func paperGlow(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.12, brightness: 0.13)
            : Color(hue: 0.1056, saturation: 0.06, brightness: 0.96)
    }

    static func ink(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.04, brightness: 0.88)
            : Color(hue: 0.1056, saturation: 0.30, brightness: 0.16)
    }

    static func inkFaded(_ scheme: ColorScheme) -> Color {
        ink(scheme).opacity(scheme == .dark ? 0.62 : 0.72)
    }

    static func brand(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.70, brightness: 0.59)
            : Color(hue: 0.1056, saturation: 0.65, brightness: 0.55)
    }

    static func cursorHighlight(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.75, brightness: 0.45).opacity(0.55)
            : Color(hue: 0.1056, saturation: 0.55, brightness: 0.92).opacity(0.9)
    }

    /// Selection wash (ticket 08) — quieter than the cursor so the two read
    /// as different intentions in the same amber language.
    static func selectionHighlight(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.6, brightness: 0.55).opacity(0.3)
            : Color(hue: 0.1056, saturation: 0.5, brightness: 0.88).opacity(0.6)
    }

    /// Paused-sentence wash (ticket 42) — the sentence the stopped cursor sits
    /// in. Deliberately the FAINTEST amber fill on the page: it marks a unit
    /// the reader is already looking at, so it only has to make the boundaries
    /// findable, and it must not read as a selection (which it sits one shade
    /// under) or compete with the cursor capsule drawn on top of it. It is the
    /// fifth amber layer, and the only reason a fifth is affordable is that it
    /// never co-exists with the selection wash — see `pausedSentence`.
    static func pausedSentenceWash(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.55, brightness: 0.52).opacity(0.14)
            : Color(hue: 0.1056, saturation: 0.45, brightness: 0.86).opacity(0.32)
    }

    /// Note underline (ticket 10) — the quietest amber on the page: a
    /// persistent pencil line that must never fight the pacing cursor.
    static func noteUnderline(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.65, brightness: 0.58).opacity(0.42)
            : Color(hue: 0.1056, saturation: 0.6, brightness: 0.6).opacity(0.5)
    }

    /// Box/callout card (ticket 20) — a faint amber-tinted parchment inset that
    /// sits quietly in the page, never a loud admonition banner.
    static func boxFill(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.32, brightness: 0.17).opacity(0.55)
            : Color(hue: 0.1056, saturation: 0.16, brightness: 0.95).opacity(0.85)
    }

    /// Box card border — the amber language at a whisper.
    static func boxBorder(_ scheme: ColorScheme) -> Color {
        brand(scheme).opacity(scheme == .dark ? 0.26 : 0.30)
    }

    /// Code panel (ticket 20) — a subtly darker/lighter inset behind verbatim
    /// monospace listings, quieter than a box card.
    static func codePanel(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.10, brightness: 0.05).opacity(0.75)
            : Color(hue: 0.1056, saturation: 0.05, brightness: 0.93).opacity(0.9)
    }

    /// A quiet inline-code chip. It must separate a command from prose while
    /// staying well below the amber cursor and selection washes.
    static func inlineCodeFill(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color.white.opacity(0.075)
            : Color.black.opacity(0.055)
    }

    static func inlineCodeInk(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.10, saturation: 0.12, brightness: 0.92)
            : Color(hue: 0.10, saturation: 0.28, brightness: 0.22)
    }

    /// Link ink (ticket 48). Deliberately a cool hue rather than a sixth amber:
    /// the page already spends amber on the cursor, the selection, note
    /// underlines, box cards and the paused sentence. A link says what search
    /// says — "the app can take you somewhere" — not what the book's own ink
    /// says, and the two languages should stay apart.
    static func linkInk(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.57, saturation: 0.34, brightness: 0.86)
            : Color(hue: 0.58, saturation: 0.72, brightness: 0.46)
    }

    /// The tail of a bionic link word — the same relationship `inkFaded` has
    /// to `ink`, so a link is anchored exactly like the prose around it.
    static func linkInkFaded(_ scheme: ColorScheme) -> Color {
        linkInk(scheme).opacity(scheme == .dark ? 0.66 : 0.76)
    }

    /// The rule under a link, at the weight of a note underline so the two
    /// persistent marks on the page read as one language.
    static func linkRule(_ scheme: ColorScheme) -> Color {
        linkInk(scheme).opacity(scheme == .dark ? 0.45 : 0.40)
    }

    /// Dim behind the Define/Explain modal — warm-tinted, page still legible.
    static func scrim(_ scheme: ColorScheme) -> Color {
        scheme == .dark
            ? Color(hue: 0.1056, saturation: 0.15, brightness: 0.03).opacity(0.55)
            : Color(hue: 0.1056, saturation: 0.2, brightness: 0.25).opacity(0.28)
    }
}

// MARK: - Sample content (no-book preview)

enum SampleChapter {
    // A mixed block set so the no-book preview exercises every content-block
    // rendering (ticket 20): prose, a bullet list, a Tip box, a quote, and a
    // code listing. (Real structure comes from importing a book; this just lets
    // the rendering be seen without one.)
    static let blocks: [ContentBlock] = [
        ContentBlock(kind: .paragraph, items: [ContentBlockItem(marker: nil, text:
            "Attention is not a spotlight you aim; it is a current you enter. Every reader knows the feeling of the current catching — the page dissolves, the room goes quiet, and the words stop being ink and start being thought. The tragedy of most reading tools is that they interrupt precisely this moment, mistaking engagement for stimulation.")], label: nil),
        ContentBlock(kind: .paragraph, items: [ContentBlockItem(marker: nil, text:
            "The eye does not read letter by letter. It leaps in saccades, landing three or four characters into a word and inferring the rest from shape and context.")], label: nil),
        ContentBlock(kind: .bulletList, items: [
            ContentBlockItem(marker: "•", text: "It leaps in saccades, landing a few characters into each word rather than scanning it whole."),
            ContentBlockItem(marker: "•", text: "It infers the rest of a word from its shape and the surrounding context."),
            ContentBlockItem(marker: "•", text: "Anchoring the first letters gives the leaping eye a reliable place to land."),
        ], label: nil),
        ContentBlock(kind: .box, items: [ContentBlockItem(marker: nil, text:
            "A metronome does not make a pianist faster; it makes her steady. When the pace is steady, the mind stops negotiating with itself about whether to continue.")], label: "Tip"),
        ContentBlock(kind: .quote, items: [ContentBlockItem(marker: nil, text:
            "Ideas arrive in paragraphs, not words — and understanding is assembled quietly at the joints.")], label: nil),
        ContentBlock(kind: .code, items: [
            ContentBlockItem(marker: nil, text: "func interval(for word: Word, wpm: Double) -> Double {"),
            ContentBlockItem(marker: nil, text: "    let base = 60.0 / wpm"),
            ContentBlockItem(marker: nil, text: "    return base * word.pacing.weight"),
            ContentBlockItem(marker: nil, text: "}"),
        ], label: nil),
        ContentBlock(kind: .paragraph, items: [ContentBlockItem(marker: nil, text:
            "So the instrument we want is neither a speed-reader nor a teleprompter. It is closer to a quiet companion: one finger resting on the line, moving at your pace, patient at the joints, and silent the rest of the time.")], label: nil),
    ]

    static let source = ChapterSource(
        id: "sample",
        kicker: "Chapter 3",
        title: "The Shape of Attention",
        sections: [
            ChapterSource.Section(
                title: nil, blocks: blocks,
                wordCount: ContentBlock.approxWordCount(blocks)
            )
        ]
    )
}

/// Type size, which is per-book state rather than a global preference
/// (ticket 27 — it follows `wordsPerMinute` onto `ReadingPosition`).
enum ReadingTypeTunables {
    static let range: ClosedRange<CGFloat> = 15...27
    /// Used when a book has never had a size chosen — ticket 04's approved
    /// default.
    static let defaultSize: CGFloat = 25

    /// The size the reading view will open `book` at. `BookPreparer` calls
    /// this too, so the size a chapter is warmed at is by construction the
    /// size the view then asks for. Clamped so a stale stored value can't
    /// produce an unrenderable column.
    @MainActor
    static func size(for book: Book?) -> CGFloat {
        let saved = book?.readingPosition?.fontSize.map { CGFloat($0) }
        let size = saved ?? defaultSize
        return min(max(size, range.lowerBound), range.upperBound)
    }

    /// The emphasis mode this book opens in (ticket 29). Same shape as
    /// `size(for:)` and for the same reason: `BookPreparer` pre-warms through
    /// this exact call, so a warm and the read that follows cannot disagree
    /// about what was built. An unrecognised stored value degrades to the
    /// default rather than failing.
    @MainActor
    static func mode(for book: Book?) -> ReadingMode {
        book?.readingPosition?.readingMode
            .flatMap(ReadingMode.init(rawValue:)) ?? .fallback
    }

    /// Existing books retain the original magnifying cursor until the reader
    /// explicitly turns it off.
    @MainActor
    static func cursorMagnificationEnabled(for book: Book?) -> Bool {
        book?.readingPosition?.cursorMagnificationEnabled ?? true
    }

    /// The surface arrangement this book opens in (page vs Focus Stream).
    /// Same degradation contract as `mode(for:)`: an unrecognised stored
    /// value falls back to the default rather than failing. When the reader
    /// has never chosen, the opening layout is inferred from the book's
    /// content — code-heavy and numeric material opens on the page; continuous
    /// prose with only occasional digits opens in Focus Stream.
    @MainActor
    static func presentationMode(for book: Book?) -> PresentationMode {
        guard let book else { return .fallback }
        if let stored = book.readingPosition?.presentationMode,
           let mode = PresentationMode(rawValue: stored) {
            return mode
        }
        return PresentationModeInference.infer(for: book)
    }

    @MainActor
    static func typographyPreset(for book: Book?) -> TypographyPreset {
        book?.readingPosition?.typographyPreset
            .flatMap(TypographyPreset.init(rawValue:)) ?? .fallback
    }
}

// MARK: - Reading view

struct ReadingView: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    /// Seeded per book in `init` — see the note there.
    @State private var fontSize: CGFloat
    /// Seeded per book in `init`, for the same pre-warm reason as `fontSize`
    /// (ticket 29).
    @State private var readingMode: ReadingMode
    @State private var cursorMagnificationEnabled: Bool
    /// Page vs Focus Stream. Seeded per book in `init` like the others; not
    /// part of `layoutSpec` — both surfaces render the same laid-out words,
    /// so switching is free and pre-warming never needs to know.
    @State private var presentationMode: PresentationMode
    @State private var typographyPreset: TypographyPreset
    @State private var showTypeControls = false
    @State private var showPaceControls = false
    @State private var chapterIndex: Int = 0
    @State private var built: BuiltChapter?
    @State private var layout: ChapterLayout?
    /// Global word index of the amber cursor within the current chapter —
    /// THE position; everything else (scroll offset, progress) derives.
    @State private var cursor: Int = 0
    /// Word index playback is HELD on at a structural boundary (ticket 18/17),
    /// or nil. A held cursor reads as paused-at-word; the next play resumes
    /// past it. Ticket 17 reads `displayedLayout.words[cursor].pacing.boundary`
    /// to render the boundary/heading treatment while held here.
    @State private var heldBoundary: Int?
    @State private var isPlaying = false
    @State private var wpm: Double = PacingTunables.defaultWPM
    @State private var pageArea: CGSize = .zero

    // Scroll state (ticket 13). The scroll offset is view state, not reading
    // state — it is never persisted; the word index is.
    @State private var scrollPosition = ScrollPosition(edge: .top)
    /// Render-window model (ticket 21): the scroll geometry callback writes
    /// the quantized band into this @Observable box instead of `@State` here,
    /// so a band crossing invalidates only ColumnView's body (the sole
    /// reader) — this body, with its toolbar/bottom bar/overlays, never
    /// re-evaluates during a manual scroll. See ScrollWindowModel.
    @State private var windowModel = ScrollWindowModel()
    /// Precise viewport rect, updated every scroll tick WITHOUT touching
    /// SwiftUI state (class box) — read by playback's centering logic.
    @State private var viewport = ViewportBox()
    /// Ticket 14: while true the viewport rides the cursor to keep it at the
    /// reading focus (teleprompter centering). Captured when pacing starts or
    /// resumes; released the instant the reader grabs the scroll themselves.
    @State private var isCentering = false
    /// Last scroll offset centering commanded — lets a per-word tick skip the
    /// glide when the cursor hasn't left its line (target unchanged).
    @State private var lastCenteredY: CGFloat = -1
    /// Bumped every time a scroll comes to rest. Only a counter, so the
    /// debounce below can be a `.task(id:)` that a *newer* settle cancels —
    /// which is exactly the shape "wait until they've actually stopped" wants.
    @State private var scrollSettles = 0
    /// Where the VIEWPORT is in the chapter, quantized to `progressSteps`.
    ///
    /// The precise rect deliberately lives in a non-observable box so a scroll
    /// never re-evaluates this body (tickets 21/22). This is the one thing the
    /// bottom bar genuinely needs back from it, so it is paid for in the same
    /// currency the render window is: an Equatable projection that only writes
    /// when the hairline would visibly move — ~120 evaluations for scrolling a
    /// whole chapter, rather than one per frame.
    @State private var viewportStep = 0

    // Ticket 08: selection → Define/Explain → threaded modal.
    /// Global word range of the reader's selection in the current chapter.
    @State private var selection: Range<Int>?
    /// True once the selection drag has ended (surfaces the small menu).
    @State private var selectionMenuShown = false
    /// The open Define/Explain modal, when any.
    @State private var discussion: DiscussionController?
    @State private var showHistory = false
    /// Ticket 41: the record panel (macOS). Shares the search panel's slot.
    @State private var showRecord = false
    @State private var recordOrder: RecordOrder = .book
    // Ticket 34: copy acknowledgement. `copyPulse` is bumped per copy so a
    // second ⌘C restarts the timer rather than inheriting the first one's
    // remaining time; `copyConfirmed` is what the menu reads.
    @State private var copyPulse = 0
    @State private var copyConfirmed = false

    // Ticket 10: anchored notes.
    /// Anchor captured from the selection while the note composer is open.
    @State private var noteTarget: NoteDraftTarget?
    @State private var showNotes = false
    /// This chapter's note anchors as global word ranges (recomputed off the
    /// render path — see `noteAnchorKey`).
    @State private var noteRanges: [Range<Int>] = []
    /// Jump-back target waiting for another chapter's layout to land.
    @State private var pendingJump: NoteJump?
    @State private var noteSaves = 0

    // Ticket 16: "Continue where you left off?" resume prompt. The book
    // always opens at chapter 0 (the actual beginning) — a saved position
    // anywhere else is offered as an explicit jump, never an automatic one.
    /// Set once `restore()` judges the saved position worth asking about
    /// (see `ResumeTunables`); nil the rest of the time.
    @State private var resumePrompt: ResumePrompt?
    /// Guards `present(_:)`'s chapter-fresh auto-restore from
    /// `readingPosition` while a resume decision is pending, so the book
    /// visibly opens at the top even when the saved chapter *is* chapter 0
    /// (otherwise it would silently land on the saved word before the
    /// reader ever sees the prompt).
    @State private var resumeGate = true
    /// A resume landing waiting for its chapter's layout to land (mirrors
    /// `pendingJump`, kept separate so the two features can never clobber
    /// each other's in-flight jump).
    @State private var pendingResumeJump: PendingResumeLanding?
    /// True after declining the resume prompt, until the reader reads past
    /// the trivial threshold again (or switches chapters) — while true,
    /// `persistPosition()` no-ops so the declined (still valid) saved
    /// position survives idle navigation instead of being silently
    /// overwritten with the top.
    @State private var suppressPersistUntilRead = false

    // Ticket 19: checkpoint stack for low-friction back-navigation. Dropped
    // automatically at structural boundaries and pause points (see the
    // `dropCheckpoint` call sites throughout this file); LEFT ARROW walks
    // back through it. Session-only — see `Checkpoints.swift` for the
    // granularity/persistence decisions and rationale.
    @State private var checkpoints = CheckpointStack()
    /// A checkpoint jump waiting for its chapter's layout to land (mirrors
    /// `pendingJump` / `pendingResumeJump`).
    @State private var pendingCheckpointJump: Checkpoint?
    /// Brief amber flash on the Back control the instant a jump lands — the
    /// only feedback beyond the animated scroll itself (ticket 16's
    /// no-modal, no-banner language).
    @State private var checkpointPulse = false

    // Ticket 09: retention check-in at section/chapter-end HOLDs.
    /// The open retention check-in modal, when any — created by
    /// `maybePresentRetention` the instant a qualifying HOLD engages. While
    /// non-nil the modal owns the pause; `heldBoundary` stays set underneath
    /// so ANY exit leaves the page one nudge (or "Keep Reading") from
    /// resuming past the boundary.
    @State private var retention: RetentionController?

    // Ticket 33: find in book. The controller outlives the panel — closing and
    // reopening keeps both the query and the built corpus, because re-indexing
    // a 227K-word book to search it twice would be the wrong kind of thrift.
    @State private var search = BookSearchController()
    @State private var showSearch = false
    /// While the search field holds the keyboard, the page's plain-key
    /// shortcuts must stand down (see `plainKeysActive`) or Space and the
    /// arrows swallow the reader's typing.
    @FocusState private var searchFieldFocused: Bool
    /// This chapter's matches as global word ranges — recomputed off the
    /// render path exactly like `noteRanges` (see `searchHighlightKey`).
    @State private var searchRanges: [Range<Int>] = []
    /// A search landing waiting for its chapter's layout (mirrors
    /// `pendingJump` / `pendingResumeJump` / `pendingCheckpointJump`, kept
    /// separate for the same reason: two in-flight jumps must never clobber
    /// each other).
    @State private var pendingSearchJump: SearchLanding?
    /// Ticket 48: a followed internal link waiting for its chapter's layout —
    /// a separate flag for the same reason every other landing is.
    @State private var pendingLinkJump: PendingLinkLanding?
    /// Opens external destinations. The only way out of the book.
    @Environment(\.openURL) private var openURL
    /// Ticket 49: an external link the reader has been asked about but has not
    /// yet answered for.
    @State private var pendingExternalLink: PendingExternalLink?
    /// The reader's "don't ask again for this book" answer, mirrored out of
    /// `ReadingPosition` for the same reason `cursorMagnificationEnabled` is:
    /// the reading path must not touch SwiftData to decide what to draw.
    @State private var externalLinksTrusted: Bool

    // Preview reading. A book opened from Finder is read in full but is not on
    // the shelf until the reader says so — see `PreviewShelfButton`.
    /// Where this reader stands with the shelf. Seeded in `init` from the
    /// book's own flag and then owned by this view, because the two diverge on
    /// purpose: the instant `+` is pressed the book stops being a preview, but
    /// the control still owes the reader its receipt before it becomes the way
    /// back. `.none` for every book that arrived from the shelf in the first
    /// place, and it is what gates the whole feature out of the normal path.
    @State private var shelving: PreviewShelfButton.Phase
    /// Bumped when a preview is filed, for the same reason `noteSaves` exists:
    /// a trigger `sensoryFeedback` can watch.
    @State private var shelvings = 0

    var book: Book?

    /// Ticket 27: the type size is seeded HERE rather than in `restore()`,
    /// and that timing is the whole point. `layoutSpec` is keyed on font
    /// size, so a view that starts at 25 and corrects itself in `.onAppear`
    /// would fire its first layout request at the wrong size — building and
    /// laying out the chapter once at 25, throwing it away, and missing the
    /// chapter `BookPreparer` warmed. Seeding at construction means the first
    /// request is already the right one.
    init(book: Book? = nil, resumeAnswered: Bool = false) {
        self.book = book
        self.resumeAnswered = resumeAnswered
        _fontSize = State(initialValue: ReadingTypeTunables.size(for: book))
        _readingMode = State(initialValue: ReadingTypeTunables.mode(for: book))
        _cursorMagnificationEnabled = State(
            initialValue: ReadingTypeTunables.cursorMagnificationEnabled(for: book)
        )
        _presentationMode = State(
            initialValue: ReadingTypeTunables.presentationMode(for: book)
        )
        _typographyPreset = State(
            initialValue: ReadingTypeTunables.typographyPreset(for: book)
        )
        _externalLinksTrusted = State(
            initialValue: book?.readingPosition?.trustsExternalLinks ?? false
        )
        // Read once, at construction, and deliberately never re-derived from
        // the model afterwards: `addToLibrary` clears `isPreview` immediately
        // so nothing downstream treats the book as provisional for a moment
        // longer than it is, which would make a live-derived phase snap past
        // its own confirmation.
        _shelving = State(initialValue: book?.isPreview == true ? .offer : .none)
    }

    /// Ticket 24: the shelf's hero card already asked "continue?" and the
    /// reader already said yes, so asking again here would be the same
    /// question twice in three seconds. When true, `restore()` lands the saved
    /// position directly instead of raising ticket 16's resume prompt.
    var resumeAnswered: Bool = false

    final class ViewportBox {
        /// Visible rect in chapter-column coordinates.
        var rect: CGRect = .zero
    }

    private var sortedChapters: [Chapter] {
        (book?.chapters ?? []).sorted { $0.index < $1.index }
    }

    /// Cheap value snapshot of the chapter at `index` (main thread; no text
    /// processing — splitting/attributing happens in ChapterBuilder).
    ///
    /// Shares `ChapterSource.snapshot` with `BookPreparer` so a pre-warmed
    /// chapter and the one asked for here are the same value, and therefore
    /// the same cache key (ticket 27).
    private func source(at index: Int) -> ChapterSource? {
        guard let book else { return index == 0 ? SampleChapter.source : nil }
        return ChapterSource.snapshot(book: book, chapterIndex: index)
    }

    /// Cheap per-body-eval metadata (no section text access — SwiftData
    /// string fetches stay out of the render path).
    private struct ChapterMeta: Equatable {
        let id: String
        let kicker: String
        let title: String
    }

    private var currentMeta: ChapterMeta {
        guard let book else {
            let s = SampleChapter.source
            return ChapterMeta(id: s.id, kicker: s.kicker, title: s.title)
        }
        let chapters = sortedChapters
        guard chapters.indices.contains(chapterIndex) else {
            return ChapterMeta(id: "empty", kicker: book.title, title: "Empty Book")
        }
        let ch = chapters[chapterIndex]
        return ChapterMeta(
            id: "\(String(describing: ch.persistentModelID))",
            kicker: book.title,
            title: ch.title
        )
    }

    private var layoutSpec: ColumnLayoutSpec? {
        guard pageArea.width > 60, pageArea.height > 120 else { return nil }
        return ColumnLayoutSpec(
            fontSize: typographyPreset.renderedSize(fontSize),
            pageWidth: pageArea.width,
            dark: scheme == .dark,
            mode: typographyPreset.renderedMode(readingMode),
            typography: typographyPreset
        )
    }

    private var readingFontSize: CGFloat {
        typographyPreset.renderedSize(fontSize)
    }

    /// Only show a column that belongs to the current chapter — never stale
    /// paragraphs under a new header. (A stale *layout* of the same chapter
    /// stays visible during a resize until the new one lands.)
    private var displayedLayout: ChapterLayout? {
        guard let layout, layout.chapterID == currentMeta.id else { return nil }
        return layout
    }

    private struct PipelineRequest: Equatable {
        let chapterID: String
        let spec: ColumnLayoutSpec
    }

    private var pipelineRequest: PipelineRequest? {
        guard let spec = layoutSpec else { return nil }
        return PipelineRequest(chapterID: currentMeta.id, spec: spec)
    }

    private var cursorMagnificationBinding: Binding<Bool> {
        Binding(
            get: { cursorMagnificationEnabled },
            set: { enabled in
                cursorMagnificationEnabled = enabled
                book?.readingPosition?.cursorMagnificationEnabled = enabled
            }
        )
    }

    var body: some View {
        // Split into `pageAndPanels` → `chromedPage` → the lifecycle chain
        // here, purely for the type-checker's budget (see `hiddenShortcuts`
        // for the precedent) — one expression carrying all three stopped
        // checking in reasonable time.
        chromedPage
            .onAppear {
                restore()
                reportOpenChapter()
            }
            .onDisappear {
                isPlaying = false
                persistPosition()
                StructureRefiner.shared.readerClosed()
            }
            .onChange(of: chapterIndex) { oldValue, _ in
                // Ticket 19: an organic chapter switch (Next Chapter / chapter
                // menu) leaves a checkpoint at the old spot — but not when a
                // note/resume/checkpoint jump already changed chapters, since
                // those already manage their own "leaving" checkpoint (or, for
                // a checkpoint jump, would corrupt the back/forward stack it
                // just built).
                // A followed link joins that list: `activateLink` already
                // dropped the checkpoint before it moved.
                if pendingJump == nil, pendingResumeJump == nil, pendingCheckpointJump == nil,
                   pendingSearchJump == nil, pendingLinkJump == nil {
                    dropCheckpoint(Checkpoint(chapterIndex: oldValue, wordIndex: cursor))
                }
                isPlaying = false
                heldBoundary = nil
                cursor = 0
                windowModel.band = nil
                clearSelection()
                persistPosition()
                reportOpenChapter()
            }
            .onChange(of: wpm) {
                book?.readingPosition?.wordsPerMinute = Int(wpm)
            }
            .onChange(of: fontSize) {
                book?.readingPosition?.fontSize = Double(fontSize)
            }
            .onChange(of: readingMode) {
                book?.readingPosition?.readingMode = readingMode.rawValue
            }
            .onChange(of: presentationMode) {
                book?.readingPosition?.presentationMode = presentationMode.rawValue
            }
            .onChange(of: typographyPreset) {
                book?.readingPosition?.typographyPreset = typographyPreset.rawValue
            }
            .task(id: copyPulse) {
                guard copyPulse > 0 else { return }
                withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                    copyConfirmed = true
                }
                try? await Task.sleep(for: .seconds(1.1))
                guard !Task.isCancelled else { return }
                withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                    copyConfirmed = false
                }
            }
            .task(id: pipelineRequest) { await runPipeline() }
            .task(id: isPlaying) { await playbackLoop() }
            .task(id: noteAnchorKey) { recomputeNoteRanges() }
            .task(id: searchHighlightKey) { recomputeSearchRanges() }
            // Built the first time the panel opens, never on book open: a reader
            // who never searches should not pay for an index they never use.
            .task(id: showSearch) {
                guard showSearch, let book else { return }
                await search.buildIndex(for: book)
            }
    }

    private var chromedPage: some View {
        pageAndPanels
            .background { hiddenShortcuts }
            .overlay { discussionOverlay }
            .overlay { noteComposerOverlay }
            .overlay { resumeOverlay }
            .overlay { retentionOverlay }
            .overlay { externalLinkOverlay }
            .sensoryFeedback(.success, trigger: noteSaves)
            .preferredColorScheme(.dark)
            .previewShelving(
                phase: $shelving,
                shelvings: shelvings,
                claimableType: DefaultReaderRole.claimableType(forFileNamed: book?.sourceFileName),
                discard: discardPreviewIfUnkept
            )
            .toolbar { readerToolbar }
            // The menu bar's half of the keyboard map (see `AppCommands.swift`).
            // Published as a FOCUSED SCENE value rather than through a shared
            // observable so a second window reading a second book publishes its
            // own set, and the Reading menu greys itself out the moment the shelf
            // is what's frontmost.
            .focusedSceneValue(\.readingCommands, readingCommands)
    }

    private var pageAndPanels: some View {
        ZStack {
            backdrop

            // Ticket 33: the search panel takes width from the page rather
            // than covering it — an HStack, not an overlay. That is the whole
            // point of the decision ("the page stays lit"), and it has a
            // mechanical payoff too: the column genuinely re-lays out narrower,
            // so every match highlight stays on its word instead of riding a
            // stale snapshot of the frames.
            HStack(spacing: 0) {
                VStack(spacing: 10) {
                    readingSurface
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .onGeometryChange(for: CGSize.self) { proxy in
                            proxy.size
                        } action: { size in
                            pageArea = size
                            // Ticket 27: the width the next pre-warm keys on —
                            // and ONLY the width of an unobstructed page. With
                            // the search panel open the column is deliberately
                            // narrower, and remembering that would have quit
                            // mid-search silently pre-warming the next launch
                            // at a width it will never render at, throwing away
                            // ticket 27's warm on the one path it exists for.
                            // Ticket 41's record panel narrows the column the
                            // same way, so it disqualifies the measurement for
                            // the same reason.
                            if !showSearch, !showRecord {
                                ReadingViewportMemory.remember(pageWidth: size.width)
                            }
                        }

                    bottomBar
                }
                .padding(.horizontal, 48)
                .padding(.top, 40)
                .padding(.bottom, 16)
                .overlay(alignment: .bottomTrailing) { typeButton }

                // Ticket 41: ONE panel slot, two possible occupants. Two 330pt
                // panels taken out of a reading column at once is not something
                // anyone wants, and the slot being singular is also what keeps
                // the pre-warm width rule above honest.
                if showRecord, let book {
                    DiscussionSidebar(
                        entries: RecordBuilder.entries(for: book),
                        chapterTitles: chapterTitleMap,
                        order: $recordOrder,
                        onOpen: openRecordEntry,
                        onJump: jump(to:),
                        onDelete: deleteRecordEntry,
                        onClose: closeRecord
                    )
                    .transition(.move(edge: .trailing))
                }

                if showSearch, book != nil {
                    SearchPanel(
                        controller: search,
                        fieldFocused: $searchFieldFocused,
                        onOpen: { jump(to: $0) },
                        onClose: closeSearch
                    )
                    .transition(.move(edge: .trailing))
                }
            }
        }
    }

    // MARK: Pipeline: build (cached) → lay out (cached) → present

    private func runPipeline() async {
        guard let request = pipelineRequest else { return }
        guard let src = source(at: chapterIndex) else {
            built = nil
            layout = nil
            return
        }
        // Same-chapter re-layouts (live resize, font slider) come in bursts;
        // a short debounce keeps detached layout passes from piling up.
        if layout?.chapterID == request.chapterID {
            try? await Task.sleep(for: .milliseconds(120))
            guard !Task.isCancelled else { return }
        }
        let chapterScheme: ColorScheme = request.spec.dark ? .dark : .light
        let result = await ChapterBuilder.shared.built(
            for: src, size: request.spec.fontSize, scheme: chapterScheme,
            mode: request.spec.mode
        )
        guard !Task.isCancelled else { return }
        built = result
        prefetchNeighbors(
            of: chapterIndex, size: request.spec.fontSize, mode: request.spec.mode
        )

        let column = await ChapterLayoutEngine.shared.layout(result, spec: request.spec)
        guard !Task.isCancelled else { return }
        present(column)
    }

    private func present(_ column: ChapterLayout) {
        let sameChapter = layout?.chapterID == column.chapterID
        var target = cursor
        if !sameChapter {
            // Fresh chapter: restore the persisted word if it lives here —
            // unless a resume decision is still pending (ticket 16), in
            // which case the book stays at the top until the reader chooses.
            if resumeGate, let pos = book?.readingPosition, pos.chapterIndex == chapterIndex {
                target = nudgedAwayFromHeading(pos.wordIndex, in: column)
            } else {
                target = 0
            }
        }
        target = column.wordCount > 0 ? max(0, min(target, column.wordCount - 1)) : 0
        if sameChapter {
            // Re-layout (resize / font change): keep place, no animation.
            layout = column
            cursor = target
        } else {
            withAnimation(.easeOut(duration: 0.15)) {
                layout = column
                cursor = target
            }
        }
        // A notes-list jump into another chapter completes here, once the
        // target chapter's layout has landed.
        if let jump = pendingJump, jump.chapterIndex == chapterIndex {
            pendingJump = nil
            apply(jump, in: column)
            Task { @MainActor in
                // The freshly-identity-swapped ScrollView may have missed the
                // first scroll command — land it again, settled.
                scrollToCursor(column, animated: false)
            }
        } else if let resumeJump = pendingResumeJump, resumeJump.chapterIndex == chapterIndex {
            // Ditto for an accepted cross-chapter resume landing (ticket 16).
            pendingResumeJump = nil
            applyResume(resumeJump.wordIndex, in: column)
            Task { @MainActor in
                scrollToCursor(column, animated: false)
            }
        } else if let searchJump = pendingSearchJump, searchJump.chapterIndex == chapterIndex {
            // Ditto for a cross-chapter search landing (ticket 33).
            pendingSearchJump = nil
            applySearch(searchJump, in: column)
            Task { @MainActor in
                scrollToCursor(column, animated: false)
            }
        } else if let linkJump = pendingLinkJump, linkJump.chapterIndex == chapterIndex {
            // Ditto for a followed cross-chapter link (ticket 48).
            pendingLinkJump = nil
            applyLink(linkJump, in: column)
            Task { @MainActor in
                scrollToCursor(column, animated: false)
            }
        } else if let checkpointJump = pendingCheckpointJump, checkpointJump.chapterIndex == chapterIndex {
            // Ditto for a cross-chapter checkpoint Back/Forward (ticket 19).
            pendingCheckpointJump = nil
            landCheckpoint(checkpointJump.wordIndex, in: column)
            Task { @MainActor in
                scrollToCursor(column, animated: false)
            }
        } else {
            // Land the viewport on the cursor (restore / keep-place). The
            // deferred second call catches a freshly-identity-swapped
            // ScrollView that wasn't ready for the first.
            scrollToCursor(column, animated: false)
            Task { @MainActor in
                scrollToCursor(column, animated: false)
            }
        }
    }

    /// Warm the cache for the chapters the reader is most likely to open
    /// next, so switching is a cache hit (instant).
    private func prefetchNeighbors(
        of index: Int, size: CGFloat, mode: ReadingMode
    ) {
        let currentScheme = scheme
        for neighbor in [index + 1, index - 1] {
            guard let src = source(at: neighbor) else { continue }
            Task.detached(priority: .utility) {
                    await ChapterBuilder.shared.prefetch(
                    src, size: size, scheme: currentScheme, mode: mode
                )
            }
        }
    }

    // MARK: Scroll geometry (word index ⇄ column offset)

    private var viewportHeight: CGFloat {
        viewport.rect.height > 0 ? viewport.rect.height : pageArea.height
    }

    /// Clear space kept above a navigation target inside the already-clipped
    /// reading surface. This is independent of the window toolbar height, so
    /// open, search, and arrow navigation all land by the same rule.
    private var navigationTopInset: CGFloat {
        max(readingFontSize * 1.35, 28)
    }

    private func navigationTargetY(
        for wordIndex: Int, in column: ChapterLayout
    ) -> CGFloat? {
        guard let frame = column.frame(ofWord: wordIndex) else { return nil }
        var target = max(frame.midY - viewportHeight * 0.3, 0)
        // When a landing is near the start of a titled section, keep the title
        // with it instead of centering the first body word and clipping the
        // heading just above the viewport.
        if let heading = column.blocks.last(where: { block in
            guard let id = block.headingWordID, id <= wordIndex else { return false }
            return frame.minY - block.frame.maxY < viewportHeight * 0.38
        }) {
            target = min(target, max(heading.frame.minY - navigationTopInset, 0))
        }
        let maxOffset = max(column.totalHeight - viewportHeight, 0)
        return min(max(target, 0), maxOffset)
    }

    /// Ride the viewport so `cursor` sits ~30% from the top.
    private func scrollToCursor(_ column: ChapterLayout, animated: Bool) {
        guard let target = navigationTargetY(for: cursor, in: column) else { return }
        // Reduce Motion means NO slide, not a shorter one. `.default` is still
        // a ~0.35s eased travel of the whole viewport, which is precisely the
        // motion the setting exists to refuse — and it fired on every landing.
        // `centerOnCursor` has always got this right; these two are now
        // consistent with it.
        if animated, !reduceMotion {
            withAnimation(ReadingMotion.autoScroll) {
                scrollPosition.scrollTo(y: target)
            }
        } else {
            scrollPosition.scrollTo(y: target)
        }
    }

    /// Ticket 14 — teleprompter centering. The scroll offset that puts the
    /// cursor's line at the reading focus, CLAMPED to the column's scrollable
    /// range. The clamp is the whole trick: near the top the raw target goes
    /// negative and pins to 0 (text at natural top, cursor walks down to the
    /// focus); near the end it exceeds the last offset and pins there (view at
    /// natural bottom, cursor walks down to the last word).
    private func centeredTargetY(_ column: ChapterLayout) -> CGFloat? {
        guard let frame = column.frame(ofWord: cursor), viewportHeight > 0 else {
            return nil
        }
        let maxOffset = max(column.totalHeight - viewportHeight, 0)
        let raw = frame.midY - viewportHeight * AutoScrollTunables.focus
        return min(max(raw, 0), maxOffset)
    }

    /// Ride the viewport so the cursor sits at the reading focus. A no-op when
    /// centering is released (the reader is scrolling freely) or when the
    /// cursor hasn't left its line since the last ride (`force` overrides that
    /// for (re)captures and scrubs). Per-line spring steps preserve velocity
    /// and blend into a continuous drift at speed; Reduce Motion jumps.
    private func centerOnCursor(_ column: ChapterLayout, force: Bool, animated: Bool) {
        guard isCentering, let target = centeredTargetY(column) else { return }
        if !force, abs(target - lastCenteredY) < AutoScrollTunables.minStep { return }
        lastCenteredY = target
        if animated, !reduceMotion {
            withAnimation(AutoScrollTunables.glide) { scrollPosition.scrollTo(y: target) }
        } else {
            scrollPosition.scrollTo(y: target)
        }
    }

    /// The reader grabbed the scroll during playback: release centering and
    /// pause so we never fight their hand. Resuming (play/Space) re-captures.
    private func releaseCenteringToReader() {
        guard isPlaying else { return }
        isCentering = false
        isPlaying = false
        // Ticket 19: grabbing the scroll mid-playback is functionally a
        // pause — the spot the reader was at is worth remembering.
        dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
        persistPosition()
    }

    /// Manual scroll-by-viewport (chevrons + arrow keys).
    private func scrollByViewport(_ direction: Int) {
        guard let column = displayedLayout, viewportHeight > 0 else { return }
        let current = viewport.rect.minY
        let maxOffset = max(column.totalHeight - viewportHeight, 0)
        var target = min(
            max(current + CGFloat(direction) * viewportHeight * 0.85, 0), maxOffset
        )
        // A viewport-sized step can otherwise strand a heading behind the top
        // edge. If one crosses the landing inset, snap it fully into view.
        if let heading = column.blocks.first(where: { block in
            block.headingWordID != nil
                && block.frame.maxY > target
                && block.frame.minY < target + navigationTopInset
        }) {
            target = min(max(heading.frame.minY - navigationTopInset, 0), maxOffset)
        }
        // See `scrollToCursor`: a paged chevron is a full-viewport slide, so
        // Reduce Motion jumps it rather than easing it.
        if reduceMotion {
            scrollPosition.scrollTo(y: target)
        } else {
            withAnimation(ReadingMotion.autoScroll) {
                scrollPosition.scrollTo(y: target)
            }
        }
    }

    // MARK: Playback (one async loop; variable per-word intervals)

    private func playbackLoop() async {
        guard isPlaying else { return }
        // Resuming from a boundary HOLD: step past the held word first so play
        // flows INTO the next section instead of re-triggering the same hold.
        if heldBoundary == cursor {
            heldBoundary = nil
            advance()
            // Composition — section/chapter-end HOLD immediately followed by the
            // next section's heading: the hold already gave the digestion beat
            // and the reader just chose to continue, so DON'T dwell on the
            // heading too. Step past it into the body — one coherent beat, not
            // stall-then-stall.
            if let column = displayedLayout, cursor < column.wordCount,
               column.words[cursor].isHeading {
                advance()
            }
        }
        // Pacing runs against an absolute DEADLINE, not a relative sleep, and
        // the difference is the map's long-standing "reader arrives ~10% under
        // nominal WPM".
        //
        // `Task.sleep(for:)` sleeps AT LEAST the requested duration, so every
        // tick paid its own scheduling slack plus the cost of `advance()` and
        // the SwiftUI invalidation behind it, and the error compounded — at 4–10
        // ticks a second there is nowhere for it to go but into the reader's
        // effective speed. Measured with an EMPTY loop at 475 wpm (150 ticks,
        // no work at all): relative sleeping ran **+4.6%** long, deadline
        // sleeping +0.0%. The app's per-tick work sits on top of that.
        //
        // Advancing the deadline by the interval means a slow tick is absorbed
        // by the next one rather than added to it. The clamp is the other half:
        // when the loop falls more than a whole step behind — a modal, a chapter
        // layout landing, the app descheduled — the debt is DROPPED rather than
        // repaid, because repaying it would sprint the cursor through text the
        // reader never saw. Pacing may run late; it may never run fast.
        var nextTick = ContinuousClock.now
        while !Task.isCancelled, isPlaying {
            guard let column = displayedLayout, column.wordCount > 0,
                  cursor < column.wordCount else {
                isPlaying = false
                return
            }
            let word = column.words[cursor]
            // `interval` is WPM-scaled; `dwellSeconds` is a WALL-CLOCK structural
            // breath (a heading stop) added on top so it survives high WPM — the
            // heading beat doesn't vanish at 600 WPM the way a weight-based dwell
            // would (weight is clamped ≤ maxWeight ≈ 0.36s at 600 WPM).
            let interval = PacingTunables.interval(weight: word.pacing.weight, wpm: wpm)
            let step = Duration.seconds(interval + word.pacing.dwellSeconds)
            nextTick = nextTick.advanced(by: step)
            if ContinuousClock.now - nextTick > step {
                nextTick = ContinuousClock.now.advanced(by: step)
            }
            try? await Task.sleep(until: nextTick, clock: .continuous)
            guard !Task.isCancelled, isPlaying else { return }
            // A HOLD boundary (ticket 17's section/chapter auto-stop): pause ON
            // this word — a held cursor reads as paused-at-word, and the reader
            // nudges play to continue past it.
            if word.pacing.holds {
                heldBoundary = cursor
                isPlaying = false
                boundaryReached(word)
                persistPosition()
                return
            }
            advance()
        }
    }

    /// Extension seam for boundary-triggered features that pause playback at a
    /// section/chapter end (called the instant a HOLD boundary is reached, before
    /// the plain hold surfaces). The documented hook point:
    ///
    ///  • Ticket 09 (retention prompts, IMPLEMENTED): the check-in modal is
    ///    presented HERE and owns the pause. `heldBoundary` stays set, so
    ///    dismissing the prompt resumes past the boundary exactly like a
    ///    nudged hold — the reader gets ONE beat (the prompt), not a dwell +
    ///    hold + modal stacked on the same boundary. When the trigger policy
    ///    declines (see `maybePresentRetention`), the plain hold surfaces
    ///    exactly as before.
    ///  • Ticket 19 (checkpoints, IMPLEMENTED): a HOLD is a natural pause
    ///    point — "where I stopped" should always be recoverable. `cursor`
    ///    already equals `word.id` here (set before this call), so this
    ///    anchors exactly on the held word.
    private func boundaryReached(_ word: LayoutWord) {
        dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
        maybePresentRetention(word)
    }

    private func advance() {
        guard let column = displayedLayout,
              column.words.indices.contains(cursor) else { return }
        var next = cursor + 1
        // Ticket 20: the pacing cursor pauses on a code block's first line (its
        // entry beat) then SKIPS past the rest of the run — bionic pacing
        // through code is nonsense (ticket 15); the reader reads the listing at
        // leisure and can still click INTO the code to scrub/select. The last
        // code line carries a paragraph-style boundary, so a checkpoint still
        // drops on the word the cursor lands on just past the block (ticket 19).
        if PacingTunables.skipCodeBlocks, column.words[cursor].role == .code {
            while next < column.wordCount, column.words[next].role == .code {
                next += 1
            }
        }
        guard next < column.wordCount else {
            // Chapter finished: rest on the last word; the reader decides.
            isPlaying = false
            persistPosition()
            return
        }
        withAnimation(reduceMotion ? nil : ReadingMotion.cursor) {
            cursor = next
        }
        maybeCheckpointBoundaryCrossing(at: next, in: column)
        centerOnCursor(column, force: false, animated: true)
        if next % 25 == 0 { persistPosition() }
    }

    private func togglePlay() {
        // The end of a chapter, and the reader pressed play. What they meant
        // is "keep going" — so when there IS a next chapter, that is where
        // this goes. It used to teleport them to the top of the chapter they
        // had just finished, which is the one place they definitely did not
        // want to be, and it did so unrecoverably: no confirmation, and no
        // checkpoint, so LEFT ARROW could not undo it either.
        //
        // Turning the page lands PAUSED (`.onChange(of: chapterIndex)` clears
        // playback) rather than sweeping straight on: the next chapter's
        // layout has not arrived yet, and a cursor that starts walking into
        // text that isn't on screen is worse than one nudge.
        if !isPlaying, let column = displayedLayout,
           cursor >= column.wordCount - 1, column.wordCount > 1 {
            if canGoToNextChapter {
                goToNextChapter()
                return
            }
            // The last chapter: restarting is still the only thing left to
            // offer, but now it is undoable — Back returns to the final word.
            dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
            cursor = 0
            scrollPosition.scrollTo(edge: .top)
        }
        isPlaying.toggle()
        if isPlaying {
            // (Re)capture centering and ride the view to the cursor's focus —
            // from the chapter top it stays put and the cursor walks down.
            isCentering = true
            lastCenteredY = -1
            if let column = displayedLayout {
                centerOnCursor(column, force: true, animated: true)
            }
        } else {
            isCentering = false
            // Ticket 19: pressing pause is a natural pause point — "where I
            // stopped" should always be recoverable.
            dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
            persistPosition()
        }
    }

    private func jump(toWord id: Int) {
        // Ticket 19: a genuine scrub (not a re-tap of basically the same
        // word) leaves a checkpoint at the spot being left, so "recovering
        // the thread after glancing away" is a single Back.
        if displayedLayout != nil, abs(id - cursor) >= CheckpointTunables.minWordGap {
            dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
        }
        heldBoundary = nil
        withAnimation(reduceMotion ? nil : ReadingMotion.cursor) {
            cursor = id
        }
        // Scrubbing while centered re-centers on the new word (no fight); when
        // paused/free, moving the cursor leaves the reader's scroll untouched.
        if isCentering, let column = displayedLayout {
            centerOnCursor(column, force: true, animated: true)
        }
        persistPosition()
    }

    // MARK: Persistence (SwiftData ReadingPosition)
    // The persisted unit is (chapterIndex, wordIndex) — layout-independent,
    // survives any window size or font size. Scroll offset is never stored.

    /// Ticket 16: decides whether the saved position is trivial (land
    /// directly, silently — at the top of the saved chapter, or, when that's
    /// chapter 0, by leaving `chapterIndex`/`cursor` at their defaults, which
    /// already point at the book's true beginning), the book is
    /// finished (land directly, same as always — "continue?" is a
    /// non-question once there's nothing left), or genuinely worth asking
    /// about (leave the book open at the top and show the resume prompt).
    /// See `ResumeTunables` for the thresholds and the ticket file for the
    /// full rationale. The book always opens at chapter 0 — a saved
    /// position anywhere else is offered as an explicit jump (`landResume`),
    /// never silently applied, so `chapterIndex`/`cursor` are deliberately
    /// NOT set from `pos` here (unlike pre-ticket-16 behavior).
    private func restore() {
        guard let book else { return }
        guard let pos = book.readingPosition else { return }
        wpm = Double(pos.wordsPerMinute).clamped(to: PacingTunables.range)
        guard let src = source(at: pos.chapterIndex) else { return }

        let bodyTotal = approxTotalBodyWords(src.sections)
        let bodyBefore = approxBodyWordsBefore(pos.wordIndex, in: src.sections)

        if bodyBefore < ResumeTunables.trivialWordThreshold {
            // Barely into the saved chapter — there is nothing to continue,
            // so don't ask (the hint would read "0%", which is a
            // non-question). Chapter 0 needs no landing at all: it's where
            // the book opens, and `present(_:)` restores the exact word once
            // it lands (`resumeGate` stays at its default `true`). Any other
            // chapter is still the reader's place — land there silently
            // rather than dropping them back to the start of the book.
            if pos.chapterIndex > 0 {
                landResume(PendingResumeLanding(
                    chapterIndex: pos.chapterIndex, wordIndex: pos.wordIndex
                ))
            }
            return
        }

        let isLastChapter = pos.chapterIndex == sortedChapters.count - 1
        if resumeAnswered {
            // Arrived from the shelf's Continue (ticket 24) — the decision was
            // made there, so land it the same way an accepted prompt does.
            landResume(PendingResumeLanding(
                chapterIndex: pos.chapterIndex, wordIndex: pos.wordIndex
            ))
            return
        }
        if isLastChapter, bodyTotal - bodyBefore <= ResumeTunables.finishedTailThreshold {
            landResume(PendingResumeLanding(
                chapterIndex: pos.chapterIndex, wordIndex: pos.wordIndex
            ))
            return
        }

        // A real choice: `resumeGate = false` holds `present(_:)` at the
        // top even if the saved chapter is chapter 0 itself.
        resumeGate = false
        resumePrompt = ResumePrompt(
            chapterIndex: pos.chapterIndex,
            wordIndex: pos.wordIndex,
            chapterTitle: src.title,
            percent: bodyTotal > 0 ? Double(bodyBefore) / Double(bodyTotal) : 0
        )
    }

    /// Ticket 32: the live "someone is looking at this chapter" signal the
    /// structure refiner needs, so it never re-lays out the page underneath a
    /// reader. It used to infer this from the saved `ReadingPosition`, which
    /// exists from the moment of import — which made the first content chapter
    /// of every book permanently unwritable, and silently voided the pass on
    /// the exact chapter it was built for (see `StructureRefiner`). A bookmark
    /// is not a reader. Turning a page is also what releases a write that was
    /// held back, so the chapter change reports too.
    private func reportOpenChapter() {
        StructureRefiner.shared.readerOpened(book: book, chapter: chapterIndex)
    }

    /// This book's `ReadingPosition`, created on first write.
    ///
    /// It is created lazily, so any preference stored on it has to go through
    /// here rather than through `book?.readingPosition?.foo = …` — that form
    /// silently drops the write when no position exists yet, which is exactly
    /// the state a freshly imported book is in. "Don't ask again for this
    /// book" (ticket 49) is the case that made this matter: it can be the
    /// first thing a reader does in a new book, and it must not be forgotten.
    @discardableResult
    private func readingPositionForWriting(_ book: Book) -> ReadingPosition? {
        if let existing = book.readingPosition { return existing }
        let position = ReadingPosition()
        modelContext.insert(position)
        book.readingPosition = position
        return position
    }

    private func persistPosition() {
        guard let book else { return }
        if suppressPersistUntilRead {
            // Declined resume: leave the saved position alone until the
            // reader has actually read past the top again (or switched
            // chapters — `withinDeclineGate()` covers both, see its doc).
            guard !withinDeclineGate() else { return }
            suppressPersistUntilRead = false
        }
        guard let pos = readingPositionForWriting(book) else { return }
        pos.chapterIndex = chapterIndex
        pos.wordIndex = cursor
        if let column = displayedLayout, column.words.indices.contains(cursor) {
            pos.sectionIndex = column.words[cursor].sectionIndex
        }
        pos.wordsPerMinute = Int(wpm)
        pos.updatedAt = .now
    }

    /// Reading by SCROLLING used to lose the reader's place entirely.
    ///
    /// `persistPosition()` writes `cursor`, and `cursor` only ever moved on a
    /// pacing tick, a click-to-scrub or a landing. So a reader who never
    /// presses Space — trackpad, chevrons, arrow keys — could read twenty
    /// screens, quit, and find the saved position still parked at the chapter
    /// top, with the resume prompt offering them a place they left an hour ago.
    /// The file header has promised this mapping since ticket 14 ("maps a
    /// scroll offset back to a word"); this is where the promise gets kept.
    ///
    /// The cursor is only MOVED when it has left the viewport entirely. A
    /// reader who nudged the page a line to see the next sentence has not
    /// changed their place, and yanking the amber cursor for that would be the
    /// app arguing with them; a reader who is twenty screens away has, and the
    /// cursor parked off-screen is no longer describing anything.
    ///
    /// Never while pacing plays, or the teleprompter's own rides would be read
    /// back as reader intent and the two would fight each other one settle at a
    /// time. Never mid-jump either: `present(_:)` lands cross-chapter jumps
    /// with a deferred scroll, and adopting a half-landed viewport would
    /// silently overwrite the target the reader asked for.
    private func adoptScrolledPosition() async {
        guard scrollSettles > 0 else { return }
        try? await Task.sleep(for: .milliseconds(400))
        guard !Task.isCancelled else { return }
        guard !isPlaying, !isCentering, modalCardsClosed else { return }
        guard pendingJump == nil, pendingResumeJump == nil,
              pendingSearchJump == nil, pendingCheckpointJump == nil,
              pendingLinkJump == nil else { return }
        guard let column = displayedLayout, column.wordCount > 0 else { return }
        let visible = viewport.rect
        guard visible.height > 0 else { return }
        guard let frame = column.frame(ofWord: cursor), !visible.intersects(frame) else {
            return
        }
        let landed = column.wordIndex(nearestToY: visible.midY)
        let clamped = min(max(landed, 0), column.wordCount - 1)
        guard clamped != cursor else { return }
        // Unanimated on purpose: the cursor is arriving from off-screen, and a
        // spring across half a chapter would read as a glitch rather than a
        // move. Nudged off headings for the same reason every other landing is
        // (`applyResume`) — a cursor resting on ticket 17's synthetic heading
        // word resumes into the title treatment instead of into prose.
        cursor = nudgedAwayFromHeading(clamped, in: column)
        persistPosition()
    }

    // MARK: Reading surface (the scrollable column)

    @ViewBuilder
    private var readingSurface: some View {
        Group {
            if presentationMode == .focusStream, let column = displayedLayout {
                // Focus Stream renders the SAME words around the SAME cursor;
                // the playback loop, HOLDs, checkpoints and persistence run
                // unchanged underneath — only the drawing differs. Scroll
                // machinery (windowing, centering, adoption) belongs to the
                // page and simply isn't mounted here.
                FocusStreamView(
                    layout: column,
                    cursor: cursor,
                    isPlaying: isPlaying,
                    held: heldBoundary == cursor,
                    fontSize: readingFontSize,
                    wordsPerMinute: wpm,
                    scheme: scheme,
                    reduceMotion: reduceMotion,
                    onTapWord: { jump(toWord: $0) },
                    onActivateLink: { activateLink(wordID: $0) }
                )
            } else if let column = displayedLayout {
                ScrollView(.vertical) {
                    VStack(spacing: 0) {
                        ColumnView(
                            layout: column,
                            windowModel: windowModel,
                            fallbackViewportHeight: pageArea.height,
                            scheme: scheme,
                            cursor: cursor,
                            magnify: cursorMagnificationEnabled && !reduceMotion,
                            selection: selection,
                            menuVisible: selectionMenuShown,
                            canNote: book != nil,
                            copyConfirmed: copyConfirmed,
                            noteRanges: noteRanges,
                            searchRanges: searchRanges,
                            pausedSentence: pausedSentence,
                            reduceMotion: reduceMotion,
                            onTapWord: { jump(toWord: $0) },
                            onActivateLink: { activateLink(wordID: $0) },
                            onSelectionChanged: { range in
                                if range != nil, isPlaying { isPlaying = false }
                                selectionMenuShown = false
                                selection = range
                            },
                            onSelectionEnded: {
                                guard selection != nil else { return }
                                withAnimation(
                                    reduceMotion ? .default : ReadingMotion.controls
                                ) {
                                    selectionMenuShown = true
                                }
                            },
                            onSelectionAction: handleSelectionAction
                        )
                        chapterFooter
                    }
                    .frame(maxWidth: .infinity)
                }
                .scrollPosition($scrollPosition)
                .scrollIndicators(.hidden)
                // Quantized render-window band (tickets 13 + 21): Equatable-
                // gated to one write per `bandQuantum` points, landing on the
                // @Observable window model — NOT `@State` here — so only
                // ColumnView re-evaluates on a crossing.
                .onScrollGeometryChange(for: ScrollWindowModel.Band.self) { geo in
                    ScrollWindowModel.band(from: geo)
                } action: { _, band in
                    windowModel.band = band
                }
                .onScrollGeometryChange(for: CGRect.self) { geo in
                    geo.visibleRect
                } action: { _, rect in
                    viewport.rect = rect
                }
                // The bottom bar's second, quieter tick (see `viewportTick`).
                // Quantized to `progressSteps` so this — the one scroll signal
                // that DOES reach this body — writes only when the tick would
                // visibly move.
                .onScrollGeometryChange(for: Int.self) { geo in
                    progressStep(ofY: geo.visibleRect.midY, in: column)
                } action: { _, step in
                    viewportStep = step
                }
                // Manual-scroll handoff: `.interacting` is the reader actively
                // dragging (programmatic centering rides are `.animating`, so
                // we never trip on our own scroll). Grabbing the view during
                // playback releases centering and pauses — resuming re-captures.
                .onScrollPhaseChange { _, phase in
                    if phase == .interacting { releaseCenteringToReader() }
                    // Settling is the signal that the reader has arrived
                    // somewhere, which is when their place is worth writing
                    // down — see `adoptScrolledPosition`.
                    if phase == .idle { scrollSettles &+= 1 }
                }
                .task(id: scrollSettles) { await adoptScrolledPosition() }
                .id(column.chapterID)
            } else {
                // Cold chapter jump: header appears instantly, text fades in
                // when the (usually prefetched) build + layout lands — and if
                // it does not land quickly, the header says so.
                InterimChapterHeader(
                    kicker: currentMeta.kicker,
                    title: currentMeta.title,
                    fontSize: readingFontSize,
                    scheme: scheme,
                    reduceMotion: reduceMotion
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            }
        }
        .clipped()
    }

    /// End of the column: the seam to the next chapter (or a quiet close).
    @ViewBuilder
    private var chapterFooter: some View {
        VStack(spacing: 14) {
            Capsule()
                .fill(ReadingPalette.brand(scheme).opacity(0.35))
                .frame(width: 44, height: 2)
            if canGoToNextChapter {
                Button(action: goToNextChapter) {
                    HStack(spacing: 8) {
                        Text("Next Chapter")
                            .font(.system(size: 15, weight: .semibold, design: .serif))
                        Image(systemName: "arrow.right")
                            .font(.system(size: 12, weight: .semibold))
                    }
                    .foregroundStyle(ReadingPalette.brand(scheme))
                    .padding(.horizontal, 18)
                    .frame(height: 40)
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(
                    Capsule().strokeBorder(ReadingPalette.brand(scheme).opacity(0.25))
                )
            } else {
                Text("The End")
                    .font(.system(size: 13, weight: .medium, design: .serif))
                    .foregroundStyle(ReadingPalette.inkFaded(scheme))
            }
        }
        .padding(.bottom, 56)
    }

    // MARK: Chapter navigation

    /// Turning the page, as one named action rather than three `chapterIndex`
    /// arithmetic sites. Previous Chapter did not exist at all before the menu
    /// bar asked for it: the footer offered Next, the toolbar menu offered a
    /// flat list, and going back one chapter meant finding your own title in
    /// that list.
    private var canGoToNextChapter: Bool {
        book != nil && chapterIndex + 1 < sortedChapters.count
    }

    private var canGoToPreviousChapter: Bool {
        book != nil && chapterIndex > 0 && !sortedChapters.isEmpty
    }

    private func goToNextChapter() {
        guard canGoToNextChapter else { return }
        chapterIndex += 1
    }

    private func goToPreviousChapter() {
        guard canGoToPreviousChapter else { return }
        chapterIndex -= 1
    }

    // MARK: The two live variables (pace, type size)

    /// One slider notch of WPM, from a key or a menu item. Clamped to the
    /// slider's own range so the keyboard can never reach a speed the popover
    /// cannot show.
    private func adjustWPM(by delta: Double) {
        wpm = (wpm + delta).clamped(to: PacingTunables.range)
    }

    /// One point of type size, same contract as `adjustWPM`.
    private func adjustFontSize(by delta: CGFloat) {
        fontSize = (fontSize + delta).clamped(to: ReadingTypeTunables.range)
    }

    /// Page ⇄ Focus Stream, from the menu bar (⌘⇧F) or the type popover.
    /// Persistence rides the `.onChange(of: presentationMode)` handler that
    /// the popover's picker already uses.
    private func togglePresentationMode() {
        withAnimation(reduceMotion ? nil : ReadingMotion.controls) {
            presentationMode = presentationMode == .focusStream ? .page : .focusStream
        }
        // Returning to the page mounts a fresh ScrollView sitting at the
        // chapter top; land it on the cursor so the reader comes back to the
        // word they were on, not to the title. Deferred (and doubled, like
        // `present(_:)`) because the ScrollView needs a beat to exist.
        if presentationMode == .page, let column = displayedLayout {
            scrollToCursor(column, animated: false)
            Task { @MainActor in
                scrollToCursor(column, animated: false)
            }
        }
    }

    /// What the menu bar may do right now (see `AppCommands.swift`).
    ///
    /// Built by assignment rather than in one call, because every member is a
    /// conditional and the initializer form of that is exactly the kind of
    /// expression this file's type-checker budget cannot afford (see
    /// `hiddenShortcuts`).
    ///
    /// A `nil` member is the menu item disabling itself, so the reasons are
    /// spelled here once instead of being re-derived in `FreeloaderCommands`:
    /// nothing plays before a column exists, Back/Forward mean nothing with an
    /// empty checkpoint stack, there is no previous chapter at index 0, and a
    /// value already at the end of its range has nowhere to go.
    private var readingCommands: ReadingCommandActions {
        var actions = ReadingCommandActions(isPlaying: isPlaying)
        // A modal card owns the screen and the keyboard while it is up; the
        // menu must not reach around it.
        guard modalCardsClosed else { return actions }

        actions.focusStream = presentationMode == .focusStream
        actions.toggleFocusStream = togglePresentationMode
        if canGoToNextChapter { actions.nextChapter = goToNextChapter }
        if canGoToPreviousChapter { actions.previousChapter = goToPreviousChapter }
        if book != nil { actions.find = focusSearch }

        guard displayedLayout != nil else { return actions }
        actions.togglePlay = togglePlay
        if canStepBack { actions.back = stepBack }
        if checkpoints.canGoForward { actions.forward = jumpForward }
        if wpm < PacingTunables.range.upperBound {
            actions.faster = { adjustWPM(by: PacingTunables.sliderStep) }
        }
        if wpm > PacingTunables.range.lowerBound {
            actions.slower = { adjustWPM(by: -PacingTunables.sliderStep) }
        }
        if fontSize < ReadingTypeTunables.range.upperBound {
            actions.biggerText = { adjustFontSize(by: 1) }
        }
        if fontSize > ReadingTypeTunables.range.lowerBound {
            actions.smallerText = { adjustFontSize(by: -1) }
        }
        return actions
    }

    // MARK: Bottom bar (progress hairline + pacing controls)

    private var chapterProgress: Double {
        guard let column = displayedLayout, column.wordCount > 1 else { return 0 }
        return Double(cursor) / Double(column.wordCount - 1)
    }

    /// Granularity of `viewportStep` — how finely a manual scroll is allowed to
    /// invalidate this body. 120 steps across a ≤720pt hairline is a 6pt move
    /// per write: fine enough to read as continuous, coarse enough that flicking
    /// through a whole chapter costs a hundred-odd body evaluations rather than
    /// one per frame.
    private static let progressSteps = 120

    private func progressStep(ofY y: CGFloat, in column: ChapterLayout) -> Int {
        guard column.wordCount > 1 else { return 0 }
        // Measured in WORDS, not points, so the tick and the cursor hairline
        // are on the same scale — a column's points-per-word varies with
        // headings, code panels and box cards, and comparing a y-fraction
        // against a word-fraction would make the two disagree by a chapter's
        // worth of chrome.
        let index = column.wordIndex(nearestToY: y)
        let fraction = Double(index) / Double(column.wordCount - 1)
        let step = Int((fraction * Double(Self.progressSteps)).rounded())
        return min(max(step, 0), Self.progressSteps)
    }

    private var viewportProgress: Double {
        Double(viewportStep) / Double(Self.progressSteps)
    }

    /// Where to draw the second, quieter tick — or nil when there is nothing to
    /// say. A hairline driven by `cursor` alone gives a manually-scrolling
    /// reader NO positional feedback at all (the scroll indicators are hidden),
    /// so the viewport gets its own mark whenever it has wandered away from the
    /// cursor. It is deliberately not merged into the amber bar with a `max`:
    /// scrolling BACKWARDS is the case that most needs an answer, and a bar
    /// that only ever grows cannot give one.
    ///
    /// It disappears while pacing plays, because there the viewport rides the
    /// cursor and a second mark would just be a duplicate of the first.
    private var viewportTick: Double? {
        // No viewport to speak of in Focus Stream — the mark would sit
        // parked at 0% and read as a lie.
        guard displayedLayout != nil, !isPlaying, presentationMode == .page else {
            return nil
        }
        let progress = viewportProgress
        guard abs(progress - chapterProgress) > 0.012 else { return nil }
        return progress
    }

    /// The number a paced reader actually wants, and the one input the app has
    /// that a paper book never will: remaining words ÷ the speed they chose.
    /// Nil at the end of a chapter, where "~0 min left" is noise.
    private var timeLeftLabel: String? {
        guard let column = displayedLayout, column.wordCount > 1, wpm > 0 else {
            return nil
        }
        let remaining = max(column.wordCount - 1 - cursor, 0)
        guard remaining > 0 else { return nil }
        // Rounded up rather than to nearest: a minute that is nearly over
        // should still read as a minute, never as zero.
        let minutes = max(Int((Double(remaining) / wpm).rounded(.up)), 1)
        guard minutes >= 60 else { return "~\(minutes) min left" }
        let (hours, rest) = (minutes / 60, minutes % 60)
        return rest == 0 ? "~\(hours) hr left" : "~\(hours) hr \(rest) min left"
    }

    /// True while nothing modal owns the SCREEN — a card the reader has to
    /// answer before the page is theirs again.
    private var modalCardsClosed: Bool {
        discussion == nil && noteTarget == nil && resumePrompt == nil
            && retention == nil && pendingExternalLink == nil
    }

    /// True while nothing at all is layered over the page — the modal cards
    /// above, plus the four popovers.
    ///
    /// The popovers were the omission that mattered. The Pace popover's only
    /// control is a Slider, and nudging a focused slider with the arrow keys is
    /// how every Mac user expects to reach a value precisely — but ←/→ were
    /// still claimed by the checkpoint stack and ↑/↓ by page scrolling, so the
    /// standard gesture threw the reader somewhere else in the book instead of
    /// changing the number they were looking at.
    private var modalsClosed: Bool {
        modalCardsClosed && !showPaceControls && !showTypeControls
            && !showNotes && !showHistory
    }

    /// Plain-key shortcuts (Space/arrows) belong to the page only while no
    /// modal composer needs the keyboard.
    ///
    /// Ticket 33 gates on the search FIELD's focus rather than on the panel
    /// being open, and the difference is the feature: the panel is meant to
    /// stay open while the reader reads the hit, and a reader who has clicked
    /// back into the page should get Space and the arrows back immediately.
    private var plainKeysActive: Bool {
        modalsClosed && !searchFieldFocused
    }

    /// Ticket 42: the sentence under a STOPPED cursor — the page's first
    /// paused visual state, and the preview of where Left Arrow will land.
    ///
    /// One rule, deliberately not "on Space": playback not running + the cursor
    /// on a body word. So Space, the pause button, a scroll-grab release, a
    /// boundary HOLD, click-to-scrub, a search landing and a checkpoint landing
    /// all produce the same thing, because they are all the same state.
    ///
    /// Suppressed under a selection (two amber washes must never stack — the
    /// wash is the fifth amber on the page and this is the reason a fifth is
    /// affordable) and under a modal, which owns the screen; both come back the
    /// moment they close, still paused, which is right.
    ///
    /// Gated on `modalCardsClosed` rather than on the wider `modalsClosed`: a
    /// popover does not own the screen, and the wash is a promise about where
    /// the Back CONTROL lands, which stays true while one is open even though
    /// the bare Left Arrow has been handed back to it.
    ///
    /// Cheap by construction: playback returns nil at the first term, so a
    /// sweeping cursor never walks a sentence. The walk happens once, on stop.
    var pausedSentence: Range<Int>? {
        guard !isPlaying, selection == nil, modalCardsClosed,
              let column = displayedLayout else { return nil }
        return column.sentenceRange(containing: cursor)
    }

    /// The word Left Arrow's first tier lands on, or nil when there is no
    /// sentence to back into — either because the cursor is already at its
    /// start (fall straight through to the checkpoint stack, which is what
    /// makes the wash a truthful preview) or because there is no wash at all.
    var pausedSentenceStart: Int? {
        guard let sentence = pausedSentence, sentence.lowerBound < cursor else {
            return nil
        }
        return sentence.lowerBound
    }

    private var bottomBar: some View {
        VStack(spacing: 10) {
            // A whisper of progress under the page: the amber run is the
            // CURSOR's place in the chapter; the small ink mark, when it
            // appears, is where the reader has scrolled the viewport to.
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(ReadingPalette.brand(scheme).opacity(0.4))
                        .frame(width: max(geo.size.width * chapterProgress, 2), height: 2)
                    if let tick = viewportTick {
                        Capsule()
                            .fill(ReadingPalette.ink(scheme).opacity(0.5))
                            .frame(width: 4, height: 2)
                            .offset(x: min(
                                max(geo.size.width * tick - 2, 0),
                                max(geo.size.width - 4, 0)
                            ))
                    }
                }
            }
            .frame(
                width: displayedLayout?.spec.columnWidth
                    ?? min(readingFontSize * 34, 720, max(pageArea.width, 60)),
                height: 2
            )
            .opacity(displayedLayout == nil ? 0 : 1)

            HStack(spacing: 2) {
                // Plain-key shortcuts hand back to the keyboard while a
                // modal is open (Space/arrows must type in the composers).
                // Ticket 19: LEFT ARROW walks back through the checkpoint
                // stack (repeated presses keep consuming it); RIGHT ARROW
                // retraces one step forward. A quiet amber pulse on Back is
                // the only feedback beyond the animated landing itself.
                Button(action: stepBack) {
                    Image(systemName: "arrow.uturn.backward")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(checkpointPulse
                            ? ReadingPalette.brand(scheme) : ReadingPalette.ink(scheme))
                        .frame(width: 32, height: 34)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                // Every tooltip on this bar names its key. They are hover-only
                // and therefore not discovery, but a reader who has found the
                // control has found the shortcut too — and the menu bar now
                // carries the same map somewhere permanently visible.
                .help(pausedSentenceStart != nil
                    ? "Back to the start of this sentence (←)"
                    : "Back to last checkpoint (←)")
                .opacity(canStepBack ? 1 : 0.3)
                .disabled(!canStepBack)
                .keyboardShortcut(plainKeysActive
                    ? KeyboardShortcut(.leftArrow, modifiers: []) : nil)

                controlButton("chevron.up", help: "Scroll back (↑)") { scrollByViewport(-1) }
                    .keyboardShortcut(plainKeysActive
                        ? KeyboardShortcut(.upArrow, modifiers: []) : nil)

                Button(action: togglePlay) {
                    Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(ReadingPalette.brand(scheme))
                        .frame(width: 40, height: 34)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .keyboardShortcut(plainKeysActive
                    ? KeyboardShortcut(.space, modifiers: []) : nil)
                .help(isPlaying ? "Pause pacing (Space)" : "Start pacing (Space)")

                controlButton("chevron.down", help: "Scroll ahead (↓)") { scrollByViewport(1) }
                    .keyboardShortcut(plainKeysActive
                        ? KeyboardShortcut(.downArrow, modifiers: []) : nil)

                controlButton("arrow.uturn.forward", help: "Forward again (→)") { jumpForward() }
                    .opacity(checkpoints.canGoForward ? 1 : 0.3)
                    .disabled(!checkpoints.canGoForward)
                    .keyboardShortcut(plainKeysActive
                        ? KeyboardShortcut(.rightArrow, modifiers: []) : nil)

                Divider()
                    .frame(height: 16)
                    .padding(.horizontal, 8)

                Button {
                    showPaceControls.toggle()
                } label: {
                    Text("\(Int(wpm)) wpm")
                        .font(.system(size: 12, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(ReadingPalette.ink(scheme))
                        .frame(height: 34)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                // WPM is the app's central variable, and until now the only
                // way to it was to click this label and drag a slider. The
                // bare keys are the fix; the tooltip is where a reader who
                // clicked finds out they exist.
                .help("Reading pace (− and =)")
                .popover(isPresented: $showPaceControls, arrowEdge: .top) {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Pace")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        HStack(spacing: 12) {
                            Image(systemName: "tortoise")
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                            Slider(value: $wpm, in: PacingTunables.range, step: PacingTunables.sliderStep)
                                .frame(width: 190)
                            Image(systemName: "hare")
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                        }
                        Text("\(Int(wpm)) words per minute")
                            .font(.caption2)
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                    }
                    .padding(16)
                }

                progressReadout
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 4)
            .background(.ultraThinMaterial, in: Capsule())
            .overlay(Capsule().strokeBorder(ReadingPalette.brand(scheme).opacity(0.18)))
        }
    }

    /// Three small facts where there used to be one bare percentage.
    ///
    /// "37%" is chapter-scoped and says nothing about the book, and the reading
    /// view never told you which chapter you were in at all — `currentMeta`'s
    /// kicker is the BOOK's title for a real book, so the page's own header is
    /// no help. "Ch 4 of 11" is the cheapest sentence that fixes that.
    ///
    /// The time estimate is the one number this app can give that a paper book
    /// cannot, and it costs nothing: the remaining words and the reader's own
    /// chosen speed are both already here.
    @ViewBuilder
    private var progressReadout: some View {
        if displayedLayout != nil {
            HStack(spacing: 10) {
                if book != nil, !sortedChapters.isEmpty {
                    Text("Ch \(chapterIndex + 1) of \(sortedChapters.count)")
                }
                Text("\(Int((chapterProgress * 100).rounded()))%")
                if let timeLeftLabel {
                    Text(timeLeftLabel)
                }
            }
            .font(.system(size: 12))
            .monospacedDigit()
            .foregroundStyle(ReadingPalette.inkFaded(scheme))
            .padding(.leading, 8)
        }
    }

    private func controlButton(
        _ symbol: String, help: String, action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(ReadingPalette.ink(scheme))
                .frame(width: 32, height: 34)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(help)
    }

    private var chapterMenu: some ToolbarContent {
        ToolbarItem {
            Menu {
                ForEach(Array(sortedChapters.enumerated()), id: \.offset) { i, ch in
                    Button {
                        chapterIndex = i
                    } label: {
                        if i == chapterIndex {
                            Label(ch.title, systemImage: "checkmark")
                        } else {
                            Text(ch.title)
                        }
                    }
                }
            } label: {
                Label("Chapters", systemImage: "list.bullet")
            }
        }
    }

    private var backdrop: some View {
        RadialGradient(
            colors: [ReadingPalette.paperGlow(scheme), ReadingPalette.paper(scheme)],
            center: .init(x: 0.5, y: 0.25),
            startRadius: 0,
            endRadius: 900
        )
        .ignoresSafeArea()
    }

    private var typeButton: some View {
        Button {
            showTypeControls.toggle()
        } label: {
            Text("Aa")
                .font(.system(size: 15, weight: .semibold, design: .serif))
                .foregroundStyle(ReadingPalette.ink(scheme))
                .frame(width: 44, height: 44)
                .background(.ultraThinMaterial, in: Circle())
                .overlay(Circle().strokeBorder(ReadingPalette.brand(scheme).opacity(0.25)))
        }
        .buttonStyle(.plain)
        .padding(24)
        .popover(isPresented: $showTypeControls, arrowEdge: .bottom) {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Text Size")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    HStack(spacing: 12) {
                        Text("Aa").font(.system(size: 12, design: .serif))
                        Slider(value: $fontSize, in: ReadingTypeTunables.range, step: 1)
                            .frame(width: 180)
                        Text("Aa").font(.system(size: 22, design: .serif))
                    }
                }
                Divider()
                VStack(alignment: .leading, spacing: 8) {
                    Text("Typography")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Picker("Typography", selection: $typographyPreset) {
                        ForEach(TypographyPreset.allCases) { preset in
                            Text(preset.label).tag(preset)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .frame(width: 240)
                    Text(typographyPreset.help)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .frame(height: 28, alignment: .top)
                        .frame(width: 240, alignment: .leading)
                }
                Divider()
                // Page vs Focus Stream. Lives here with the other "how this
                // book reads" choices; the menu bar carries a twin (⌘⇧F) so
                // the switch is one keystroke mid-session.
                VStack(alignment: .leading, spacing: 8) {
                    Text("Layout")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Picker("Layout", selection: $presentationMode) {
                        ForEach(PresentationMode.allCases) { mode in
                            Text(mode.label).tag(mode)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .frame(width: 240)
                    Text(presentationMode.help)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        // Reserve both lines so switching doesn't resize the
                        // popover under the pointer (the Emphasis picker's
                        // trick, same reason).
                        .frame(height: 26, alignment: .top)
                        .frame(width: 240, alignment: .leading)
                }
                Divider()
                // Ticket 29. Lives with type size rather than in its own
                // toolbar item: it IS a typography setting, and the reading
                // surface has stayed deliberately quiet.
                VStack(alignment: .leading, spacing: 8) {
                    Text("Emphasis")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Picker("Emphasis", selection: $readingMode) {
                        ForEach(ReadingMode.allCases) { mode in
                            Text(mode.label).tag(mode)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .frame(width: 240)
                    Text(readingMode.help)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        // Reserve both lines so switching modes doesn't resize
                        // the popover under the pointer mid-comparison.
                        .frame(height: 26, alignment: .top)
                        .frame(width: 240, alignment: .leading)
                }
                Divider()
                Toggle(isOn: cursorMagnificationBinding) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Cursor magnification")
                        Text("Enlarge the word under the reading cursor.")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }
                .toggleStyle(.switch)
                .frame(width: 240)
                // Magnification is a page-cursor effect; Focus Stream has no
                // travelling cursor to magnify.
                .disabled(presentationMode == .focusStream)
            }
            .padding(16)
        }
    }
}

// MARK: - Discussion (ticket 08: select → Define/Explain → threaded modal)

extension ReadingView {
    private var sortedThreads: [DiscussionThread] {
        (book?.threads ?? []).sorted { $0.createdAt > $1.createdAt }
    }

    /// Ticket 41 decision 9: the panel takes its width out of the reading
    /// column, which is a fair trade on a Mac and not on an iPad, where the
    /// column has none to spare. So macOS opens the panel and iPad keeps the
    /// popover — the SAME list either way once the sidebar and this popover
    /// converge, which they have not yet (the popover still shows threads
    /// only; see the ticket's resolution).
    var historyButton: some ToolbarContent {
        ToolbarItem {
            Button {
                #if os(macOS)
                toggleRecord()
                #else
                showHistory.toggle()
                #endif
            } label: {
                Label("Your record", systemImage: "bubble.left.and.bubble.right")
            }
            .help("What you asked, and what you were asked")
            .popover(isPresented: $showHistory, arrowEdge: .bottom) {
                ThreadHistoryList(
                    threads: sortedThreads,
                    onOpen: { thread in
                        showHistory = false
                        reopen(thread)
                    },
                    onDelete: { thread in
                        modelContext.delete(thread)
                    }
                )
            }
        }
    }

    // MARK: The record panel (ticket 41)

    /// Chapter titles by index, for the record rows' kickers — the same map
    /// `NotesList` is handed, built the same way.
    var chapterTitleMap: [Int: String] {
        Dictionary(
            uniqueKeysWithValues: sortedChapters.enumerated()
                .map { ($0.offset, $0.element.title) }
        )
    }

    /// Opening the record closes search, because they share one slot. Like
    /// search, opening it pauses: reading your own record is not reading.
    func toggleRecord() {
        guard book != nil else { return }
        withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
            if showRecord {
                showRecord = false
            } else {
                searchFieldFocused = false
                showSearch = false
                showRecord = true
                isPlaying = false
            }
        }
    }

    func closeRecord() {
        withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
            showRecord = false
        }
    }

    /// Tap on a row. A thread reopens exactly as ticket 08 built it — context
    /// re-assembled from the stored indices, the persisted CLI session resumed,
    /// reading position untouched — which is why this calls `reopen` rather
    /// than expanding the transcript inline. Retention and quiz entries have no
    /// modal to resume into yet, so tapping them jumps instead of doing nothing.
    func openRecordEntry(_ entry: RecordEntry) {
        switch entry.payload {
        case .thread(let thread):
            reopen(thread)
        case .retention, .retentionDraft, .quiz:
            jump(to: entry)
        }
    }

    /// The row's small affordance: ride to the spot, leaving a ticket-19
    /// checkpoint as the way home. A third caller of the jump primitive, not a
    /// third implementation.
    func jump(to entry: RecordEntry) {
        guard book != nil, let targetChapter = entry.chapterIndex else { return }
        dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
        isPlaying = false
        let landing = NoteJump(
            chapterIndex: targetChapter,
            sectionIndex: entry.sectionIndex,
            wordIndex: entry.wordIndex
        )
        if targetChapter == chapterIndex, let column = displayedLayout {
            apply(landing, in: column)
        } else {
            pendingJump = landing
            chapterIndex = targetChapter
        }
    }

    func deleteRecordEntry(_ entry: RecordEntry) {
        switch entry.payload {
        case .thread(let thread): modelContext.delete(thread)
        // Intended, not incidental: `promptOncePerSection` reads this table,
        // so deleting the result is how a section gets to ask again.
        case .retention(let result): modelContext.delete(result)
        case .retentionDraft(let draft): modelContext.delete(draft)
        // Quiz attempts are the budget — never deletable from here.
        case .quiz: break
        }
    }

    @ViewBuilder
    var discussionOverlay: some View {
        if let discussion {
            DiscussionModal(controller: discussion, onClose: closeDiscussion)
                .transition(.opacity)
        }
    }

    func clearSelection() {
        guard selection != nil || selectionMenuShown else { return }
        withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
            selection = nil
            selectionMenuShown = false
        }
    }

    func handleSelectionAction(_ action: SelectionAction) {
        switch action {
        case .dismiss:
            clearSelection()
        case .define, .explain:
            openDiscussion(kind: action == .define ? "define" : "explain")
        case .note:
            openNoteComposer()
        case .copy:
            copySelection()
        }
    }

    /// Ticket 34: put the selection on the pasteboard.
    ///
    /// The selection deliberately stays lit and the menu stays up — copying is
    /// the one selection action that doesn't consume the selection, and having
    /// just copied a sentence is a common moment to also want to Note it.
    /// Playback is left alone for the same reason: unlike Define/Explain, this
    /// doesn't take the reader off the page.
    func copySelection() {
        guard let column = displayedLayout, let selection else { return }
        let text = column.passageText(in: selection)
        guard !text.isEmpty else { return }
        Pasteboard.write(text)
        copyPulse += 1
    }

    /// Fresh thread from the current selection. The reading position is
    /// deliberately untouched — closing the modal reveals the column exactly
    /// as it was, cursor included.
    private func openDiscussion(kind: String) {
        guard let column = displayedLayout, let selection else { return }
        let range = selection.clamped(to: 0..<column.wordCount)
        let words = column.words[range]
        guard let first = words.first else { return }
        let text = column.passageText(in: range)

        isPlaying = false
        let thread = DiscussionThread(selectedText: text, kind: kind)
        thread.chapterIndex = chapterIndex
        thread.sectionIndex = first.sectionIndex
        // ContextAssembler wants the word index *within the section*.
        let sectionStart = column.words.firstIndex {
            $0.sectionIndex == first.sectionIndex && !$0.isHeading
        } ?? 0
        thread.wordIndex = first.id - sectionStart

        let context: AssembledContext
        if let book {
            modelContext.insert(thread)
            thread.book = book
            context = ContextAssembler.assemble(
                book: book,
                chapterIndex: chapterIndex,
                sectionIndex: first.sectionIndex,
                wordIndex: thread.wordIndex,
                selection: text
            )
        } else {
            context = sampleContext(selection: text)
        }

        let controller = DiscussionController(
            thread: thread,
            context: context,
            modelContext: modelContext,
            persists: book != nil
        )
        clearSelection()
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.2)) {
            discussion = controller
        }
        controller.begin()
    }

    /// Reopen a stored thread from the history list — follow-ups resume the
    /// persisted Claude session; context is re-assembled from the thread's
    /// stored position in case that session is lost.
    private func reopen(_ thread: DiscussionThread) {
        guard let book else { return }
        isPlaying = false
        let context = ContextAssembler.assemble(
            book: book,
            chapterIndex: thread.chapterIndex ?? chapterIndex,
            sectionIndex: thread.sectionIndex ?? 0,
            wordIndex: thread.wordIndex,
            selection: thread.selectedText
        )
        let controller = DiscussionController(
            thread: thread, context: context, modelContext: modelContext
        )
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.2)) {
            discussion = controller
        }
        controller.begin() // no-ops on threads that already have messages
    }

    private func closeDiscussion() {
        discussion?.cancel()
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.18)) {
            discussion = nil
        }
    }

    /// Context for the no-book sample chapter: excerpt only, nothing
    /// persisted, no wiki on disk.
    private func sampleContext(selection: String) -> AssembledContext {
        // Flattened on demand: the sample's prose is only ever wanted here,
        // by the LLM context path (ticket 27 stopped the snapshot from
        // carrying a flat copy of every section for nobody).
        let text = ContentBlock.flatten(SampleChapter.blocks)
        return AssembledContext(
            workingDirectory: nil,
            systemPrompt: ContextAssembler.companionRole,
            contextBlock: """
            You are helping a reader inside a sample chapter titled \
            “The Shape of Attention”.

            The passage around the reader's position:
            <excerpt>
            \(text)
            </excerpt>

            The reader selected this text:
            <selection>\(selection)</selection>
            """
        )
    }
}

// MARK: - Notes (ticket 10: anchored passages, compose, list, jump-back)

extension ReadingView {
    /// A note anchor being navigated to (possibly across a chapter switch).
    struct NoteJump: Equatable {
        let chapterIndex: Int
        let sectionIndex: Int
        /// Word offset within the section (layout-independent).
        let wordIndex: Int
    }

    private var sortedNotes: [Note] {
        (book?.notes ?? []).sorted { $0.createdAt > $1.createdAt }
    }

    /// Cheap fingerprint of this chapter's note anchors + the displayed
    /// layout — global ranges are recomputed only when it changes, so the
    /// per-word cursor ticks never pay for anchor resolution.
    private var noteAnchorKey: NoteAnchorKey {
        let anchors = (book?.notes ?? []).flatMap { note -> [Int] in
            guard note.chapterIndex == chapterIndex else { return [] }
            return [note.sectionIndex ?? 0, note.wordIndex ?? 0, note.wordLength ?? 1]
        }
        return NoteAnchorKey(chapterID: displayedLayout?.chapterID, anchors: anchors)
    }

    struct NoteAnchorKey: Equatable {
        let chapterID: String?
        let anchors: [Int]
    }

    private func recomputeNoteRanges() {
        guard let book, let column = displayedLayout else {
            noteRanges = []
            return
        }
        // One scan for section start offsets, then O(1) per note.
        var sectionStart: [Int: Int] = [:]
        for (i, word) in column.words.enumerated()
        where !word.isHeading && sectionStart[word.sectionIndex] == nil {
            sectionStart[word.sectionIndex] = i
        }
        noteRanges = book.notes.compactMap { note in
            guard note.chapterIndex == chapterIndex,
                  let start = sectionStart[note.sectionIndex ?? 0] else { return nil }
            let lo = start + max(note.wordIndex ?? 0, 0)
            guard lo < column.wordCount else { return nil }
            let hi = min(lo + max(note.wordLength ?? 1, 1), column.wordCount)
            return lo..<hi
        }
    }

    // MARK: Compose

    /// Capture the selection as a note anchor and float the composer. The
    /// selection wash stays lit underneath so the reader sees exactly what
    /// the note will hold.
    private func openNoteComposer() {
        guard book != nil, let column = displayedLayout, let selection else { return }
        let range = selection.clamped(to: 0..<column.wordCount)
        let words = column.words[range]
        guard let first = words.first else { return }
        isPlaying = false
        let sectionStart = column.words.firstIndex {
            $0.sectionIndex == first.sectionIndex && !$0.isHeading
        } ?? 0
        let target = NoteDraftTarget(
            excerpt: column.passageText(in: range),
            chapterIndex: chapterIndex,
            sectionIndex: first.sectionIndex,
            wordIndex: first.id - sectionStart,
            wordLength: range.count
        )
        withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
            selectionMenuShown = false
        }
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.2)) {
            noteTarget = target
        }
    }

    @ViewBuilder
    var noteComposerOverlay: some View {
        if let noteTarget {
            NoteComposer(
                target: noteTarget,
                onSave: { saveNote($0) },
                onCancel: dismissNoteComposer
            )
            .transition(.opacity)
        }
    }

    private func saveNote(_ thought: String) {
        guard let book, let target = noteTarget else { return }
        let note = Note(
            anchoredText: target.excerpt,
            chapterIndex: target.chapterIndex,
            sectionIndex: target.sectionIndex,
            wordIndex: target.wordIndex,
            wordLength: target.wordLength,
            source: "selection",
            text: thought
        )
        modelContext.insert(note)
        note.book = book
        noteSaves += 1
        dismissNoteComposer()
        // The underline fades in as the composer leaves.
        recomputeNoteRanges()
    }

    private func dismissNoteComposer() {
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.18)) {
            noteTarget = nil
        }
        clearSelection()
    }

    // MARK: List + jump-back

    var notesButton: some ToolbarContent {
        ToolbarItem {
            Button {
                showNotes.toggle()
            } label: {
                Label("Notes", systemImage: "bookmark")
            }
            .help("This book's notes")
            .popover(isPresented: $showNotes, arrowEdge: .bottom) {
                NotesList(
                    notes: sortedNotes,
                    chapterTitles: Dictionary(
                        uniqueKeysWithValues: sortedChapters.enumerated()
                            .map { ($0.offset, $0.element.title) }
                    ),
                    onOpen: { note in
                        showNotes = false
                        jump(to: note)
                    },
                    onDelete: { note in
                        modelContext.delete(note)
                        recomputeNoteRanges()
                    }
                )
            }
        }
    }

    /// Ride back to the note's passage: same chapter scrolls immediately;
    /// another chapter switches and completes the jump when its layout
    /// lands (see `present`).
    private func jump(to note: Note) {
        guard book != nil, let targetChapter = note.chapterIndex else { return }
        // Ticket 19: a notes-list jump is a "glance away" — leave a
        // checkpoint at the spot being left so Back can undo it.
        dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
        isPlaying = false
        let jump = NoteJump(
            chapterIndex: targetChapter,
            sectionIndex: note.sectionIndex ?? 0,
            wordIndex: note.wordIndex ?? 0
        )
        if targetChapter == chapterIndex, let column = displayedLayout {
            apply(jump, in: column)
        } else {
            pendingJump = jump
            chapterIndex = targetChapter
        }
    }

    /// Land the cursor on the note's first word and ride the viewport there —
    /// the amber cursor itself marks the spot, resting on the underlined
    /// passage.
    func apply(_ jump: NoteJump, in column: ChapterLayout) {
        guard column.wordCount > 0 else { return }
        let sectionStart = column.words.firstIndex {
            $0.sectionIndex == jump.sectionIndex && !$0.isHeading
        } ?? 0
        let global = min(max(sectionStart + jump.wordIndex, 0), column.wordCount - 1)
        withAnimation(reduceMotion ? nil : ReadingMotion.cursor) {
            cursor = global
        }
        scrollToCursor(column, animated: !reduceMotion)
        persistPosition()
    }
}

// MARK: - Links (ticket 48)

extension ReadingView {
    /// A link landing waiting for its chapter's layout.
    ///
    /// Its own flag rather than a reuse of `pendingJump`, for the same reason
    /// `PendingResumeLanding` and `SearchLanding` are their own: two in-flight
    /// targets must never clobber each other.
    struct PendingLinkLanding: Equatable {
        let chapterIndex: Int
        let sectionIndex: Int
        let wordIndex: Int
    }

    /// An external destination waiting on the reader's confirmation (49).
    struct PendingExternalLink: Equatable, Identifiable {
        let url: URL
        /// The words that were clicked, so the sheet can show the label and
        /// the destination side by side.
        let label: String
        var id: String { url.absoluteString + "\u{0}" + label }
    }

    /// The full text of the link run the given word belongs to — what the
    /// reader actually clicked, reassembled from the laid-out words rather
    /// than from the source, because a wrapped label was split at layout time.
    func linkLabel(around wordID: Int, in column: ChapterLayout) -> String {
        guard let run = column.linkRun(containing: wordID) else { return "" }
        return column.words[run].map(\.plain).joined(separator: " ")
    }

    /// Records the reader's per-book answer, creating the position record if
    /// this is the first thing they have done in the book.
    func trustExternalLinks(in book: Book) {
        guard let position = readingPositionForWriting(book) else { return }
        position.trustsExternalLinks = true
        position.updatedAt = .now
    }

    var externalLinkOverlay: some View {
        Group {
            if let pending = pendingExternalLink {
                ExternalLinkModal(
                    url: pending.url,
                    label: pending.label,
                    onOpen: {
                        pendingExternalLink = nil
                        openURL(pending.url)
                    },
                    onAlwaysAllow: {
                        pendingExternalLink = nil
                        externalLinksTrusted = true
                        if let book { trustExternalLinks(in: book) }
                        openURL(pending.url)
                    },
                    onCancel: { pendingExternalLink = nil }
                )
                .transition(.opacity)
            }
        }
    }

    /// The reader followed the link the given word belongs to.
    func activateLink(wordID: Int) {
        guard let column = displayedLayout,
              let destination = column.destination(ofWord: wordID) else { return }
        // Either we are leaving the app or we are moving somewhere else in the
        // book; in both cases reading this passage has stopped.
        isPlaying = false

        switch destination {
        case .external(let raw):
            // Re-checked here and not only at import: a book persisted before
            // the whitelist existed could still hold anything.
            guard BookLinks.isSafe(raw), let url = URL(string: raw) else { return }
            // Ticket 49: leaving the book is the one move Back cannot undo, so
            // an untrusted destination is shown to the reader first.
            if LinkTrust.needsConfirmation(url, bookIsTrusted: externalLinksTrusted) {
                pendingExternalLink = PendingExternalLink(
                    url: url, label: linkLabel(around: wordID, in: column)
                )
            } else {
                // `openURL` covers file:// as well as the web, so there is no
                // NSWorkspace branch and no platform split.
                openURL(url)
            }
        case .internalTarget(let anchor, _):
            // A followed link is exactly the "glanced away" case Back exists
            // for (ticket 19), so the origin is remembered before we move.
            dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
            if anchor.chapterIndex == chapterIndex {
                applyLink(anchor, in: column)
            } else {
                pendingLinkJump = PendingLinkLanding(
                    chapterIndex: anchor.chapterIndex,
                    sectionIndex: anchor.sectionIndex,
                    wordIndex: anchor.wordIndex
                )
                chapterIndex = anchor.chapterIndex
            }
        }
    }

    /// Land the cursor at an anchor. Mirrors `apply(_ jump: NoteJump, in:)`,
    /// except that an anchor addressing the HEAD of a section lands on that
    /// section's heading word so the title block ignites — arriving at a
    /// heading should look like arriving at a heading, not like arriving at
    /// the first word of a paragraph.
    func applyLink(_ landing: PendingLinkLanding, in column: ChapterLayout) {
        guard column.wordCount > 0 else { return }
        let global: Int
        if landing.wordIndex == 0,
           let heading = column.words.firstIndex(where: {
               $0.sectionIndex == landing.sectionIndex && $0.isHeading
           }) {
            global = heading
        } else {
            let sectionStart = column.words.firstIndex {
                $0.sectionIndex == landing.sectionIndex && !$0.isHeading
            } ?? 0
            global = min(max(sectionStart + landing.wordIndex, 0), column.wordCount - 1)
        }
        withAnimation(reduceMotion ? nil : ReadingMotion.cursor) {
            cursor = min(max(global, 0), column.wordCount - 1)
        }
        scrollToCursor(column, animated: !reduceMotion)
        persistPosition()
    }

    func applyLink(_ anchor: BookAnchor, in column: ChapterLayout) {
        applyLink(
            PendingLinkLanding(
                chapterIndex: anchor.chapterIndex,
                sectionIndex: anchor.sectionIndex,
                wordIndex: anchor.wordIndex
            ),
            in: column
        )
    }
}

// MARK: - Resume (ticket 16: "Continue where you left off?" prompt)

extension ReadingView {
    /// A resume landing waiting for its chapter's layout to land (mirrors
    /// `NoteJump`, kept as a separate flag so the two jump-back features can
    /// never clobber each other's in-flight target). Unlike `NoteJump`,
    /// `wordIndex` is already a full COLUMN word index — `ReadingPosition`
    /// stores it that way (see `persistPosition()`), so no section-relative
    /// resolution is needed the way `apply(_:in:)` does for notes.
    struct PendingResumeLanding: Equatable {
        let chapterIndex: Int
        let wordIndex: Int
    }

    /// Held until the target chapter has actually rendered, per the ticket
    /// ("shown over the reading view after the chapter renders").
    @ViewBuilder
    var resumeOverlay: some View {
        if let resumePrompt, displayedLayout != nil {
            ResumeModal(
                prompt: resumePrompt,
                onContinue: { acceptResume(resumePrompt) },
                onDecline: declineResume
            )
            .transition(.opacity)
        }
    }

    /// Lands the cursor at a saved position, paused, animated — safe to
    /// call whether or not that chapter's layout has landed yet (if not,
    /// `present(_:)` finishes the job via `pendingResumeJump`).
    func landResume(_ target: PendingResumeLanding) {
        if target.chapterIndex == chapterIndex, let column = displayedLayout {
            applyResume(target.wordIndex, in: column)
        } else {
            pendingResumeJump = target
            chapterIndex = target.chapterIndex
        }
    }

    /// Lands the cursor on a saved COLUMN word index, nudged off a heading
    /// stop if it happens to sit exactly on one (ticket 17's synthetic
    /// heading words share the persisted index space — a restored cursor
    /// resting on one would skip straight to the "ignited" title treatment
    /// instead of the plain word-sweep landing "continue" promises).
    func applyResume(_ wordIndex: Int, in column: ChapterLayout) {
        guard column.wordCount > 0 else { return }
        let clamped = min(max(wordIndex, 0), column.wordCount - 1)
        withAnimation(reduceMotion ? nil : ReadingMotion.cursor) {
            cursor = nudgedAwayFromHeading(clamped, in: column)
        }
        scrollToCursor(column, animated: !reduceMotion)
        persistPosition()
    }

    /// A restored cursor must never rest ON a heading's synthetic word (see
    /// `applyResume`). Walks forward to the next body word; if the saved
    /// index trails off the chapter's end, walks back instead.
    func nudgedAwayFromHeading(_ index: Int, in column: ChapterLayout) -> Int {
        guard column.wordCount > 0 else { return 0 }
        var i = min(max(index, 0), column.wordCount - 1)
        while i < column.wordCount, column.words[i].isHeading { i += 1 }
        if i >= column.wordCount {
            i = min(max(index, 0), column.wordCount - 1)
            while i > 0, column.words[i].isHeading { i -= 1 }
        }
        return i
    }

    /// True while the reader is still within the "basically nothing" zone
    /// the decline gate (`suppressPersistUntilRead`) watches — the same
    /// trivial test `restore()` uses (chapter 0, fewer than
    /// `ResumeTunables.trivialWordThreshold` BODY words in), but read off
    /// the real, already-rendered layout: unlike `restore()`'s pre-layout
    /// estimate (which may describe a chapter that isn't even on screen),
    /// the declined chapter is always the one actually displayed, so the
    /// exact count — headings excluded — is free.
    func withinDeclineGate() -> Bool {
        guard chapterIndex == 0 else { return false }
        guard let column = displayedLayout else { return true }
        let upper = min(max(cursor, 0), column.wordCount)
        let before = column.words[0..<upper].reduce(into: 0) { count, word in
            if !word.isHeading { count += 1 }
        }
        return before < ResumeTunables.trivialWordThreshold
    }

    func acceptResume(_ prompt: ResumePrompt) {
        isPlaying = false
        // Ticket 19: accepting "Continue where you left off" is a jump away
        // from the chapter top — leave a checkpoint there too.
        dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
        resumeGate = true
        landResume(PendingResumeLanding(
            chapterIndex: prompt.chapterIndex, wordIndex: prompt.wordIndex
        ))
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.18)) {
            resumePrompt = nil
        }
    }

    /// Leaves the cursor exactly where `present(_:)` already put it — the
    /// natural top, no centering — and gates persistence until the reader
    /// genuinely resumes reading (see `withinDeclineGate()`).
    func declineResume() {
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.18)) {
            resumePrompt = nil
        }
        resumeGate = true
        suppressPersistUntilRead = true
    }
}

// MARK: - Checkpoints (ticket 19: low-friction back-navigation)
//
// The stack itself (`CheckpointStack`, `Checkpoint`, `CheckpointTunables`)
// lives in `Checkpoints.swift` — a plain, previewable value type. This
// extension is the glue: where checkpoints get dropped (see the call sites
// spread through `playbackLoop`/`advance`/`togglePlay`/`jump(toWord:)`/
// `jump(to:)`/`acceptResume`/`.onChange(of: chapterIndex)` above) and how a
// jump lands.

extension ReadingView {
    /// Land the cursor on a checkpoint's word, nudged off a heading stop
    /// exactly like a resume landing (`applyResume`) — a checkpoint must
    /// never rest ON a synthetic heading word. Animated scroll + paused
    /// cursor, matching ticket 16's landing feel exactly.
    func landCheckpoint(_ wordIndex: Int, in column: ChapterLayout) {
        guard column.wordCount > 0 else { return }
        let clamped = min(max(wordIndex, 0), column.wordCount - 1)
        withAnimation(reduceMotion ? nil : ReadingMotion.cursor) {
            cursor = nudgedAwayFromHeading(clamped, in: column)
        }
        scrollToCursor(column, animated: !reduceMotion)
        persistPosition()
    }

    /// LEFT ARROW / the Back control, tier one (ticket 42): while paused
    /// mid-sentence, the first press snaps to the start of the washed
    /// sentence; every later press walks the checkpoint stack exactly as
    /// before. This REVERSES ticket 19, which rejected tiering on the ground
    /// that it asks the reader to track which tier the next press lands on —
    /// "a mental model the zero-chrome page shouldn't require". What changed
    /// is that the tier is now drawn: the wash IS the preview of tier one, so
    /// the press has a visible target rather than a remembered rule. And when
    /// there is no sentence to back into, `pausedSentenceStart` is nil and the
    /// press falls straight through, so the tier is not "the first press" but
    /// "the press the wash promised".
    func stepBack() {
        if let start = pausedSentenceStart, let column = displayedLayout {
            landSentenceStart(start, in: column)
            return
        }
        jumpBack()
    }

    /// Whether Left Arrow / Back has anywhere to go — either tier. Without the
    /// first term the control is dead (dimmed, disabled) at the start of every
    /// session, which is exactly when a reader is most likely to try it.
    var canStepBack: Bool {
        pausedSentenceStart != nil || checkpoints.canGoBack
    }

    /// Tier one's landing. Reuses `landCheckpoint`'s body — clamp, animate,
    /// nudge off headings, scroll, persist — but drops NO checkpoint and fires
    /// no pulse: the move is a few words inside a region the reader is already
    /// looking at, so the cursor visibly sliding to the start of the wash is
    /// the whole feedback, and pushing it on the stack would bury the real
    /// anchors ticket 19 exists to keep. Lands PAUSED, like every other landing
    /// in the app — the reader presses Space to read the sentence again.
    ///
    /// `heldBoundary` is cleared because the cursor has left the boundary word
    /// that was holding; resuming re-reaches it and the HOLD re-engages
    /// naturally in `playbackLoop`.
    private func landSentenceStart(_ wordIndex: Int, in column: ChapterLayout) {
        heldBoundary = nil
        landCheckpoint(wordIndex, in: column)
    }

    /// Tier two: walk to the most recent checkpoint, landing paused. Repeated
    /// calls keep consuming the stack — a paragraph back, then a section, then
    /// a chapter, without hunting.
    func jumpBack() {
        guard checkpoints.canGoBack else { return }
        let current = Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor)
        guard let target = checkpoints.goBack(from: current) else { return }
        performCheckpointJump(target)
    }

    /// RIGHT ARROW / the Forward control — optional per the ticket, shipped
    /// because it was trivial once the stack tracks a forward trail:
    /// retrace one Back step.
    func jumpForward() {
        guard checkpoints.canGoForward else { return }
        let current = Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor)
        guard let target = checkpoints.goForward(from: current) else { return }
        performCheckpointJump(target)
    }

    private func performCheckpointJump(_ target: Checkpoint) {
        isPlaying = false
        heldBoundary = nil
        flashCheckpointPulse()
        if target.chapterIndex == chapterIndex, let column = displayedLayout {
            landCheckpoint(target.wordIndex, in: column)
        } else {
            // Cross-chapter jump: mirrors `landResume`'s two-phase pattern —
            // `present(_:)` finishes the job once the target chapter's
            // layout lands.
            pendingCheckpointJump = target
            chapterIndex = target.chapterIndex
        }
    }

    /// Record a natural anchor (see the call sites throughout this file for
    /// what counts — structural boundary crossings during playback, pause,
    /// a HOLD engaging, a scrub, a note/resume jump, or an organic chapter
    /// switch).
    func dropCheckpoint(_ checkpoint: Checkpoint) {
        checkpoints.drop(checkpoint)
    }

    /// Called from `advance()` right after the cursor lands on `index`
    /// during normal playback: if the word it left behind closed a
    /// paragraph, section or chapter — or WAS a heading — then `index` is
    /// the first word of the next unit and worth remembering. Never
    /// checkpoints ON a heading itself (mirrors `nudgedAwayFromHeading`):
    /// the word right after a heading already gets the anchor once the
    /// cursor reaches it.
    func maybeCheckpointBoundaryCrossing(at index: Int, in column: ChapterLayout) {
        guard index > 0, column.words.indices.contains(index - 1),
              !column.words[index].isHeading else { return }
        let prev = column.words[index - 1]
        let closedAUnit: Bool
        switch prev.pacing.boundary {
        case .paragraphEnd, .sectionEnd, .chapterEnd: closedAUnit = true
        default: closedAUnit = prev.isHeading
        }
        guard closedAUnit else { return }
        dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: index))
    }

    /// A brief amber pulse on the Back control the instant a jump lands —
    /// the only feedback beyond the animated scroll itself (ticket 16's
    /// no-modal, no-banner language: motion + a quiet flash IS the signal).
    func flashCheckpointPulse() {
        checkpointPulse = false
        withAnimation(.easeOut(duration: 0.05)) { checkpointPulse = true }
        withAnimation(.easeOut(duration: 0.6).delay(0.05)) { checkpointPulse = false }
    }
}

// MARK: - Retention (ticket 09: section-end check-ins, graded by Claude)
//
// The state machine + grading call live in `RetentionController.swift`, the
// card in `RetentionModal.swift`. This extension is the glue: the trigger
// policy that decides whether a HOLD becomes a check-in at all, and the two
// exit paths. The one invariant everything here protects: the modal NEVER
// touches `heldBoundary`, `cursor` or the scroll — playback is already
// paused when it appears, and `playbackLoop`'s held-boundary step-past is
// the single mechanism that carries the reader onward afterwards.

extension ReadingView {
    @ViewBuilder
    var retentionOverlay: some View {
        if let retention {
            RetentionModal(
                controller: retention,
                onClose: { closeRetention(resume: false) },
                onKeepReading: { closeRetention(resume: true) }
            )
            .transition(.opacity)
        }
    }

    /// Trigger policy, checked the instant a HOLD engages. ALL must pass —
    /// any miss means the plain hold surfaces exactly as before (no modal,
    /// no logging, nothing):
    ///  1. the boundary is a section or chapter end (heading holds and
    ///     future boundary classes never prompt),
    ///  2. a real book is open (never the sample chapter),
    ///  3. Claude is reachable on this platform (iPad / missing CLI → never
    ///     even ask the question we couldn't grade),
    ///  4. the finished section is substantial enough to carry a key idea
    ///     (`RetentionTunables.minSectionWords`),
    ///  5. this (chapter, section) hasn't already been graded, while
    ///     `RetentionTunables.promptOncePerSection` holds.
    private func maybePresentRetention(_ word: LayoutWord) {
        guard word.pacing.boundary == .sectionEnd
            || word.pacing.boundary == .chapterEnd else { return }
        guard let book, ClaudeService.shared.isAvailable else { return }
        let sectionIndex = word.sectionIndex
        guard let src = source(at: chapterIndex),
              src.sections.indices.contains(sectionIndex) else { return }
        let sectionWords = src.sections[sectionIndex].wordCount
        guard sectionWords >= RetentionTunables.minSectionWords else { return }
        if RetentionTunables.promptOncePerSection,
           book.retentionResults.contains(where: {
               $0.chapterIndex == chapterIndex && $0.sectionIndex == sectionIndex
           }) {
            return
        }

        // Context centered on the section's MIDPOINT (word-index is
        // section-relative), so the ±radius excerpt covers as much of the
        // just-finished section as possible; the wiki file inventory carries
        // the rest. Deliberately NOT gated on the chapter's wiki being
        // complete — ContextAssembler already tells Claude what grounding
        // exists, and the grader role says to judge against whatever it has.
        let context = ContextAssembler.assemble(
            book: book,
            chapterIndex: chapterIndex,
            sectionIndex: sectionIndex,
            wordIndex: sectionWords / 2,
            role: RetentionController.graderRole
        )
        let controller = RetentionController(
            book: book,
            chapterIndex: chapterIndex,
            sectionIndex: sectionIndex,
            isChapterEnd: word.pacing.boundary == .chapterEnd,
            context: context,
            modelContext: modelContext
        )
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.2)) {
            retention = controller
        }
    }

    /// Both exits leave `heldBoundary` set. resume=false (skip / Esc / scrim
    /// / "Stay here") just closes — paused on the boundary, the next play
    /// steps past like any nudged hold. resume=true ("Keep Reading") also
    /// restarts playback, mirroring `togglePlay`'s play branch (re-capture
    /// centering) so the viewport rides the cursor into the next section in
    /// one beat.
    private func closeRetention(resume: Bool) {
        retention?.cancel()
        withAnimation(reduceMotion ? .default : .smooth(duration: 0.18)) {
            retention = nil
        }
        guard resume else { return }
        isPlaying = true
        isCentering = true
        lastCenteredY = -1
        if let column = displayedLayout {
            centerOnCursor(column, force: true, animated: true)
        }
    }
}

// MARK: - Search (ticket 33: find in book)
//
// The corpus and the matching live in `BookSearch.swift`, the panel in
// `SearchPanel.swift`. This extension is the glue: the keys that open it, and
// the landing.
//
// The landing is deliberately not new machinery. A search hit is a
// (chapter, section, section-relative word) triple — the same anchor a note
// carries — so it lands the same way: cursor moved for real, paused, animated,
// viewport ridden, and a checkpoint dropped at the spot being left so LEFT
// ARROW walks the reader home. That last part is what makes search safe to use
// mid-chapter: ticket 19 already built the way back, and search just has to
// remember to use it.

extension ReadingView {
    /// A search landing waiting for its chapter's layout to land. Same shape
    /// as `NoteJump` because it is the same problem — kept as its own type so
    /// two in-flight jumps can never clobber each other (the rule ticket 16
    /// set and 19 followed).
    struct SearchLanding: Equatable {
        let chapterIndex: Int
        let sectionIndex: Int
        /// Word offset within the section, headings excluded.
        let wordIndex: Int
    }

    /// Also the iPad answer: there is no ⌘F on a touch keyboard, so Find sits
    /// in the toolbar beside the chapter, notes and history controls.
    /// Hoisted out of `body` for the reason `hiddenShortcuts` already documents:
    /// that expression sits at the type-checker's limit, and the two `if`
    /// branches here were enough to tip it past "unable to type-check in
    /// reasonable time". A named `ToolbarContent` costs nothing and type-checks
    /// on its own.
    @ToolbarContentBuilder
    var readerToolbar: some ToolbarContent {
        if shelving != .none {
            shelfControl
        }
        if book != nil {
            chapterMenu
            searchButton
            notesButton
            historyButton
        }
    }

    /// Leading slot, so it lands exactly where the back chevron it replaces
    /// would have — the reader's hand goes to the same corner either way.
    var shelfControl: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            PreviewShelfButton(
                phase: shelving,
                add: addToLibrary,
                back: { dismiss() }
            )
        }
    }

    /// Files the previewed book on the shelf, and starts everything the shelf
    /// starts for an import.
    ///
    /// Those three lanes were deliberately never started for the preview: they
    /// run for minutes and spend real model calls, and a file the reader shuts
    /// after two pages should cost none of it. This is the moment that stops
    /// being a gamble — so it is also the moment they belong, and starting them
    /// here keeps a kept preview indistinguishable from an imported book
    /// afterwards, which is the only outcome that leaves the rest of the app
    /// free to never know the difference.
    private func addToLibrary() {
        guard let book, book.isPreview else { return }
        book.isPreview = false
        // Its place in the shelf's ordering is *now*, not whenever preparation
        // happened to persist it — this is when the reader acquired it.
        book.addedAt = .now
        try? modelContext.save()
        shelvings += 1
        withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
            shelving = .confirming
        }
        WikiGenerator.shared.ensureWiki(for: book)
        SubjectClassifier.shared.ensureSubject(for: book)
        StructureRefiner.shared.ensureStructure(for: book)
    }

    /// A preview the reader left without keeping leaves nothing behind.
    ///
    /// Silent and unconfirmed on purpose: nothing was invested. They never
    /// filed it, and the file they opened is still sitting wherever it was —
    /// asking "are you sure?" would treat closing a preview as a loss, when it
    /// is the ordinary half of what a preview is for.
    private func discardPreviewIfUnkept() {
        guard let book, book.isPreview else { return }
        modelContext.delete(book)
        try? modelContext.save()
    }

    var searchButton: some ToolbarContent {
        ToolbarItem {
            Button(action: focusSearch) {
                Label("Find", systemImage: "magnifyingglass")
            }
            .help("Find in book (⌘F)")
        }
    }

    /// Every zero-size key binding, in one plane behind the page. Kept as a
    /// single `.background` rather than one per feature: `body` is already at
    /// the type-checker's limit, and a second one tipped it over (ticket 34).
    @ViewBuilder
    var hiddenShortcuts: some View {
        searchShortcuts
        copyShortcut
        paceShortcuts
        escapeShortcut
    }

    /// Zero-size key bindings behind the page. ⌘F is bound the way the arrow
    /// keys and Space already are — locally, on a button — and stays that way
    /// now that the menu bar exists: the menu's own ⌘F reaches the same
    /// `focusSearch`, and a duplicate binding is harmless where a *replaced*
    /// one would have to re-derive this gate.
    ///
    /// ⌘G / ⇧⌘G are here rather than in the menu because they are only ever
    /// meaningful with the panel open, and a permanently-greyed pair of Find
    /// Again items is worse than none.
    @ViewBuilder
    var searchShortcuts: some View {
        if book != nil {
            Button("Find in Book", action: focusSearch)
                .keyboardShortcut(modalCardsClosed
                    ? KeyboardShortcut("f", modifiers: .command) : nil)
                .opacity(0)
                .frame(width: 0, height: 0)
                .accessibilityHidden(true)

            Button("Find Next") { findAgain(1) }
                .keyboardShortcut(showSearch && modalCardsClosed
                    ? KeyboardShortcut("g", modifiers: .command) : nil)
                .opacity(0)
                .frame(width: 0, height: 0)
                .accessibilityHidden(true)

            Button("Find Previous") { findAgain(-1) }
                .keyboardShortcut(showSearch && modalCardsClosed
                    ? KeyboardShortcut("g", modifiers: [.command, .shift]) : nil)
                .opacity(0)
                .frame(width: 0, height: 0)
                .accessibilityHidden(true)
        }
    }

    /// Bare `−` and `=` for the reading pace.
    ///
    /// WPM is the variable this whole app is built around, and the only route
    /// to it was clicking a 40pt label and dragging a slider — a gesture you
    /// cannot make without stopping reading. The keys use the slider's own step
    /// so the two agree exactly, and `=` rather than `+` because `+` is Shift-`=`
    /// and a modifier has no business on a key you press while reading. (⌘+ and
    /// ⌘− belong to type size on the menu bar, which is the pairing every other
    /// Mac app uses.)
    @ViewBuilder
    var paceShortcuts: some View {
        Button("Read Slower") { adjustWPM(by: -PacingTunables.sliderStep) }
            .keyboardShortcut(plainKeysActive
                ? KeyboardShortcut("-", modifiers: []) : nil)
            .opacity(0)
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)

        Button("Read Faster") { adjustWPM(by: PacingTunables.sliderStep) }
            .keyboardShortcut(plainKeysActive
                ? KeyboardShortcut("=", modifiers: []) : nil)
            .opacity(0)
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
    }

    /// Escape, which used to close the search panel and nothing else.
    ///
    /// A live selection with its pill menu floating over the page could ONLY be
    /// dismissed by clicking empty space — which on a full column of prose can
    /// mean hunting for a gap. Escape is the key every Mac user already reaches
    /// for, and it now means the same thing here it means everywhere: put back
    /// the most recent layer, one press at a time.
    ///
    /// Order is innermost-outwards. The popovers are listed first for
    /// completeness rather than necessity — a popover is its own key window and
    /// AppKit dismisses it before this button ever sees the event — so in
    /// practice this reads as: selection, then search.
    @ViewBuilder
    var escapeShortcut: some View {
        Button("Dismiss", action: dismissTopmost)
            .keyboardShortcut(modalCardsClosed && hasDismissibleLayer
                ? KeyboardShortcut.cancelAction : nil)
            .opacity(0)
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
    }

    /// Stands down entirely while the record panel is open, because that panel
    /// binds its own `.cancelAction` on its close button (`DiscussionSidebar`)
    /// and two live Escape bindings in one window is a coin toss, not a
    /// feature. Search never collides the same way — the two panels share one
    /// slot and cannot both be open.
    ///
    /// The outermost layer it can put back is an unkept preview, and that is
    /// the one case where Escape leaves the reading view entirely. It has to
    /// be: a preview hides the back chevron and offers `+` in its place, so
    /// without this the only way out of a file the reader has decided against
    /// is closing the window. "Put back the most recent layer" simply reaches
    /// one layer further when the page itself is the provisional thing.
    var hasDismissibleLayer: Bool {
        guard !showRecord else { return false }
        return showPaceControls || showTypeControls || selection != nil
            || selectionMenuShown || showSearch || shelving == .offer
    }

    func dismissTopmost() {
        if showPaceControls || showTypeControls {
            showPaceControls = false
            showTypeControls = false
            return
        }
        if selection != nil || selectionMenuShown {
            clearSelection()
            return
        }
        if showSearch {
            closeSearch()
            return
        }
        // Last, and only while the book is still provisional. `onDisappear`
        // does the discarding, so leaving by Escape, by ⌘W, or by any future
        // route all clean up through one path.
        if shelving == .offer { dismiss() }
    }

    /// ⌘C on a live selection (ticket 34), bound the same local way ⌘F is —
    /// but with a caveat ⌘F did not have: macOS *already* owns ⌘C. Every
    /// SwiftUI app gets a standard Edit ▸ Copy item, and ours sits there
    /// permanently greyed out because nothing in the responder chain
    /// implements `copy:`. A disabled menu item declines the key equivalent
    /// and lets it fall through to the window, which is why this works — if
    /// that ever stops being true, the fix is the app's first `.commands`
    /// block replacing `CommandGroup(.pasteboard)`, not a bigger gate here.
    ///
    /// Unlike `searchShortcuts` this is NOT gated on `book != nil`: the
    /// no-book sample chapter has selectable prose, and nothing about copying
    /// it needs somewhere to persist.
    @ViewBuilder
    var copyShortcut: some View {
        Button("Copy", action: copySelection)
            .keyboardShortcut(plainKeysActive && selection != nil
                ? KeyboardShortcut("c", modifiers: .command) : nil)
            .opacity(0)
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
    }

    /// ⌘F on a closed panel opens it; on an open one it puts the caret back in
    /// the field, which is what a second ⌘F means everywhere else.
    func focusSearch() {
        guard book != nil else { return }
        if !showSearch {
            // Searching is not reading: like setting a selection (see
            // `onSelectionChanged`), it pauses the pacing rather than letting
            // the cursor walk on unattended while the reader looks elsewhere.
            isPlaying = false
            withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
                // One panel slot (ticket 41) — and it has to be enforced from
                // BOTH sides, or ⌘F with the record open puts two 330pt panels
                // in the column at once.
                showRecord = false
                showSearch = true
            }
        }
        searchFieldFocused = true
    }

    /// ⌘G / ⇧⌘G — walk the result list from the PAGE, without going back to
    /// the field. Unlike the panel's ↑/↓ (which only move the highlight, so the
    /// reader can look before they leap), Find Again lands: that is what the key
    /// means in every other Mac app, and a Find Again that only moved a
    /// selection in a list the reader isn't looking at would do nothing visible
    /// at all.
    ///
    /// The first press after a fresh query opens the SELECTED hit rather than
    /// the one after it — `landedHitID` is nil until something has actually been
    /// jumped to, so there is no "current match" to step past yet. Clamping at
    /// the ends (rather than wrapping) means the last press is a no-op instead
    /// of a silent teleport back to the top of the book.
    func findAgain(_ delta: Int) {
        guard showSearch, !search.results.hits.isEmpty else { return }
        if search.landedHitID != nil {
            let before = search.selectedHitIndex
            search.moveSelection(by: delta)
            guard search.selectedHitIndex != before else { return }
        }
        guard let hit = search.selectedHit else { return }
        jump(to: hit)
    }

    /// Closing leaves the cursor exactly where the last landing put it — the
    /// reader went there on purpose. Only the wash goes away.
    func closeSearch() {
        searchFieldFocused = false
        withAnimation(reduceMotion ? .default : ReadingMotion.controls) {
            showSearch = false
        }
    }

    /// Ride to a match: same chapter lands immediately, another chapter
    /// switches and completes in `present(_:)` once its layout arrives.
    func jump(to hit: SearchHit) {
        guard book != nil else { return }
        search.landedHitID = hit.id
        // Ticket 19: the spot being left is worth remembering — this is the
        // "checkpoint home" half of the decision, and without it search would
        // be a one-way door.
        dropCheckpoint(Checkpoint(chapterIndex: chapterIndex, wordIndex: cursor))
        isPlaying = false
        heldBoundary = nil
        let landing = SearchLanding(
            chapterIndex: hit.chapterIndex,
            sectionIndex: hit.sectionIndex,
            wordIndex: hit.wordIndex
        )
        if hit.chapterIndex == chapterIndex, let column = displayedLayout {
            applySearch(landing, in: column)
        } else {
            pendingSearchJump = landing
            chapterIndex = hit.chapterIndex
        }
    }

    /// Resolve the hit's SECTION-relative word into a COLUMN index and land on
    /// it — the same two-line resolution `apply(_ jump:in:)` does for notes,
    /// for the same reason (see the index-space note in `BookSearch.swift`).
    ///
    /// A heading hit arrives as `wordIndex: 0`, so it lands on the section's
    /// first body word rather than on ticket 17's synthetic heading word: every
    /// other landing in this app steps off headings deliberately
    /// (`nudgedAwayFromHeading`), and the title stays in view above anyway
    /// because the viewport rides to 30% from the top.
    func applySearch(_ landing: SearchLanding, in column: ChapterLayout) {
        guard column.wordCount > 0 else { return }
        let sectionStart = column.words.firstIndex {
            $0.sectionIndex == landing.sectionIndex && !$0.isHeading
        } ?? 0
        let global = min(max(sectionStart + landing.wordIndex, 0), column.wordCount - 1)
        withAnimation(reduceMotion ? nil : ReadingMotion.cursor) {
            cursor = nudgedAwayFromHeading(global, in: column)
        }
        scrollToCursor(column, animated: !reduceMotion)
        persistPosition()
    }

    /// Cheap fingerprint of what the page's match wash depends on. Keyed on
    /// the controller's result GENERATION rather than on the query string:
    /// keying on the query would re-evaluate this whole body on every
    /// keystroke, and tickets 21/22 are the record of what that costs here.
    struct SearchHighlightKey: Equatable {
        let chapterID: String?
        let generation: Int
        let open: Bool
    }

    var searchHighlightKey: SearchHighlightKey {
        SearchHighlightKey(
            chapterID: displayedLayout?.chapterID,
            generation: search.generation,
            open: showSearch
        )
    }

    /// One scan for section start offsets, then O(1) per hit — the same shape
    /// as `recomputeNoteRanges`, and off the render path for the same reason.
    func recomputeSearchRanges() {
        guard showSearch, let column = displayedLayout else {
            searchRanges = []
            return
        }
        var sectionStart: [Int: Int] = [:]
        for (i, word) in column.words.enumerated()
        where !word.isHeading && sectionStart[word.sectionIndex] == nil {
            sectionStart[word.sectionIndex] = i
        }
        searchRanges = search.hits(inChapter: chapterIndex).compactMap { hit in
            guard let start = sectionStart[hit.sectionIndex] else { return nil }
            let lo = start + max(hit.wordIndex, 0)
            guard lo < column.wordCount else { return nil }
            let hi = min(lo + max(hit.wordLength, 1), column.wordCount)
            return lo..<hi
        }
    }
}

private extension Comparable {
    func clamped(to range: ClosedRange<Self>) -> Self {
        min(max(self, range.lowerBound), range.upperBound)
    }
}

#Preview {
    ReadingView()
}
