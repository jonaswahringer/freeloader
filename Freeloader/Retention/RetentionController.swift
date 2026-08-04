import Foundation
import SwiftData
import Observation

// RetentionController — state machine behind the section-end retention
// check-in (ticket 09).
//
// One controller per open modal, created by `ReadingView.maybePresentRetention`
// the instant a section/chapter-end HOLD engages (see that trigger policy for
// when this appears at all). It owns:
// - the grading lifecycle: composing → grading → feedback, or a graceful
//   failure with retry (DiscussionController's async pattern),
// - the AssembledContext (ticket 07's convention: wiki-dir cwd + inline
//   excerpt), assembled ONCE at open with the retention-grader voice
//   (`graderRole`) instead of the default companion role,
// - persisting the reader's answer BEFORE grading as a RetentionDraft, then
//   promoting it to a RetentionResult after a successful grade. Closing,
//   cancelling and failures keep submitted words; only an explicit discard
//   removes a draft.
//
// The grade is a one-shot structured call (no session threading): the JSON
// schema constrains Claude to `{ verdict, feedback }`, decoded via
// `ClaudeReply.decodeStructured` exactly like WikiGenerator's chapter payload.
// Grading is NOT gated on the chapter's wiki being complete — the context
// block already says what grounding exists, and the grader role tells Claude
// to judge against whatever it has (wiki files when present, the excerpt
// otherwise).

/// Tunables for the retention check-in (ticket 09). The check-in should feel
/// like a rare, warm tap on the shoulder, not a toll booth at every joint —
/// these knobs keep it that way.
enum RetentionTunables {
    /// Minimum words (approximate, whitespace-counted raw section text) a
    /// finished section needs before it earns a check-in. Short connective
    /// sections — a two-paragraph bridge, a closing aside — don't carry a
    /// "key idea" worth asking about, and asking anyway would teach the
    /// reader to dread the pause.
    static let minSectionWords = 80
    /// When true (default), a section that already has a stored
    /// RetentionResult is never asked about again — one graded answer per
    /// (chapter, section), ever. Turn OFF to re-ask on every re-read
    /// (spaced-repetition experiments; each pass appends a new result).
    static let promptOncePerSection = true
}

/// How well the reader's answer captured the section's key idea. Raw values
/// are the persisted `RetentionResult.verdict` strings and the JSON-schema
/// enum, so they never drift apart. Labels carry the modal's warm register —
/// even "revisit" reads as an invitation, not a grade.
enum RetentionVerdict: String, Sendable, Equatable {
    case nailed
    case close
    case revisit

    /// UI label, matching the modal's kind voice.
    var label: String {
        switch self {
        case .nailed:  "Nailed it"
        case .close:   "Mostly there"
        case .revisit: "Worth a look back"
        }
    }
}

struct RetentionGrade: Sendable, Equatable {
    let verdict: RetentionVerdict
    let feedback: String
}

/// The seam between the retention state machine and the remote grader. The
/// live adapter speaks to Claude; the test adapter can fail immediately with
/// a rate limit, which makes answer durability deterministic to verify.
protocol RetentionGrading: Sendable {
    func grade(
        answer: String,
        isChapterEnd: Bool,
        context: AssembledContext
    ) async throws -> RetentionGrade
}

struct ClaudeRetentionGrader: RetentionGrading {
    private struct Payload: Codable, Sendable {
        let verdict: String
        let feedback: String
    }

    func grade(
        answer: String,
        isChapterEnd: Bool,
        context: AssembledContext
    ) async throws -> RetentionGrade {
        let reply = try await ClaudeService.shared.ask(
            RetentionController.gradingQuestion(
                answer: answer,
                isChapterEnd: isChapterEnd
            ),
            context: context,
            lane: .judgement,
            jsonSchema: RetentionController.gradeSchema,
            maxTurns: 12
        )
        let payload = try reply.decodeStructured(Payload.self)
        return RetentionGrade(
            // The schema's enum makes an unknown verdict near-impossible; if
            // one slips through anyway, "close" is the kindest default.
            verdict: RetentionVerdict(rawValue: payload.verdict) ?? .close,
            feedback: payload.feedback
        )
    }
}

@MainActor
@Observable
final class RetentionController {
    enum Failure: Equatable {
        case claude(String)
        case storage(String)

        var message: String {
            switch self {
            case .claude(let message), .storage(let message): message
            }
        }
    }

    enum Phase: Equatable {
        case composing
        case grading
        case feedback(RetentionVerdict, String)
        case failed(Failure)
    }

    let chapterIndex: Int
    let sectionIndex: Int
    /// True when the HOLD was a chapter end — the modal acknowledges the
    /// bigger moment with a subtle copy change, nothing more.
    let isChapterEnd: Bool

