import Foundation
import SwiftData
import SwiftUI

// BookPreparer — ticket 27.
//
// Before this, import returned the moment the book was persisted and every
// expensive thing the reading surface needs was deferred to the moment the
// view appeared: the bionic build, the CoreText column layout, the word
// features. Worse, none of it could even *start* until `.onGeometryChange`
// delivered a viewport, so the reader stared at a chapter title on blank paper
// while the work they were waiting for had not begun.
//
// This moves that work in front of the reader instead of behind a blank page.
// It does NOT remove the wait — it relocates it to a moment that can honestly
// show progress, and ticket 28 is what makes that moment feel like something.
//
// Readiness bar (charted): chapter 1 fully laid out, chapter 2's bionic build
// warm. Chapter 2's build is run CONCURRENTLY with chapter 1's layout rather
// than after it — they share no inputs, so honouring the bar costs
// max(layout₁, build₂) instead of the sum.
//
// The two caches this warms (`ChapterBuilder`, `ChapterLayoutEngine`) are
// in-memory singletons, so warmth survives to the reading view within a launch
// but not across relaunch. That is accepted rather than fixed: import→read is
// one session in practice, and the relaunch case is covered instead by
// `warmHero`, which re-warms the continue-reading book when the shelf appears.

/// One named phase of getting a book ready to read.
///
/// The charted scope listed a separate `WordFeatureStore` warm before
/// typesetting. It is not here, and deliberately: ticket 25 landed
/// meaning-weighted emphasis, so `Bionic.wordEmphases` now pulls per-word features
/// during the bionic build itself. A preceding warm pass would walk every
/// token of the chapter a second time to fill a cache the very next stage
/// fills anyway — a stage that exists only to pad the bar. `typesetting`
/// covers snapshot → features → build → layout.
enum PreparationStage: String, CaseIterable, Sendable {
    case reading      // PDF text extraction
    case structuring  // chapters, sections, typed content blocks
    case cover        // page-1 cover gate
    case saving       // main-actor SwiftData persist
    case typesetting  // bionic build (features included) + CoreText layout

    /// Fallback share of the bar, used only until this machine has measured
    /// the real thing once. Deliberately rough — see `StageWeights`.
    var nominalWeight: Double {
        switch self {
        case .reading: 0.30
        case .structuring: 0.22
        case .cover: 0.06
        case .saving: 0.12
        case .typesetting: 0.30
        }
    }

    /// What the reader is told is happening (ticket 28).
    ///
    /// Present participle, one line per stage, naming the *real* work. The
    /// register is deliberately neither Claude Code's rotating verbs nor Notion
    /// AI's single calm line: the stages here are genuinely distinct and
    /// naming them honestly is most of the win. Nothing rotates on a timer,
    /// because a verb that changes while the work does not is the same lie as a
    /// fake progress bar, just prettier.
    func caption(for format: ImportFormat) -> String {
        switch self {
        case .reading:
            switch format {
            case .markdown: "Reading the Markdown"
            case .html: "Fetching the chapters"
            case .pdf: "Reading the pages"
            }
        case .structuring:
            format == .pdf ? "Finding the chapters" : "Placing the chapters"
        case .cover:
            format == .pdf ? "Looking at the cover" : "Setting up the cover"
        case .saving: "Putting it on the shelf"
        case .typesetting: "Setting the type"
        }
    }

    var symbol: String {
        switch self {
        case .reading: "doc.text"
        case .structuring: "list.bullet.indent"
        case .cover: "photo"
        case .saving: "tray.and.arrow.down"
        case .typesetting: "textformat"
        }
    }
}

/// Progress for one book being prepared.
struct PreparationProgress: Equatable, Sendable {
    enum Phase: Equatable, Sendable {
        case preparing
        case ready
        case failed(String)
    }

    var stage: PreparationStage
    var phase: Phase
    /// 0…1, weighted by measured stage durations where available.
    var fraction: Double

    var isFinished: Bool { phase != .preparing }
}

/// Measured stage durations, kept across launches so the progress bar is
/// weighted by what stages *actually* cost on this machine and this library
/// rather than by stage count.
///
/// Ticket 28 asked for exactly this: a six-stage bar that advances in equal
/// sixths lies, because extraction of a 227K-word book dwarfs the cover gate.
/// Weights are a rolling average so one weird PDF can't distort the bar
/// permanently.
enum StageWeights {
    private static let keyPrefix = "PreparationStageDurations"
    private static let legacyKey = "PreparationStageDurations"
    /// Weight of the newest sample in the rolling average.
    private static let smoothing = 0.35

