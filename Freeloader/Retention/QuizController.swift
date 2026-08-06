import Foundation
import SwiftData
import Observation

// The voluntary quiz after the check-in (ticket 40) — the testing pillar's
// second gear.
//
// Retention (ticket 09) asks for FREE RECALL: one open question, one blank
// field. That is the right hard thing, and it is also the thing a distracted
// reader skips — and a skip stores nothing at all, so the section simply asks
// again next time and nobody learns anything. This is recognition instead:
// three questions, options to pick from, voluntary either way.
//
// Two things make it cheap enough to offer freely:
//
//   • GENERATION SHIPS THE ANSWER KEY, and the app scores locally. One
//     `sonnet` call returns the questions, their options, which options are
//     correct, and a one-line explanation each. Feedback is instant, partial
//     credit on a multi-select is arithmetic, a regeneration costs exactly one
//     call, and there is no second round-trip that can time out. The key
//     living in the app is fine — nothing here is an exam.
//
//   • THE BUDGET IS THE STORAGE. `QuizAttempt` rows for a (chapter, section)
//     ARE the count, so "I have seen four sets on this section" survives
//     relaunch for free and the cost guard cannot drift from what was actually
//     spent. A row is written at generation, not at submission (see the model).
//
// It lives INSIDE the retention modal rather than in an overlay of its own,
// which is not a layout preference: retention is presented on the
// `boundaryReached` seam and owns the pause, with `heldBoundary` still set
// underneath. A quiz in the same modal inherits that invariant; a second
// overlay presented after the first closed would be a second interruption at
// one beat, and would have to re-derive the pause itself.

enum QuizTunables {
    /// Question sets a section may ever produce — the first plus four
    /// regenerations. Persisted by counting `QuizAttempt` rows, so it holds
    /// across relaunches and across a re-read months later, which is exactly
    /// where a per-sitting cap would do no work at all.
    static let maxSetsPerSection = 5
    /// Questions per set. Three is the whole design: enough for a partial
    /// score to mean something, few enough to answer before the impulse to
    /// keep reading wins.
    static let questionsPerSet = 3
}

// MARK: - The generated set

/// One multi-select question. `correct` may hold more than one index — that is
/// the point of multi-select, and the rubric asks for at least one such
/// question per set so "pick the single right answer" never becomes the shape
/// the reader learns to expect.
struct QuizQuestion: Codable, Sendable, Equatable {
    let prompt: String
    let options: [String]
    let correct: [Int]
    /// One line, shown under the question after scoring — the reason, not a
    /// restatement of the right answer.
    let explanation: String

    /// Defensive: the schema constrains the shape, but an index outside the
    /// options would silently make a question unscorable.
    var isWellFormed: Bool {
        options.count >= 2 && !correct.isEmpty
            && correct.allSatisfy { options.indices.contains($0) }
            && Set(correct).count == correct.count
    }
}

struct QuizSet: Codable, Sendable, Equatable {
    let questions: [QuizQuestion]
}

/// A scored question: what was right, what the reader picked, and the credit
/// earned. Kept separate from `QuizQuestion` so the stored payload stays the
/// generated artifact and nothing else.
struct QuizMark: Equatable {
    let picked: Set<Int>
    /// 0…1 for this question (see `QuizController.credit`).
    let credit: Double
    var isPerfect: Bool { credit >= 0.999 }
    /// Display points: fully right earns 2, partially right 1, wrong 0.
    var points: Int { isPerfect ? 2 : credit > 0 ? 1 : 0 }
    static let maxPoints = 2
}

// MARK: - Controller

@MainActor
@Observable
final class QuizController {
    enum Phase: Equatable {
        case generating
        /// A set the reader is working through; picks live in `picks`.
        case taking
        case scored(verdict: RetentionVerdict, marks: [QuizMark])
        case failed(String)
        /// The five-set budget for this section is spent. Deliberately NOT
        /// `.failed`: nothing went wrong, and the card that renders failures
        /// puts an alert glyph over "Couldn't write the questions" — which
        /// told a reader who had just done five sets of voluntary practice
        /// that they had broken something.
        case exhausted
    }

    private(set) var phase: Phase = .generating
    private(set) var set: QuizSet?
    /// The reader's current picks, per question index.
    private(set) var picks: [Int: Set<Int>] = [:]
    /// 1-based ordinal of the set on screen ("Set 2 of 5").
    private(set) var ordinal: Int = 0

