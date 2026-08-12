import Foundation
import SwiftData

// Initial model stubs — fields will grow as the PDF pipeline (ticket 06) and
// later features firm up their needs.

@Model
final class Book {
    var title: String
    var author: String?
    var addedAt: Date
    var sourceFileName: String?
    /// Stable key for the book's on-disk wiki directory (assigned lazily so
    /// books imported before this field existed migrate cleanly).
    var wikiID: UUID?
    /// Ticket 24: PNG of the book's real cover, captured at import *only* when
    /// page 1 is confidently a designed cover (see `CoverExtraction`). Nil is
    /// the common case and not a failure — the shelf draws a subject cover
    /// instead. Import-time or never: the source PDF is unreachable afterwards
    /// (only `sourceFileName` is kept), so books imported before this field
    /// existed can never be back-filled without a re-import.
    @Attribute(.externalStorage) var coverImageData: Data?
    /// Ticket 24: `BookSubject.rawValue` — which icon the generated cover
    /// wears. Kept as a string so an unknown value from a future build
    /// degrades to `.general` instead of failing to decode.
    var subjectRaw: String?
    /// How `subjectRaw` was decided — see `SubjectClassifier`. `wiki` means
    /// Claude read the book's notes and it is never asked again.
    var subjectSource: String?
    /// When the ticket-32 LLM structure pass last re-typed this book's blocks,
    /// or nil if it never has. Optional so existing stores migrate; the pass
    /// runs once per book and this is what stops it re-running every launch.
    var structureRefinedAt: Date?
    /// True while the book is only being *previewed* — opened from Finder and
    /// read in full, but not yet on the shelf.
    ///
    /// A flag rather than a separate store, because a preview is a real book in
    /// every way that matters to reading: it wants the same chapters, the same
    /// warm typesetting, the same reading position. The only thing it lacks is
    /// the reader's decision to keep it, and that decision is one boolean and a
    /// `save()` away. Defaulted so existing stores migrate lightly.
    ///
    /// Everything that treats the library as the set of books the reader owns
    /// filters on this: the shelf's `@Query`, and the wiki/subject/structure
    /// lanes, which must not spend minutes of Claude on a file that may be shut
    /// in thirty seconds.
    var isPreview: Bool = false
    /// The collection that contains this book, if any. Nil is intentional: a
    /// book may live at the library root, and deleting a collection returns its
    /// books to that root rather than deleting reading history with the folder.
    var collection: LibraryCollection?
    @Relationship(deleteRule: .cascade, inverse: \Chapter.book)
    var chapters: [Chapter] = []
    @Relationship(deleteRule: .cascade, inverse: \ReadingPosition.book)
    var readingPosition: ReadingPosition?
    @Relationship(deleteRule: .cascade, inverse: \DiscussionThread.book)
    var threads: [DiscussionThread] = []
    @Relationship(deleteRule: .cascade, inverse: \Note.book)
    var notes: [Note] = []
    @Relationship(deleteRule: .cascade, inverse: \RetentionResult.book)
    var retentionResults: [RetentionResult] = []
    @Relationship(deleteRule: .cascade, inverse: \RetentionDraft.book)
    var retentionDrafts: [RetentionDraft] = []
    @Relationship(deleteRule: .cascade, inverse: \QuizAttempt.book)
    var quizAttempts: [QuizAttempt] = []

    /// Never nil at the call site — an unrecognised stored value reads as
    /// `.general`, whose plain book glyph is the honest answer anyway.
    var subject: BookSubject {
        subjectRaw.flatMap(BookSubject.init(rawValue:)) ?? .general
    }

    init(
        title: String,
        author: String? = nil,
        addedAt: Date = .now,
        sourceFileName: String? = nil,
        coverImageData: Data? = nil
    ) {
        self.title = title
        self.author = author
        self.addedAt = addedAt
        self.sourceFileName = sourceFileName
        self.coverImageData = coverImageData
    }

    /// Moves a book into a collection or to the library root (`nil`). Keeping
    /// this tiny operation on the leaf gives collection UI one honest write
    /// path instead of scattered relationship-array mutations.
    func move(to collection: LibraryCollection?) {
        self.collection = collection
    }
}

/// A folder-like composite in the library tree. It contains both leaf books
/// and other `LibraryCollection`s; its optional parent makes root collections
/// possible without inventing a hidden sentinel row.
@Model
final class LibraryCollection {
    var title: String
    var createdAt: Date
    /// Nil means this collection is at the library root.
    var parent: LibraryCollection?
    /// Containers are membership, not ownership. A collection deletion must
    /// never delete a nested collection; the UI reparents direct children to
    /// the deleted collection's parent, and this nullifying rule is the safe
    /// fallback for any deletion performed outside that UI.
    @Relationship(deleteRule: .nullify, inverse: \LibraryCollection.parent)
    var childCollections: [LibraryCollection] = []
    /// Books are leaves, not owned content. Removing or deleting this folder
    /// leaves the books in the root library with their history intact.
    @Relationship(deleteRule: .nullify, inverse: \Book.collection)
    var books: [Book] = []