    static func record(_ durations: [PreparationStage: TimeInterval], for format: ImportFormat) {
        var stored = raw(for: format)
        for (stage, seconds) in durations where seconds > 0 {
            let previous = stored[stage.rawValue]
            stored[stage.rawValue] = previous.map {
                $0 * (1 - smoothing) + seconds * smoothing
            } ?? seconds
        }
        UserDefaults.standard.set(stored, forKey: key(for: format))
    }

    /// Normalised share of the bar per stage.
    static func shares(for format: ImportFormat) -> [PreparationStage: Double] {
        let measured = raw(for: format)
        guard !measured.isEmpty else {
            return Dictionary(
                uniqueKeysWithValues: PreparationStage.allCases.map { ($0, $0.nominalWeight) }
            )
        }
        // A stage never measured on this machine falls back to its nominal
        // weight scaled into the measured total, so a partial history still
        // produces a sane bar.
        let measuredTotal = measured.values.reduce(0, +)
        var weights: [PreparationStage: Double] = [:]
        for stage in PreparationStage.allCases {
            weights[stage] = measured[stage.rawValue] ?? (stage.nominalWeight * measuredTotal)
        }
        let total = weights.values.reduce(0, +)
        guard total > 0 else { return weights }
        return weights.mapValues { $0 / total }
    }

    /// Fraction complete once every stage strictly before `stage` is done.
    static func fraction(before stage: PreparationStage, for format: ImportFormat) -> Double {
        let shares = shares(for: format)
        var sum = 0.0
        for candidate in PreparationStage.allCases {
            if candidate == stage { break }
            sum += shares[candidate] ?? 0
        }
        return min(max(sum, 0), 1)
    }

    private static func key(for format: ImportFormat) -> String {
        "\(keyPrefix).\(format.rawValue)"
    }

    private static func raw(for format: ImportFormat) -> [String: Double] {
        if let stored = UserDefaults.standard.dictionary(forKey: key(for: format)) as? [String: Double] {
            return stored
        }
        // Preserve the existing PDF calibration once, then keep every format
        // separate. A 40ms Markdown run must never teach a PDF bar that page
        // extraction is cheap.
        guard format == .pdf else { return [:] }
        return UserDefaults.standard.dictionary(forKey: legacyKey) as? [String: Double] ?? [:]
    }
}

@MainActor
@Observable
final class BookPreparer {
    static let shared = BookPreparer()

    /// One entry per book currently being prepared. Imports normally happen
    /// one at a time, but nothing stops a second, so this is a collection.
    private(set) var active: [Preparation] = []

    struct Preparation: Identifiable, Equatable {
        let id: UUID
        let format: ImportFormat
        /// Best title we have. The filename until `.saving`, the real title after.
        var title: String
        var progress: PreparationProgress
        /// Set once the book exists; nil during extraction.
        var bookID: PersistentIdentifier?
    }

    private var tasks: [UUID: Task<Void, Never>] = [:]
    /// The extraction half, held separately from the warm half above.
    ///
    /// These two are genuinely different tasks with different lifetimes — the
    /// import task ends at persist, the warm task starts there — and the reader
    /// can ask to stop during either. Keeping one handle per phase is what lets
    /// `stop(id:)` cancel whichever is running without guessing which that is.
    private var importTasks: [UUID: Task<Void, Error>] = [:]
    /// Where the import task leaves the book it made, for the caller to pick up
    /// on the far side of `await`. A `Task<Book, …>` would say this more
    /// directly, but `Book` is a SwiftData model and not `Sendable`; the handoff
    /// happens entirely on the main actor, so a dictionary on the main actor is
    /// the honest way to express it.
    private var imported: [UUID: Book] = [:]
    /// HTML index imports persist several normal shelf books at once. Kept
    /// separately from the single-book handoff above so the existing PDF and
    /// Markdown API remains exactly source-compatible.
    private var importedBatches: [UUID: [Book]] = [:]
    private var startedAt: [UUID: Date] = [:]
    private var stageStartedAt: [UUID: Date] = [:]
    private var measured: [UUID: [PreparationStage: TimeInterval]] = [:]

    // MARK: Import