    private let book: Book
    private let context: AssembledContext
    private let modelContext: ModelContext
    private let grader: any RetentionGrading
    private(set) var phase: Phase = .composing
    /// The one source of truth for the field and retry path. Once submitted,
    /// the same text also lives in `draft` on disk.
    private(set) var answer: String
    private var draft: RetentionDraft?
    private var task: Task<Void, Never>?

    var hasSavedDraft: Bool { draft != nil }

    /// Drives the grading-phase copy ("Checking with the book's notes…" vs a
    /// plain "Reading it back…").
    var hasWiki: Bool { book.wikiID != nil }

    /// Ticket 31: how much of the wiki existed when this answer was sent for
    /// grading. Non-nil only when the verdict deserves a caveat.
    private(set) var wikiReadiness: WikiReadiness?

    /// Ticket 40: the quiz, once the reader opens that door. Non-nil takes
    /// over the card — one modal, one interruption, and the held boundary
    /// underneath is untouched either way.
    private(set) var quiz: QuizController?

    /// Whether "Quiz me" is worth offering at all: Claude reachable, and this
    /// section has not already burned its five sets.
    var canOfferQuiz: Bool {
        guard ClaudeService.shared.isAvailable else { return false }
        let spent = book.quizAttempts.count {
            $0.chapterIndex == chapterIndex && $0.sectionIndex == sectionIndex
        }
        return spent < QuizTunables.maxSetsPerSection
    }

    /// Opens the quiz from either entry point — beside "Not now" while the
    /// blank field is still up, and beside "Keep Reading" after a grade. The
    /// first of those is the one that matters: a reader who freezes at an open
    /// question currently produces *nothing*, and recognition is a door that
    /// free recall closes.
    func startQuiz() {
        guard quiz == nil, canOfferQuiz else { return }
        let controller = QuizController(
            book: book,
            chapterIndex: chapterIndex,
            sectionIndex: sectionIndex,
            isChapterEnd: isChapterEnd,
            context: context.withRole(QuizController.quizMasterRole),
            modelContext: modelContext
        )
        quiz = controller
        controller.generate()
    }

    init(
        book: Book,
        chapterIndex: Int,
        sectionIndex: Int,
        isChapterEnd: Bool,
        context: AssembledContext,
        modelContext: ModelContext,
        grader: any RetentionGrading = ClaudeRetentionGrader()
    ) {
        self.book = book
        self.chapterIndex = chapterIndex
        self.sectionIndex = sectionIndex
        self.isChapterEnd = isChapterEnd
        self.context = context
        self.modelContext = modelContext
        self.grader = grader
        let saved = book.retentionDrafts.first {
            $0.chapterIndex == chapterIndex && $0.sectionIndex == sectionIndex
        }
        self.draft = saved
        self.answer = saved?.answer ?? ""
    }

    func updateAnswer(_ text: String) {
        answer = text
    }

    /// Saves the reader's answer, then sends it for grading. Empty/whitespace
    /// answers are a no-op here — the modal treats them as a skip.
    func submit(_ text: String) {
        let answer = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !answer.isEmpty, phase == .composing else { return }
        self.answer = answer
        do {
            try persistDraft(answer)
        } catch {
            phase = .failed(.storage(
                "Freeloader couldn’t save your answer. It is still on this card; copy it before closing.\n\n\(error.localizedDescription)"
            ))
            return
        }
        grade(answer)
    }

    func retry() {
        guard case .failed(.claude) = phase, let draft else { return }
        answer = draft.answer
        grade(answer)
    }

    func resumeEditing() {
        guard case .failed(.storage) = phase else { return }
        phase = .composing
    }

    /// The only path that deliberately removes the saved words.
    func discardDraft() {
        task?.cancel()
        task = nil
        guard let draft else { return }
        modelContext.delete(draft)
        try? modelContext.save()
        self.draft = nil
    }