    init(title: String, createdAt: Date = .now, parent: LibraryCollection? = nil) {
        self.title = title
        self.createdAt = createdAt
        self.parent = parent
    }

    /// The one collection move operation. A target of nil means "move to
    /// root". The destination may not be this collection or anything below
    /// it, preserving the forest invariant even when a UI offers a flat list
    /// of destinations.
    func move(to destination: LibraryCollection?) throws {
        guard canMove(to: destination) else { throw CollectionMoveError.cycle }
        parent = destination
    }

    /// Whether `destination` is a legal parent for this collection. Exposed so
    /// pickers can disable invalid destinations before a move is attempted.
    func canMove(to destination: LibraryCollection?) -> Bool {
        guard let destination else { return true }
        return !destination.hasAncestor(self)
    }

    /// Expresses nesting in terms of the same cycle-safe move operation.
    func add(_ child: LibraryCollection) throws {
        try child.move(to: self)
    }

    /// Keeps a book move symmetrical with a child-collection move while the
    /// book itself remains a leaf (and therefore cannot create a cycle).
    func add(_ book: Book) {
        book.move(to: self)
    }

    /// Walk only parent links: `childCollections` can be unloaded while a
    /// picker is open, but every candidate's parent chain is enough to decide
    /// whether it is a descendant. Repeating identities indicate corrupt
    /// legacy data; treat that as unsafe rather than looping forever.
    private func hasAncestor(_ candidate: LibraryCollection) -> Bool {
        var cursor: LibraryCollection? = self
        var visited = Set<ObjectIdentifier>()
        while let current = cursor {
            if current === candidate { return true }
            guard visited.insert(ObjectIdentifier(current)).inserted else { return true }
            cursor = current.parent
        }
        return false
    }
}

enum CollectionMoveError: LocalizedError {
    case cycle

    var errorDescription: String? {
        switch self {
        case .cycle: "A collection can’t contain itself or one of its descendants."
        }
    }
}

@Model
final class Chapter {
    var index: Int
    var title: String
    var book: Book?
    @Relationship(deleteRule: .cascade, inverse: \BookSection.chapter)
    var sections: [BookSection] = []

    init(index: Int, title: String) {
        self.index = index
        self.title = title
    }
}

// Named BookSection to avoid clashing with SwiftUI.Section.
//
// ticket 20 (extraction half): grew from a flat text blob into an ordered
// sequence of typed content blocks (paragraph/list/box/quote/code, plus
// placeholder caption/table cases) — see ContentBlock in PDFExtraction.swift
// for the taxonomy and detection heuristics. `text` stays as a computed,
// flattened join of `blocks` so existing consumers (ChapterBuilder's bionic
// paragraph split, ContextAssembler's word-index excerpting, the in-flight
// reading-view rework) keep compiling and rendering unchanged until the
// rendering half of ticket 20 lands and switches them to `blocks` directly.
@Model
final class BookSection {
    var index: Int
    var title: String?
    var blocks: [ContentBlock] = []
    var chapter: Chapter?

    var text: String { ContentBlock.flatten(blocks) }

    init(index: Int, title: String? = nil, blocks: [ContentBlock] = []) {
        self.index = index
        self.title = title
        self.blocks = blocks
    }
}