    /// Import a supported source and prepare it far enough to open instantly. Returns the
    /// book once it is persisted — which is BEFORE the warm stages finish, so
    /// the caller can start wiki generation without waiting on typesetting.
    ///
    /// `asPreview` changes exactly one thing: the persisted book is flagged
    /// `isPreview`, so it never reaches the shelf. Preparation itself is
    /// identical — a previewed book is read at full quality or the preview is
    /// worthless as a way to decide about it — which is why this is a flag on
    /// the existing path rather than a second, thinner one.
    @discardableResult
    func importAndPrepare(
        url: URL, asPreview: Bool = false, into context: ModelContext
    ) async -> Result<Book, Error> {
        let id = UUID()
        let format = ImportFormat.forURL(url) ?? .pdf
        // Animated so the card's insert/remove transitions have a context —
        // without one it pops in and out, which undercuts a surface whose
        // whole job is to make a wait feel considered.
        withAnimation(.smooth(duration: 0.35)) {
            active.append(Preparation(
            id: id,
            format: format,
            title: url.deletingPathExtension().lastPathComponent,
            progress: PreparationProgress(stage: .reading, phase: .preparing, fraction: 0)
            ))
        }
        startedAt[id] = .now
        stageStartedAt[id] = .now
        measured[id] = [:]

        // The extraction runs inside a task whose handle is stored BEFORE the
        // first `await`, and that ordering is the whole point.
        //
        // Until this ticket the only handle kept here was the warm task, which
        // is not created until after persist — so `dismiss(id:)` and
        // `cancel(bookID:)` had nothing to cancel during the stage that
        // actually takes the time. Cancelling a 500-page extraction cancelled
        // literally nothing, which is why the card offered no way to ask.
        //
        // What cancellation reaches is worth stating plainly rather than
        // overselling: `PDFImporter` does its heavy work in a `Task.detached`,
        // and a detached task does not inherit cancellation, so the extraction
        // already under way runs to its end on its own thread. What stops is
        // everything after it — the `Task.checkCancellation()` checkpoints in
        // `importPDF` fire before the book is inserted, so nothing is persisted
        // and no warm work begins. From the reader's side the card leaves at
        // once and no half-book appears on the shelf, which is what they asked
        // for; the background thread finishing its read is invisible.
        let work = Task { @MainActor in
            let book = try await importBook(
                format: format, at: url, asPreview: asPreview, into: context
            ) { stage in
                Task { @MainActor in self.enter(stage, for: id) }
            }
            self.imported[id] = book
        }
        importTasks[id] = work

        do {
            try await work.value
            importTasks[id] = nil
            guard let book = imported.removeValue(forKey: id) else {
                throw CancellationError()
            }
            update(id) {
                $0.title = book.title
                $0.bookID = book.persistentModelID
            }
            // Warm stages run detached so the caller (and wiki generation) is
            // not blocked on typesetting.
            let task = Task { @MainActor [weak self] in
                guard let self else { return }
                await self.warm(book: book, id: id)
            }
            tasks[id] = task
            return .success(book)
        } catch is CancellationError {
            finish(id, phase: .failed("Cancelled"))
            return .failure(CancellationError())
        } catch {
            finish(id, phase: .failed(error.localizedDescription))
            return .failure(error)
        }
    }

    /// The collection-shaped HTML sibling to `importAndPrepare`. It returns
    /// every persisted volume so the URL-entry surface can start wiki/subject
    /// work for each one; the existing single-book API remains for file import.
    @discardableResult
    func importHTMLAndPrepare(
        url: URL,
        parentCollection: LibraryCollection? = nil,
        asPreview: Bool = false,
        into context: ModelContext
    ) async -> Result<[Book], Error> {
        let id = UUID()
        withAnimation(.smooth(duration: 0.35)) {
            active.append(Preparation(
                id: id,
                format: .html,
                title: url.host ?? url.deletingPathExtension().lastPathComponent,
                progress: PreparationProgress(stage: .reading, phase: .preparing, fraction: 0)
            ))
        }
        startedAt[id] = .now
        stageStartedAt[id] = .now
        measured[id] = [:]

        let work = Task { @MainActor in
            let books = try await HTMLImporter.importHTML(
                at: url,
                parentCollection: parentCollection,
                isPreview: asPreview,
                into: context
            ) { stage in
                Task { @MainActor in self.enter(stage, for: id) }
            }
            self.importedBatches[id] = books
        }
        importTasks[id] = work

        do {
            try await work.value
            importTasks[id] = nil
            guard let books = importedBatches.removeValue(forKey: id), !books.isEmpty else {
                throw CancellationError()
            }
            update(id) {
                $0.title = books.count == 1 ? books[0].title : "\(books.count) books readying"
                $0.bookID = books.first?.persistentModelID
            }
            let warmTask = Task { @MainActor [weak self] in
                guard let self else { return }
                // One source card represents a collection, so it holds until
                // every new volume is ready rather than claiming completion
                // after only the first shelf book has been prepared.
                self.enter(.typesetting, for: id)
                for book in books {
                    await self.warm(book: book, id: nil)
                    guard !Task.isCancelled else { return }
                }
                self.finish(id, phase: .ready)
            }
            tasks[id] = warmTask
            return .success(books)
        } catch is CancellationError {
            finish(id, phase: .failed("Cancelled"))
            return .failure(CancellationError())
        } catch {
            finish(id, phase: .failed(error.localizedDescription))
            return .failure(error)
        }
    }

