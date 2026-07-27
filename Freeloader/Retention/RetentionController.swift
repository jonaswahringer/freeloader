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
// - persisting the graded RetentionResult. Only GRADED submissions are
//   stored — skips, cancels and failures leave no trace, so a skipped
//   section asks again next time it's finished.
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

@MainActor
@Observable
final class RetentionController {
    enum Phase: Equatable {
        case composing
        case grading
        case feedback(RetentionVerdict, String)
        case failed(String)
    }

    let chapterIndex: Int
    let sectionIndex: Int
    /// True when the HOLD was a chapter end — the modal acknowledges the
    /// bigger moment with a subtle copy change, nothing more.
    let isChapterEnd: Bool

    private let book: Book
    private let context: AssembledContext
    private let modelContext: ModelContext
    private(set) var phase: Phase = .composing
    /// Answer awaiting a grade — kept for retry after a failure, so the
    /// reader's words survive a network hiccup.
    private var pendingAnswer: String?
    private var task: Task<Void, Never>?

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
        modelContext: ModelContext
    ) {
        self.book = book
        self.chapterIndex = chapterIndex
        self.sectionIndex = sectionIndex
        self.isChapterEnd = isChapterEnd
        self.context = context
        self.modelContext = modelContext
    }

    /// Sends the reader's answer off for grading. Empty/whitespace answers
    /// are a no-op here — the modal treats them as a skip and closes instead.
    func submit(_ text: String) {
        let answer = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !answer.isEmpty, phase == .composing else { return }
        pendingAnswer = answer
        grade(answer)
    }

    func retry() {
        guard case .failed = phase, let answer = pendingAnswer else { return }
        grade(answer)
    }

    /// Stops waiting for an in-flight grade (the CLI process winds down on
    /// its own watchdog; we just drop the result — nothing is stored).
    func cancel() {
        task?.cancel()
        task = nil
        // A quiz generation in flight when the reader closes the modal is
        // dropped the same way a grade is — the CLI winds down on its own
        // watchdog. The QuizAttempt row stays: the call was made, so the set
        // is spent (see the model).
        quiz?.cancel()
    }

    // MARK: Grading call (one-shot, structured)

    private struct GradePayload: Codable, Sendable {
        let verdict: String
        let feedback: String
    }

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
        let question = Self.gradingQuestion(answer: answer, isChapterEnd: isChapterEnd)
        task = Task { [weak self] in
            do {
                let reply = try await ClaudeService.shared.ask(
                    question,
                    context: context,
                    lane: .judgement,
                    jsonSchema: Self.gradeSchema,
                    maxTurns: 12
                )
                guard let self, !Task.isCancelled else { return }
                let payload = try reply.decodeStructured(GradePayload.self)
                // The schema's enum makes an unknown verdict near-impossible;
                // if one slips through anyway, "close" is the kindest default.
                let verdict = RetentionVerdict(rawValue: payload.verdict) ?? .close
                let result = RetentionResult(
                    chapterIndex: chapterIndex,
                    sectionIndex: sectionIndex,
                    answer: answer,
                    // Ticket 41: the record has to be able to say what it
                    // asked, and the template it was rendered from is only a
                    // faithful answer until the wording changes.
                    question: Self.askedQuestion(isChapterEnd: isChapterEnd),
                    verdict: verdict.rawValue,
                    feedback: payload.feedback
                )
                modelContext.insert(result)
                result.book = book
                pendingAnswer = nil
                phase = .feedback(verdict, payload.feedback)
            } catch {
                guard let self, !Task.isCancelled else { return }
                let message = (error as? ClaudeError)?.errorDescription
                    ?? error.localizedDescription
                phase = .failed(message)
            }
        }
    }
}