    private let book: Book
    private let chapterIndex: Int
    private let sectionIndex: Int
    private let isChapterEnd: Bool
    private let context: AssembledContext
    private let modelContext: ModelContext
    /// The row written at generation time; scoring fills in its picks/score.
    private var attempt: QuizAttempt?
    private var task: Task<Void, Never>?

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

    // MARK: Budget

    /// Sets already generated for this section, across all time.
    var setsSpent: Int {
        book.quizAttempts.count {
            $0.chapterIndex == chapterIndex && $0.sectionIndex == sectionIndex
        }
    }

    var setsRemaining: Int { max(0, QuizTunables.maxSetsPerSection - setsSpent) }

    /// Whether "Different questions" is still on offer. Deliberately reads the
    /// same number the cost guard reads, so the button cannot promise a call
    /// the budget will refuse.
    var canRegenerate: Bool {
        setsRemaining > 0 && ClaudeService.shared.isAvailable
            && phase != .generating
    }

    /// Whether closing the card right now would throw something away: a call
    /// in flight, or a set the reader has started picking through. A scored
    /// set has already spent everything it was going to spend.
    var isInProgress: Bool {
        phase == .generating || phase == .taking
    }

    // MARK: Generation

    func generate() {
        guard setsRemaining > 0 else {
            phase = .exhausted
            return
        }
        phase = .generating
        picks = [:]
        let previous = previousPrompts()
        let ordinal = setsSpent + 1
        let question = Self.generationQuestion(
            isChapterEnd: isChapterEnd, ordinal: ordinal, avoiding: previous
        )
        let context = self.context
        task = Task { [weak self] in
            do {
                let reply = try await ClaudeService.shared.ask(
                    question,
                    context: context,
                    lane: .judgement,
                    jsonSchema: Self.schema,
                    maxTurns: 12
                )
                guard let self, !Task.isCancelled else { return }
                let payload = try reply.decodeStructured(QuizSet.self)
                let usable = payload.questions.filter(\.isWellFormed)
                guard usable.count == QuizTunables.questionsPerSet else {
                    phase = .failed("Those questions came back malformed.")
                    return
                }
                let set = QuizSet(questions: usable)
                self.set = set
                self.ordinal = ordinal
                record(set, ordinal: ordinal)
                phase = .taking
            } catch {
                guard let self, !Task.isCancelled else { return }
                let message = (error as? ClaudeError)?.errorDescription
                    ?? error.localizedDescription
                phase = .failed(message)
            }
        }
    }

    func cancel() {
        task?.cancel()
        task = nil
    }

    /// Stems of every set already generated for this section, so set 4 does
    /// not re-ask set 1. Only the stems — sending whole sets back would grow
    /// the prompt by a set each time for no extra signal.
    private func previousPrompts() -> [String] {
        book.quizAttempts
            .filter { $0.chapterIndex == chapterIndex && $0.sectionIndex == sectionIndex }
            .sorted { $0.setOrdinal < $1.setOrdinal }
            .compactMap { try? JSONDecoder().decode(QuizSet.self, from: $0.payload) }
            .flatMap { $0.questions.map(\.prompt) }
    }

    /// Writes the budget row. Failing to encode must not lose the reader their
    /// quiz — the set is already on screen — so this is best-effort, and the
    /// only cost of a miss is one un-counted set.
    private func record(_ set: QuizSet, ordinal: Int) {
        guard let payload = try? JSONEncoder().encode(set) else { return }
        let row = QuizAttempt(
            chapterIndex: chapterIndex,
            sectionIndex: sectionIndex,
            setOrdinal: ordinal,
            payload: payload
        )
        modelContext.insert(row)
        row.book = book
        attempt = row
    }

    // MARK: Taking & scoring

    func toggle(question: Int, option: Int) {
        guard phase == .taking else { return }
        var chosen = picks[question] ?? []
        if chosen.contains(option) { chosen.remove(option) } else { chosen.insert(option) }
        picks[question] = chosen
    }

    /// Every question needs at least one pick before the set can be scored —
    /// a blank question would score zero and read as a punishment for a
    /// mis-click.
    var canSubmit: Bool {
        guard let set, phase == .taking else { return false }
        return set.questions.indices.allSatisfy { !(picks[$0] ?? []).isEmpty }
    }