@Model
final class ReadingPosition {
    var chapterIndex: Int
    var sectionIndex: Int
    var wordIndex: Int
    var wordsPerMinute: Int
    /// Type size the reader last used in this book (ticket 27).
    ///
    /// Was `@State ... = 25` in `ReadingView` and therefore silently reset on
    /// every open — a plain bug, and also what made pre-warming impossible:
    /// `ColumnLayoutSpec` is keyed on font size, so nothing can lay a chapter
    /// out before the view exists unless the size is knowable ahead of it.
    /// Per-book, following the `wordsPerMinute` precedent. Optional so
    /// existing stores migrate; nil means "never chosen" → 25.
    var fontSize: Double?
    /// How this book emphasises words — `ReadingMode.rawValue` (ticket 29).
    ///
    /// Per-book for the same reason as `fontSize`: it is a property of how the
    /// reader reads *this* book, and a dense textbook and a novel plausibly
    /// want different answers. It is also what makes the switcher a usable A/B
    /// rig — comparing modes is only meaningful within one book's prose.
    /// Stored raw rather than as the enum so an unknown future value degrades
    /// to the default instead of failing to decode. Optional so existing
    /// stores migrate; nil means "never chosen" → `ReadingMode.fallback`.
    var readingMode: String?
    /// Whether the reading cursor enlarges and pushes apart nearby words.
    ///
    /// Optional so existing stores migrate without a required backfill; nil
    /// preserves the original, enabled behaviour.
    var cursorMagnificationEnabled: Bool?
    /// How this book's reading surface is arranged —
    /// `PresentationMode.rawValue`. Per-book and stored raw for the same
    /// reasons as `readingMode`; nil means "never chosen" → inferred from the
    /// book's content (`PresentationModeInference`), with
    /// `PresentationMode.fallback` as the last resort.
    var presentationMode: String?
    /// Page-density preset (`TypographyPreset.rawValue`). Optional so existing
    /// libraries open in the original focused treatment.
    var typographyPreset: String?
    /// The reader chose "Don't ask again for this book" on a link warning
    /// (ticket 49), so every external destination in it now opens directly.
    ///
    /// Per-book rather than global because trust is a property of the
    /// DOCUMENT: vouching for the citations in a manual you chose to import
    /// says nothing about a web page some other book links to. Optional so
    /// existing stores migrate; nil means "never asked" → still warns.
    var trustsExternalLinks: Bool?
    var updatedAt: Date
    var book: Book?

    init(chapterIndex: Int = 0, sectionIndex: Int = 0, wordIndex: Int = 0, wordsPerMinute: Int = Int(PacingTunables.defaultWPM), fontSize: Double? = nil, readingMode: String? = nil, cursorMagnificationEnabled: Bool? = nil, presentationMode: String? = nil, typographyPreset: String? = nil, trustsExternalLinks: Bool? = nil, updatedAt: Date = .now) {
        self.chapterIndex = chapterIndex
        self.sectionIndex = sectionIndex
        self.wordIndex = wordIndex
        self.wordsPerMinute = wordsPerMinute
        self.fontSize = fontSize
        self.readingMode = readingMode
        self.cursorMagnificationEnabled = cursorMagnificationEnabled
        self.presentationMode = presentationMode
        self.typographyPreset = typographyPreset
        self.trustsExternalLinks = trustsExternalLinks
        self.updatedAt = updatedAt
    }
}

// Named DiscussionThread to avoid clashing with Foundation.Thread.
@Model
final class DiscussionThread {
    var createdAt: Date
    var selectedText: String
    var kind: String // "define" | "explain"
    /// Latest Claude CLI session id — follow-ups thread via `--resume`.
    /// (Optional: pre-existing stores migrate cleanly; a lost session just
    /// means the next follow-up re-sends the context block.)
    var sessionID: String?
    /// Where in the book the selection was made (for context re-assembly on
    /// reopened threads, and jump-back later). All optional for migration.
    var chapterIndex: Int?
    var sectionIndex: Int?
    /// Word index *within the section* (ContextAssembler convention).
    var wordIndex: Int?
    var book: Book?
    @Relationship(deleteRule: .cascade, inverse: \ThreadMessage.thread)
    var messages: [ThreadMessage] = []

    init(createdAt: Date = .now, selectedText: String, kind: String) {
        self.createdAt = createdAt
        self.selectedText = selectedText
        self.kind = kind
    }
}

@Model
final class ThreadMessage {
    var createdAt: Date
    var role: String // "user" | "assistant"
    var text: String
    var thread: DiscussionThread?

    init(createdAt: Date = .now, role: String, text: String) {
        self.createdAt = createdAt
        self.role = role
        self.text = text
    }
}

/// One graded retention check-in (ticket 09): the reader's own words about a
/// just-finished section, Claude's verdict, and the encouraging feedback that
/// was shown. Submitted answers first live in `RetentionDraft`; this result is
/// the completed form after grading. With `RetentionTunables.promptOncePerSection`
/// a stored result keeps that (chapter, section) from being asked about again.
@Model
final class RetentionResult {
    var createdAt: Date
    /// Which section was finished (plain indices, the Note/DiscussionThread
    /// convention — layout-independent, survives re-imports of the same book).
    var chapterIndex: Int
    var sectionIndex: Int
    /// The reader's answer, verbatim.
    var answer: String
    /// The question they were actually asked (ticket 41). Optional because
    /// nothing can be backfilled: rows written before this field existed have
    /// only the static template to fall back on, and reconstructing from the
    /// template is honest exactly until the wording changes — which is the
    /// reason to store it from here on.
    var question: String?
    /// "nailed" | "close" | "revisit" — `RetentionVerdict` raw value.
    var verdict: String
    /// Claude's 2–4 sentences of feedback as shown on the card.
    var feedback: String
    var book: Book?

