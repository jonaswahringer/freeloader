import Foundation

// The merged record of the exchange with Claude (ticket 41).
//
// Three stores, ONE view-level type. `DiscussionThread`, `RetentionResult` and
// `QuizAttempt` stay exactly as they are and this enum merges them in memory
// for sorting and display. The alternative — one `DiscussionEntry` @Model with
// a kind discriminator — sorts and queries cleanest and costs a real migration
// of the user's store to buy it, while flattening three genuinely different
// payloads (a transcript, a graded answer, a scored set) into a
// lowest-common-denominator row. This way each kind keeps what it actually has.
//
// Notes are deliberately NOT here. The sidebar is the record of the exchange
// *with Claude* — what you asked, and what you were asked. Notes are the
// reader's own writing and keep their own popover and their own jump. The
// accepted cost is two book-anchored lists whose row design can drift apart.

enum RecordKind: String, CaseIterable, Sendable {
    case define
    case explain
    case retention
    case quiz

    var label: String {
        switch self {
        case .define: "DEFINE"
        case .explain: "EXPLAIN"
        case .retention: "CHECK-IN"
        case .quiz: "QUIZ"
        }
    }

    /// The search panel signals its kinds with SF Symbols rather than words;
    /// four kinds in one column is where this list needs the same.
    var glyph: String {
        switch self {
        case .define: "character.book.closed"
        case .explain: "bubble.left.and.text.bubble.right"
        case .retention: "checkmark.bubble"
        case .quiz: "list.bullet.rectangle"
        }
    }
}

/// One row's worth of the record, with the anchor both orders sort on.
struct RecordEntry: Identifiable {
    enum Payload {
        case thread(DiscussionThread)
        case retention(RetentionResult)
        case retentionDraft(RetentionDraft)
        case quiz(QuizAttempt)
    }

    let id: String
    let kind: RecordKind
    let payload: Payload
    let createdAt: Date
    /// Book-order anchor. `chapterIndex` nil means the row predates anchored
    /// threads; it sorts to the very end rather than pretending to be chapter 0
    /// — an entry whose place in the book is unknown is not at its beginning.
    let chapterIndex: Int?
    let sectionIndex: Int
    /// Section-relative word offset. Retention and quiz have none (they are
    /// anchored to a whole section), so they sort to the top of their section,
    /// which is where the reader met them: at its end, having read all of it.
    let wordIndex: Int

    /// The line that says what was asked.
    let question: String
    /// The line that says what came back, or nil when there is nothing yet.
    let answer: String?
    /// A short trailing badge: the retention verdict, the quiz's score verdict.
    let verdict: RetentionVerdict?
    /// A non-verdict state such as a check-in answer waiting to be graded.
    let status: String?

    var isJumpable: Bool { chapterIndex != nil }
}

extension RecordEntry {
    /// Book order: where the reader met it. The default, because the reader's
    /// mental index of a book they have read over two weeks is the *book*, not
    /// the calendar.
    static func bookOrder(_ a: RecordEntry, _ b: RecordEntry) -> Bool {
        let ca = a.chapterIndex ?? .max
        let cb = b.chapterIndex ?? .max
        if ca != cb { return ca < cb }
        if a.sectionIndex != b.sectionIndex { return a.sectionIndex < b.sectionIndex }
        if a.wordIndex != b.wordIndex { return a.wordIndex < b.wordIndex }
        return a.createdAt < b.createdAt
    }

    static func recentOrder(_ a: RecordEntry, _ b: RecordEntry) -> Bool {
        a.createdAt > b.createdAt
    }
}

// MARK: - Building the merged list

enum RecordBuilder {
    /// Ticket 33's lesson, applied: a list that can be clipped says so rather
    /// than letting the reader scroll to a false bottom. Four kinds over a
    /// 227k-word book is not a handful of rows.
    static let maxEntries = 300

    @MainActor
    static func entries(for book: Book) -> [RecordEntry] {
        var out: [RecordEntry] = []

        for thread in book.threads {
            let first = thread.messages
                .sorted { $0.createdAt < $1.createdAt }
                .first { $0.role == "assistant" }?.text
            out.append(RecordEntry(
                id: "t-\(thread.persistentModelID.hashValue)",
                kind: thread.kind == "explain" ? .explain : .define,
                payload: .thread(thread),
                createdAt: thread.createdAt,
                chapterIndex: thread.chapterIndex,
                sectionIndex: thread.sectionIndex ?? 0,
                wordIndex: thread.wordIndex ?? 0,
                question: thread.selectedText,
                answer: first,
                verdict: nil,
                status: nil
            ))
        }

        for result in book.retentionResults {
            out.append(RecordEntry(
                id: "r-\(result.persistentModelID.hashValue)",
                kind: .retention,
                payload: .retention(result),
                createdAt: result.createdAt,
                chapterIndex: result.chapterIndex,
                sectionIndex: result.sectionIndex,
                wordIndex: 0,
                // Ticket 41 decision 5: stored going forward, so a row shows
                // the question it was actually asked. Rows written before that
                // field existed fall back to the template, which is honest
                // today and becomes a lie the moment the wording changes —
                // which is exactly why it is now stored.
                question: result.question ?? RetentionController.storedQuestionFallback,
                answer: result.answer,
                verdict: RetentionVerdict(rawValue: result.verdict),
                status: nil
            ))
        }

        // A submitted answer belongs on the reader's record even when Claude
        // never answered. Hide only a stale duplicate whose successful result
        // already exists; the result is the completed form of the same entry.
        for draft in book.retentionDrafts where !book.retentionResults.contains(where: {
            $0.chapterIndex == draft.chapterIndex && $0.sectionIndex == draft.sectionIndex
        }) {
            out.append(RecordEntry(
                id: "d-\(draft.persistentModelID.hashValue)",
                kind: .retention,
                payload: .retentionDraft(draft),
                createdAt: draft.updatedAt,
                chapterIndex: draft.chapterIndex,
                sectionIndex: draft.sectionIndex,
                wordIndex: 0,
                question: draft.question,
                answer: draft.answer,
                verdict: nil,
                status: "SAVED"
            ))
        }

        for attempt in book.quizAttempts {
            let set = try? JSONDecoder().decode(QuizSet.self, from: attempt.payload)
            let summary = set?.questions.first?.prompt ?? "Three questions"
            out.append(RecordEntry(
                id: "q-\(attempt.persistentModelID.hashValue)",
                kind: .quiz,
                payload: .quiz(attempt),
                createdAt: attempt.createdAt,
                chapterIndex: attempt.chapterIndex,
                sectionIndex: attempt.sectionIndex,
                wordIndex: 0,
                question: "Set \(attempt.setOrdinal) — \(summary)",
                answer: attempt.score == nil ? "Not answered" : nil,
                verdict: attempt.score.map(QuizController.verdict(for:)),
                status: nil
            ))
        }
        return out
    }
}