    /// Stop preparing a book — a second import started, or it was deleted
    /// mid-prepare. Warm work is pure cache filling, so abandoning it is safe.
    func cancel(bookID: PersistentIdentifier) {
        for entry in active where entry.bookID == bookID {
            stop(id: entry.id)
            active.removeAll { $0.id == entry.id }
        }
    }

    /// Cancel whichever phase is running for `id` and forget its handles.
    /// Called from every exit — the reader's Cancel, a delete, and the normal
    /// finish — so no dictionary here can outlive the preparation it describes.
    private func stop(id: UUID) {
        importTasks[id]?.cancel()
        importTasks[id] = nil
        tasks[id]?.cancel()
        tasks[id] = nil
        imported[id] = nil
        importedBatches[id] = nil
    }

    func progress(for book: Book) -> PreparationProgress? {
        active.first { $0.bookID == book.persistentModelID }?.progress
    }

    /// The card's one button, whatever it currently says.
    ///
    /// "Dismiss" on a failed card and "Cancel" on a running one are the same
    /// request — *stop showing me this* — and they differ only in whether there
    /// is still work to call off. Keeping them one entry point means the card
    /// never has to reason about which verb maps to which teardown.
    func dismiss(id: UUID) {
        stop(id: id)
        withAnimation(.smooth(duration: 0.3)) {
            active.removeAll { $0.id == id }
        }
    }

    /// The only format branch in preparation. Both branches produce and
    /// persist through the same StructuredBook seam; all later warm/wiki/
    /// subject work is intentionally format-blind.
    private func importBook(
        format: ImportFormat,
        at url: URL,
        asPreview: Bool = false,
        into context: ModelContext,
        report: @escaping @Sendable (PreparationStage) -> Void
    ) async throws -> Book {
        switch format {
        case .pdf:
            try await PDFImporter.importPDF(
                at: url, into: context, isPreview: asPreview, report: report
            )
        case .markdown:
            try await MarkdownImporter.importMarkdown(
                at: url, into: context, isPreview: asPreview, report: report
            )
        case .html:
            // A site index can create several books, so it belongs to the
            // explicit batch API above rather than this single-book handoff.
            throw HTMLImportError.unsupportedHTML("Use the collection HTML import path")
        }
    }

    // MARK: Warming