    init(
        createdAt: Date = .now,
        chapterIndex: Int,
        sectionIndex: Int,
        answer: String,
        question: String? = nil,
        verdict: String,
        feedback: String
    ) {
        self.createdAt = createdAt
        self.chapterIndex = chapterIndex
        self.sectionIndex = sectionIndex
        self.answer = answer
        self.question = question
        self.verdict = verdict
        self.feedback = feedback
    }
}

/// A reader's submitted check-in answer that has not received a grade yet.
///
/// The draft is written before the Claude call starts. A network failure,
/// rate limit, modal close, app quit, or crash therefore cannot take the
/// reader's words with it. A successful grade promotes the answer into a
/// `RetentionResult` and removes this row. There is at most one draft per
/// (book, chapter, section); `RetentionController` owns that invariant.
@Model
final class RetentionDraft {
    var createdAt: Date
    var updatedAt: Date
    var chapterIndex: Int
    var sectionIndex: Int
    var isChapterEnd: Bool
    var question: String
    var answer: String
    var book: Book?

    init(
        createdAt: Date = .now,
        updatedAt: Date = .now,
        chapterIndex: Int,
        sectionIndex: Int,
        isChapterEnd: Bool,
        question: String,
        answer: String
    ) {
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.chapterIndex = chapterIndex
        self.sectionIndex = sectionIndex
        self.isChapterEnd = isChapterEnd
        self.question = question
        self.answer = answer
    }
}

/// One generated quiz set and what the reader did with it (ticket 40).
///
/// A row is inserted the moment a set is GENERATED, not when it is answered,
/// and that is deliberate: the row is simultaneously the record and the
/// budget. `QuizTunables.maxSetsPerSection` counts rows for a (chapter,
/// section), so a reader who generates a set, reads one question and closes
/// the modal has spent one of five — because the `sonnet` call was made. A
/// budget that only decremented on completion would be gameable by closing.
///
/// The set itself is a Codable payload in one JSON blob rather than a tree of
/// related models. `ContentBlock` is the precedent (it survived ticket 20's
/// migration), and nothing queries *inside* a question — the sidebar (ticket
/// 41) redisplays the whole attempt or none of it.
@Model
final class QuizAttempt {
    var createdAt: Date
    /// Which section was quizzed — the Note/RetentionResult convention.
    var chapterIndex: Int
    var sectionIndex: Int
    /// 1-based set number within this section: "set 3 of 5".
    var setOrdinal: Int
    /// JSON-encoded `QuizSet` — questions, options, the answer key, and the
    /// per-question explanations that get revealed on scoring.
    var payload: Data
    /// JSON-encoded `[[Int]]` — the option indices the reader picked, per
    /// question. Nil until they submit; an abandoned set keeps its row (and
    /// its cost) with nothing recorded against it.
    var picks: Data?
    /// Fraction of credit earned, 0…1. Nil until submitted.
    var score: Double?
    var book: Book?

    init(
        createdAt: Date = .now,
        chapterIndex: Int,
        sectionIndex: Int,
        setOrdinal: Int,
        payload: Data
    ) {
        self.createdAt = createdAt
        self.chapterIndex = chapterIndex
        self.sectionIndex = sectionIndex
        self.setOrdinal = setOrdinal
        self.payload = payload
    }
}

@Model
final class Note {
    var createdAt: Date
    /// The passage the note is anchored to (display excerpt + fallback).
    var anchoredText: String?
    /// Anchor: chapter + section + word offset *within the section* + word
    /// count (same convention as DiscussionThread / ContextAssembler).
    /// Layout-independent, so it survives restarts, resizes, and font
    /// changes. All optional for store migration.
    var chapterIndex: Int?
    var sectionIndex: Int?
    var wordIndex: Int?
    var wordLength: Int?
    /// "selection" (Note action on the page) | "thread" (saved from a
    /// Define/Explain answer).
    var source: String?
    /// The reader's own thought (may be empty for a bare highlight), or the
    /// saved answer text for thread-sourced notes.
    var text: String
    var book: Book?

    init(createdAt: Date = .now, anchoredText: String? = nil, chapterIndex: Int? = nil, sectionIndex: Int? = nil, wordIndex: Int? = nil, wordLength: Int? = nil, source: String? = nil, text: String) {
        self.createdAt = createdAt
        self.anchoredText = anchoredText
        self.chapterIndex = chapterIndex
        self.sectionIndex = sectionIndex
        self.wordIndex = wordIndex
        self.wordLength = wordLength
        self.source = source
        self.text = text
    }
}