    func submit() {
        guard let set, canSubmit else { return }
        let marks = set.questions.indices.map { i -> QuizMark in
            let picked = picks[i] ?? []
            return QuizMark(
                picked: picked,
                credit: Self.credit(correct: Set(set.questions[i].correct), picked: picked)
            )
        }
        let total = marks.reduce(0.0) { $0 + $1.credit } / Double(marks.count)
        persist(marks: marks, score: total)
        phase = .scored(verdict: Self.verdict(for: total), marks: marks)
    }

    /// Partial credit on a multi-select: the reader is rewarded for the right
    /// options they found and charged for the wrong ones they picked, floored
    /// at zero. Picking everything therefore scores 0 rather than 100%, which
    /// is the only property this really has to have.
    static func credit(correct: Set<Int>, picked: Set<Int>) -> Double {
        guard !correct.isEmpty else { return 0 }
        let hits = Double(picked.intersection(correct).count)
        let misses = Double(picked.subtracting(correct).count)
        return max(0, (hits - misses) / Double(correct.count))
    }

    /// The score reads in ticket 09's three-verdict language, not as a
    /// percentage or an "x of 3". Tone is the whole product here: the same
    /// words the free-recall check-in uses, so taking the easy door does not
    /// come back in a different, colder voice.
    static func verdict(for score: Double) -> RetentionVerdict {
        if score >= 0.999 { return .nailed }
        if score >= 0.5 { return .close }
        return .revisit
    }

    /// The scored card's headline, from the points fraction (0…1).
    static func headline(forFraction fraction: Double) -> String {
        if fraction >= 0.999 { return "You nailed it!" }
        if fraction >= 0.75 { return "Almost there!" }
        return "Let’s try another one."
    }

    private func persist(marks: [QuizMark], score: Double) {
        guard let attempt else { return }
        let picked = marks.map { $0.picked.sorted() }
        attempt.picks = try? JSONEncoder().encode(picked)
        attempt.score = score
    }

    // MARK: The call

    /// Three questions, their options, the key, and a reason each. Closed
    /// shape so a malformed set is a decode failure rather than a broken card.
    static let schema = """
    {"type":"object","properties":{"questions":{"type":"array","minItems":3,"maxItems":3,"items":{"type":"object","properties":{"prompt":{"type":"string"},"options":{"type":"array","minItems":3,"maxItems":5,"items":{"type":"string"}},"correct":{"type":"array","minItems":1,"items":{"type":"integer"}},"explanation":{"type":"string"}},"required":["prompt","options","correct","explanation"],"additionalProperties":false}}},"required":["questions"],"additionalProperties":false}
    """

    /// The quiz-writer's voice. The failure mode here is not a wrong answer,
    /// it is a TRIVIAL one — "what was this section about?" with a single
    /// plausible option — so most of this prompt is spent on what makes a
    /// distractor worth reading.
    static let quizMasterRole = """
    You are Freeloader's reading companion, writing a short comprehension \
    check for a reader who has just finished a section of the book. Ground \
    every question in the provided excerpt and the book's background notes \
    when any are listed. Rules that matter more than coverage:
    • Test the IDEA, not the wording. Never ask which phrase appeared in the \
    text, and never make the answer findable by matching a string.
    • Every distractor must be plausible to someone who read the section \
    quickly and half-followed it — a common misreading, an adjacent idea from \
    the same field, a claim the section deliberately argues against. Obviously \
    silly options make the question free.
    • At least one question must have TWO correct options, so the reader \
    cannot fall into answering by elimination.
    • The explanation is one sentence saying WHY, not a restatement of the \
    correct option.
    • Plain prose. No markdown, no numbering, no "According to the text".
    """

    static func generationQuestion(
        isChapterEnd: Bool, ordinal: Int, avoiding previous: [String]
    ) -> String {
        let unit = isChapterEnd ? "the chapter's closing section" : "this section"
        var prompt = """
        The reader has just finished \(unit) and would like to be quizzed on \
        it instead of writing out what stuck. Write exactly \
        \(QuizTunables.questionsPerSet) multiple-choice questions about the \
        ideas in the excerpt above (Read the current chapter's notes if any \
        are listed; if none exist, the excerpt is enough). Each question gets \
        3–5 options, and at least one question across the set must have two \
        correct options. `correct` holds the ZERO-BASED indices into that \
        question's own `options` array.
        """
        if !previous.isEmpty {
            prompt += """


            This is set \(ordinal) for this section. These questions have \
            already been asked — cover different ground, and do not rephrase \
            them:

            \(previous.map { "- \($0)" }.joined(separator: "\n"))
            """
        }
        return prompt
    }
}