    /// Bring the opening chapter all the way to a laid-out column, and the
    /// chapter after it to a warm bionic build.
    ///
    /// WHICH chapter paints first is not as obvious as it looks, and getting
    /// it wrong would make this whole ticket a wait for nothing.
    /// `ReadingView.chapterIndex` starts at **0** and only moves before the
    /// first layout request when `restore()` calls `landResume` — the shelf's
    /// Continue (`resumeAnswered`) or a finished book. Otherwise the view
    /// paints chapter 0 while the resume prompt is up, even for a book whose
    /// saved position is chapter 7.
    ///
    /// Rather than predict the reader's route from here, warm both ends: the
    /// saved chapter gets the full build + layout (it is the expensive one and
    /// the one Continue lands on), and chapter 0 gets a build when it differs.
    /// Chapter 0 is "Front Matter" in every real book the pipeline has seen —
    /// a few hundred words — so covering the other route is nearly free.
    private func warm(book: Book, id: UUID?) async {
        if let id { enter(.typesetting, for: id) }

        let opening = book.openingChapterIndex
        guard let first = ChapterSource.snapshot(book: book, chapterIndex: opening) else {
            if let id { finish(id, phase: .ready) }
            return
        }
        let second = ChapterSource.snapshot(book: book, chapterIndex: opening + 1)
        let front = opening == 0
            ? nil : ChapterSource.snapshot(book: book, chapterIndex: 0)

        // No remembered viewport yet (the first book on a fresh install), so
        // there is no honest layout to warm — a layout keyed on a guessed
        // width would miss the cache and the reader would have waited for
        // nothing. The *build* is still the expensive half, so do that.
        guard let spec = Self.canonicalSpec(for: book) else {
            _ = await ChapterBuilder.shared.built(
                for: first, size: Self.fontSize(for: book), scheme: .dark,
                mode: Self.mode(for: book)
            )
            if let id { finish(id, phase: .ready) }
            return
        }
        let scheme: ColorScheme = spec.dark ? .dark : .light

        let built = await ChapterBuilder.shared.built(
            for: first, size: spec.fontSize, scheme: scheme, mode: spec.mode
        )
        guard !Task.isCancelled else { return }

        // The opening chapter's layout, the next chapter's build, and front
        // matter are mutually independent — run them together so the
        // readiness bar costs the slowest, not the sum.
        async let layout: Void = {
            _ = await ChapterLayoutEngine.shared.layout(built, spec: spec)
        }()
        async let neighbor: Void = {
            guard let second else { return }
            await ChapterBuilder.shared.prefetch(
                second, size: spec.fontSize, scheme: scheme, mode: spec.mode
            )
        }()
        async let frontMatter: Void = {
            guard let front else { return }
            await ChapterBuilder.shared.prefetch(
                front, size: spec.fontSize, scheme: scheme, mode: spec.mode
            )
        }()
        _ = await (layout, neighbor, frontMatter)

        guard !Task.isCancelled else { return }
        if let id { finish(id, phase: .ready) }
    }

    /// Re-warm the book the shelf is about to offer as "continue reading".
    ///
    /// This is the relaunch answer: the in-memory caches are empty at launch,
    /// so without it the one book the reader almost certainly opens pays the
    /// full cold cost again. Silent — no progress is published, because
    /// nothing is blocked on it and a bar for work nobody asked for is noise.
    func warmHero(_ book: Book) {
        let key = book.persistentModelID
        guard heroWarmed != key else { return }
        heroWarmed = key
        Task { @MainActor [weak self] in
            await self?.warm(book: book, id: nil)
        }
    }

    private var heroWarmed: PersistentIdentifier?

    // MARK: Spec

    /// The size `ReadingView` will open this book at — literally the same
    /// call its `@State` seed makes, so a warm and the read that follows
    /// cannot disagree.
    static func fontSize(for book: Book) -> CGFloat {
        preset(for: book).renderedSize(ReadingTypeTunables.size(for: book))
    }

    /// The emphasis mode `ReadingView` will open this book in — same reasoning
    /// as `fontSize(for:)`, and now load-bearing in the same way: mode is part
    /// of both cache keys (ticket 29), so warming the wrong one warms nothing.
    static func mode(for book: Book) -> ReadingMode {
        preset(for: book).renderedMode(ReadingTypeTunables.mode(for: book))
    }

    static func preset(for book: Book) -> TypographyPreset {
        ReadingTypeTunables.typographyPreset(for: book)
    }

    /// The spec the reading view is going to ask for — or nil when we cannot
    /// know it yet.
    ///
    /// A warm keyed on a guessed width is worse than no warm, because the
    /// reader waits and then misses the cache anyway; so when the viewport has
    /// never been measured on this machine we decline to guess. Reading always
    /// forces dark (`ReadingView` sets `.preferredColorScheme(.dark)`), so the
    /// scheme is not a guess.
    static func canonicalSpec(for book: Book) -> ColumnLayoutSpec? {
        guard let pageWidth = ReadingViewportMemory.pageWidth else { return nil }
        return ColumnLayoutSpec(
            fontSize: fontSize(for: book), pageWidth: pageWidth, dark: true,
            mode: mode(for: book), typography: preset(for: book)
        )
    }

    // MARK: Progress bookkeeping

    private func enter(_ stage: PreparationStage, for id: UUID) {
        let now = Date.now
        if let previous = active.first(where: { $0.id == id })?.progress.stage,
           let started = stageStartedAt[id], previous != stage {
            measured[id, default: [:]][previous] = now.timeIntervalSince(started)
        }
        stageStartedAt[id] = now
        update(id) {
            $0.progress.stage = stage
            $0.progress.fraction = StageWeights.fraction(before: stage, for: $0.format)
        }
    }