    /// Stops waiting for an in-flight grade. The CLI process winds down on its
    /// own watchdog; the durable draft stays available for a later retry.
    func cancel() {
        task?.cancel()
        task = nil
        // If a restored draft was edited before closing, keep the latest text.
        if let draft {
            let trimmed = answer.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                draft.answer = trimmed
                draft.updatedAt = .now
                try? modelContext.save()
            }
        }
        // A quiz generation in flight when the reader closes the modal is
        // dropped the same way a grade is — the CLI winds down on its own
        // watchdog. The QuizAttempt row stays: the call was made, so the set
        // is spent (see the model).
        quiz?.cancel()
    }

    // MARK: Grading call (one-shot, structured)

    /// Constrains the reply to exactly the two fields the feedback card
    /// shows; the verdict enum keeps the persisted strings closed.
    static let gradeSchema = """
    {"type":"object","properties":{"verdict":{"type":"string","enum":["nailed","close","revisit"]},"feedback":{"type":"string"}},"required":["verdict","feedback"],"additionalProperties":false}
    """

    /// The grader's voice, passed as the system prompt via
    /// `ContextAssembler.assemble(role:)`. Every word of the feedback the
    /// reader sees flows through this — tone is the feature.
    static let graderRole = """
    You are Freeloader's reading companion, checking in on a reader who just \
    finished a section of the book — a friendly retention check, never a test \
    to fail. Ground your judgment in the provided excerpt and the book's \
    background notes when any are listed; when they aren't, the excerpt and \
    your own reading are plenty. Never scold. Open the feedback by naming \
    something the reader got right whenever anything is right. Be honest about \
    gaps, but kindly — "worth a peek back at…", never "you failed to…". Keep \
    the feedback to 2–4 sentences of plain prose: no markdown headings, no \
    lists, no grades beyond the verdict.
    """

    /// The question the reader actually saw, in the modal's words rather than
    /// the grader's — this is what gets stored on the result (ticket 41) and
    /// read back in the record. It must stay in step with `RetentionModal`'s
    /// `questionLine`; keeping it here rather than in the view is what lets the
    /// controller store it without the view handing it down.
    static func askedQuestion(isChapterEnd: Bool) -> String {
        isChapterEnd
            ? "End of the chapter — what stuck with you?"
            : "What stuck with you from this section?"
    }

    /// What a result written before the question was stored has to fall back
    /// to. Deliberately the section wording: `isChapterEnd` was never stored
    /// either, so the chapter variant is unrecoverable for old rows.
    static let storedQuestionFallback = askedQuestion(isChapterEnd: false)

    /// The one-shot grading question: the reader's own words plus the verdict
    /// rubric. The context block (excerpt + wiki inventory) rides in front of
    /// it via `AssembledContext.prompt`.
    static func gradingQuestion(answer: String, isChapterEnd: Bool) -> String {
        let unit = isChapterEnd ? "the chapter's closing section" : "this section"
        return """
        The reader just paused at the end of \(unit) and was asked to say what \
        stuck with them — the section's key idea in their own words. They wrote:

        <answer>
        \(answer)
        </answer>

        Grade how well the answer captures the section's key idea, grounded in \
        the excerpt above and the book's background notes (Read the current \
        chapter's notes if any are listed; if none exist, the excerpt is \
        enough). Verdicts: "nailed" — they captured the key idea; "close" — \
        mostly there, with one nuance missing or fuzzy; "revisit" — the key \
        idea didn't land this time. Then write the feedback: 2–4 sentences of \
        plain prose in your encouraging voice.
        """
    }

    private func grade(_ answer: String) {
        phase = .grading
        // Ticket 31: frozen at the moment the grade is asked for — the
        // verdict is judged against the notes that existed *then*. A retry
        // re-snapshots, because it is genuinely a second grading.
        wikiReadiness = WikiReadiness.snapshot(for: book)
        let context = self.context
        let grader = self.grader
        let isChapterEnd = self.isChapterEnd
        task = Task { [weak self] in
            do {
                let grade = try await grader.grade(
                    answer: answer,
                    isChapterEnd: isChapterEnd,
                    context: context
                )
                guard let self, !Task.isCancelled else { return }
                let result = RetentionResult(
                    chapterIndex: chapterIndex,
                    sectionIndex: sectionIndex,
                    answer: answer,
                    // Ticket 41: the record has to be able to say what it
                    // asked, and the template it was rendered from is only a
                    // faithful answer until the wording changes.
                    question: Self.askedQuestion(isChapterEnd: isChapterEnd),
                    verdict: grade.verdict.rawValue,
                    feedback: grade.feedback
                )
                modelContext.insert(result)
                result.book = book
                do {
                    // The answer is already durable as a draft. Save the
                    // promoted result before removing that safety copy.
                    try modelContext.save()
                    if let draft {
                        modelContext.delete(draft)
                        try? modelContext.save()
                        self.draft = nil
                    }
                    phase = .feedback(grade.verdict, grade.feedback)
                } catch {
                    phase = .failed(.storage(
                        "Claude answered, but Freeloader couldn’t save the result. Your original answer is still saved.\n\n\(error.localizedDescription)"
                    ))
                }
            } catch {
                guard let self, !Task.isCancelled else { return }
                let message = (error as? ClaudeError)?.errorDescription
                    ?? error.localizedDescription
                phase = .failed(.claude(message))
            }
        }
    }

    private func persistDraft(_ answer: String) throws {
        let saved: RetentionDraft
        if let draft {
            saved = draft
            saved.updatedAt = .now
            saved.answer = answer
            saved.question = Self.askedQuestion(isChapterEnd: isChapterEnd)
            saved.isChapterEnd = isChapterEnd
        } else {
            saved = RetentionDraft(
                chapterIndex: chapterIndex,
                sectionIndex: sectionIndex,
                isChapterEnd: isChapterEnd,
                question: Self.askedQuestion(isChapterEnd: isChapterEnd),
                answer: answer
            )
            modelContext.insert(saved)
            saved.book = book
            draft = saved
        }
        try modelContext.save()
    }
}