    private func finish(_ id: UUID, phase: PreparationProgress.Phase) {
        if let started = stageStartedAt[id],
           let stage = active.first(where: { $0.id == id })?.progress.stage {
            measured[id, default: [:]][stage] = Date.now.timeIntervalSince(started)
        }
        if phase == .ready, let durations = measured[id],
           let format = active.first(where: { $0.id == id })?.format {
            StageWeights.record(durations, for: format)
        }
        update(id) {
            $0.progress.phase = phase
            $0.progress.fraction = phase == .ready ? 1 : $0.progress.fraction
        }
        importTasks[id] = nil
        tasks[id] = nil
        imported[id] = nil
        importedBatches[id] = nil
        startedAt[id] = nil
        stageStartedAt[id] = nil
        measured[id] = nil
        // Ticket 28: a finished preparation HOLDS for a beat instead of
        // vanishing. The map already recorded the complaint this answers — a
        // progress indicator that disappears silently reads as something going
        // wrong, not as something completing. The card spends `readyHold`
        // saying "Ready to read" with the book fully warm, which is the whole
        // "ready moment"; the shelf row it becomes is the payoff.
        //
        // Failures do NOT auto-clear: the reader has to see why, and the card
        // carries a Dismiss.
        if phase == .ready {
            Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(Self.readyHold))
                withAnimation(.smooth(duration: 0.4)) {
                    self?.active.removeAll { $0.id == id }
                }
            }
        }
    }

    /// How long the finished card lingers on "Ready to read".
    ///
    /// Long enough to register as an event, short enough that nobody waits on
    /// it — and it costs the reader nothing, because the book is already
    /// openable underneath.
    static let readyHold: TimeInterval = 1.1

    private func update(_ id: UUID, _ mutate: (inout Preparation) -> Void) {
        guard let index = active.firstIndex(where: { $0.id == id }) else { return }
        mutate(&active[index])
    }
}

// MARK: - Snapshotting a stored chapter

extension ChapterSource {
    /// Value snapshot of chapter `index` of a stored book (main thread; no
    /// text processing — splitting and attributing happen in ChapterBuilder).
    ///
    /// Shared by the reading view and `BookPreparer` so a pre-warm and the
    /// read that follows it produce byte-identical sources, and therefore the
    /// same cache key.
    @MainActor
    static func snapshot(book: Book, chapterIndex: Int) -> ChapterSource? {
        let chapters = book.chapters.sorted { $0.index < $1.index }
        guard chapters.indices.contains(chapterIndex) else { return nil }
        let chapter = chapters[chapterIndex]
        // Ticket 26: hand the book's text to the term weighting the first time
        // any of its chapters is snapshotted, so the weighting is in place
        // before the build that reads it. Only the *collection* happens here —
        // the ~400ms tokenizing pass is deferred to `BookTermWeights.weights`,
        // which runs on ChapterBuilder's detached executor. The autoclosure
        // means an already-registered book pays nothing at all.
        let bookID = "\(String(describing: book.persistentModelID))"
        BookTermWeights.shared.register(
            bookID: bookID, paragraphs: book.bodyParagraphs()
        )
        return ChapterSource(
            id: "\(String(describing: chapter.persistentModelID))",
            bookID: bookID,
            kicker: book.title,
            title: chapter.title,
            sections: chapter.sections
                .sorted { $0.index < $1.index }
                .map {
                    ChapterSource.Section(
                        title: $0.title, blocks: $0.blocks,
                        legacyTextIfNeeded: $0.text
                    )
                }
        )
    }
}

extension Book {
    /// Every prose paragraph in the book, as the corpus `BookTermWeights`
    /// measures term keyness against (ticket 26).
    ///
    /// Code blocks are excluded deliberately. A listing repeats its own
    /// identifiers far more often than prose repeats any word, so leaving them
    /// in would let a variable name outrank the chapter's subject — and code is
    /// never bionic-bolded anyway (see `Bionic.buildCodeLine`).
    @MainActor
    func bodyParagraphs() -> [String] {
        chapters.flatMap { chapter in
            chapter.sections.flatMap { section -> [String] in
                guard !section.blocks.isEmpty else {
                    return section.text.components(separatedBy: "\n\n")
                }
                return section.blocks
                    .filter { $0.kind != .code }
                    .flatMap { $0.items.map(\.text) }
            }
        }
    }
}

extension Book {
    /// Chapter the reader lands in when they choose Continue — the saved
    /// position, or 0 for a book never opened. The expensive one to warm.
    /// (See `BookPreparer.warm` for why chapter 0 is warmed too.)
    @MainActor
    var openingChapterIndex: Int {
        readingPosition?.chapterIndex ?? 0
    }
}
