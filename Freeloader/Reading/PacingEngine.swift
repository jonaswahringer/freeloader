import Foundation

// Composable per-word pacing engine (ticket 18, generalizing ticket 05's
// single weighted-WPM heuristic).
//
// The dwell the cursor rests on each word is produced by a small pipeline of
// SCORERS over precomputed, word-intrinsic features (WordFeatureStore) plus
// structural role (sentence/paragraph/section/chapter end, heading). Each
// scorer returns a PacingContribution — additive "beats", a multiplier, and/or
// a HOLD request — and the engine folds them into one resolved `WordPacing`.
//
// Shape decision (the ticket's open question): a LIST OF SCORERS returning
// additive/multiplicative contributions, not a flat feature→weight
// dot-product. Rationale: (1) a class must be able to express HOLD, which a
// scalar dot-product can't carry; (2) today's curve is already a *sum* of
// independent effects (base + length + punctuation + paragraph), so additive
// scorers reproduce it exactly with a scorer per effect; (3) a multiplier
// channel lets a scorer scale the whole dwell (used by grouping) without
// perturbing the additive terms. It stays small (five scorers) but anything
// new is "add a scorer", never "rewrite the cursor".
//
// EVERYTHING is precomputed: ChapterLayoutEngine calls `resolveChapter` once,
// off-main, and stores the resulting `WordPacing` on each LayoutWord. The
// playback timer only reads `word.pacing.weight` / `.holds` — zero engine work
// on the reading path.

// MARK: - Structural class

/// Structural role of a word's position, derived from layout/section data.
/// Ticket 17 reads this to render heading/boundary treatments; the engine
/// reads it to decide dwell + HOLD. `.heading` is reserved for when headings
/// become cursor-traversable (ticket 17/20) — the type expresses it today so
/// the follow-up needs no engine change.
enum PacingBoundary: UInt8, Sendable, Equatable {
    case none
    case sentenceEnd
    case paragraphEnd
    case sectionEnd
    case chapterEnd
    case heading
}

/// Trailing-punctuation class of a token (independent of structural role — a
/// mid-paragraph sentence still gets its sentence breath).
enum PunctuationClass: UInt8, Sendable, Equatable {
    case none
    case clause     // , ; : — – )
    case sentence   // . ! ? …
}

// MARK: - Scorer contribution & protocol

/// One scorer's effect on a word's dwell. `addedWeight` accumulates additively
/// (in the same "beats" unit as today's curve); `multiplier` scales the folded
/// weight; `hold` requests a playback hold at this word.
struct PacingContribution {
    var addedWeight: Double = 0
    var multiplier: Double = 1
    var hold: Bool = false

    static let none = PacingContribution()
}

/// Per-word input to the scorers. Pure value; built off-main.
struct WordPacingContext: Sendable {
    let features: WordFeatures
    let boundary: PacingBoundary
    let punctuation: PunctuationClass
    let isParagraphEnd: Bool

    /// A word that carries no reading cost and no boundary — a candidate for
    /// grouping into a quick sweep ("of the", "in a").
    var isEasy: Bool {
        boundary == .none && punctuation == .none
            && (features.isFunctionWord
                || features.zipfFrequency >= PacingTunables.groupEasyZipf)
    }
}

protocol PacingScorer: Sendable {
    var name: String { get }
    func contribution(for ctx: WordPacingContext) -> PacingContribution
}

// MARK: - Scorers

/// Reproduces today's length term: +perLetter per significant letter.
struct LengthScorer: PacingScorer {
    let name = "length"
    func contribution(for ctx: WordPacingContext) -> PacingContribution {
        PacingContribution(addedWeight: PacingTunables.perLetter * Double(ctx.features.length))
    }
}

/// Reproduces today's clause/sentence trailing-punctuation bonuses.
struct PunctuationScorer: PacingScorer {
    let name = "punctuation"
    func contribution(for ctx: WordPacingContext) -> PacingContribution {
        switch ctx.punctuation {
        case .sentence: PacingContribution(addedWeight: PacingTunables.sentenceBonus)
        case .clause:   PacingContribution(addedWeight: PacingTunables.clauseBonus)
        case .none:     .none
        }
    }
}

/// Reproduces today's paragraph-joint bonus — "patient at the joints".
struct ParagraphScorer: PacingScorer {
    let name = "paragraph"
    func contribution(for ctx: WordPacingContext) -> PacingContribution {
        ctx.isParagraphEnd
            ? PacingContribution(addedWeight: PacingTunables.paragraphBonus)
            : .none
    }
}

/// Word difficulty (ticket 15's shared signal): rare / high-entropy words
/// dwell longer, common words move faster. Default STRENGTH is 0 so the
/// default profile matches today's curve exactly — this is the primary knob a
/// taste-pass turns up. importance mirrors ticket 15's emphasis curve so
/// pacing and bold length share one "how hard is this word" model.
struct DifficultyScorer: PacingScorer {
    let name = "difficulty"
    func contribution(for ctx: WordPacingContext) -> PacingContribution {
        guard PacingTunables.difficultyStrength > 0 else { return .none }
        let importance = Self.importance(of: ctx.features)
        return PacingContribution(
            addedWeight: PacingTunables.difficultyStrength * importance
        )
    }

    /// 0 (effortless) … 1 (costly). Function words floor low; otherwise a
    /// linear ramp over the Zipf range (rare → 1). Matches ticket 15 §5.
    static func importance(of f: WordFeatures) -> Double {
        if f.isFunctionWord { return PacingTunables.functionWordFloor }
        let z = Double(f.zipfFrequency)
        let raw = (7.0 - z) / 6.0
        return min(max(raw, PacingTunables.functionWordFloor), 1.0)
    }
}

/// Structural classes → extra dwell and/or HOLD. This is where ticket 17's
/// boundary behavior lives. DEFAULTS ARE CONSERVATIVE: every hold flag is off
/// and every structural dwell is 0, so the default profile is unchanged from
/// today; ticket 17 enables `holdAtSectionEnd` and tunes the dwells.
struct StructuralScorer: PacingScorer {
    let name = "structural"
    func contribution(for ctx: WordPacingContext) -> PacingContribution {
        switch ctx.boundary {
        case .sectionEnd:
            PacingContribution(
                addedWeight: PacingTunables.sectionEndDwell,
                hold: PacingTunables.holdAtSectionEnd
            )
        case .chapterEnd:
            PacingContribution(
                addedWeight: PacingTunables.chapterEndDwell,
                hold: PacingTunables.holdAtChapterEnd
            )
        case .heading:
            PacingContribution(
                addedWeight: PacingTunables.headingDwell,
                hold: PacingTunables.holdAtHeading
            )
        case .none, .sentenceEnd, .paragraphEnd:
            .none
        }
    }
}

// MARK: - Engine

/// Folds a scorer list into per-word `WordPacing`. Stateless & Sendable; the
/// `.standard` profile is the default (reproduces today's feel).
struct PacingEngine: Sendable {
    let scorers: [PacingScorer]

    static let standard = PacingEngine(scorers: [
        LengthScorer(),
        PunctuationScorer(),
        ParagraphScorer(),
        DifficultyScorer(),
        StructuralScorer(),
    ])

    /// Resolve one word (per-word scorers only; grouping is a chapter pass).
    func resolve(_ ctx: WordPacingContext) -> WordPacing {
        var weight = PacingTunables.baseShare
        var multiplier = 1.0
        var hold = false
        for scorer in scorers {
            let c = scorer.contribution(for: ctx)
            weight += c.addedWeight
            multiplier *= c.multiplier
            hold = hold || c.hold
        }
        weight = clamp(weight * multiplier)
        return WordPacing(
            weight: weight, boundary: ctx.boundary, holds: hold, groupsWithNext: false
        )
    }

    /// Resolve a whole chapter's worth of contexts, then apply grouping. This
    /// is the one entry point the layout engine calls, off-main.
    func resolveChapter(_ contexts: [WordPacingContext]) -> [WordPacing] {
        var pacings = contexts.map(resolve)
        guard PacingTunables.groupingEnabled else { return pacings }
        applyGrouping(to: &pacings, contexts: contexts)
        return pacings
    }

    /// Grouping (ticket 18's third question): collapse easy adjacent runs into
    /// a single quick sweep. DECISION — grouping ships DISABLED by default
    /// (`groupingEnabled == false`), pending a taste pass; the mechanism is
    /// here and correct so the follow-up only flips the flag.
    ///
    /// Interaction with magnifier / click-to-scrub: grouping is TIMING-ONLY.
    /// Every word keeps its own LayoutWord frame (nothing is merged), so
    /// selection, magnification and click-to-scrub are untouched — the cursor
    /// still visits each word, just sweeps a run of easy words at
    /// `groupSweep`× their dwell so the run reads as one gesture.
    private func applyGrouping(to pacings: inout [WordPacing], contexts: [WordPacingContext]) {
        var i = 0
        let n = contexts.count
        while i < n {
            guard contexts[i].isEasy else { i += 1; continue }
            var j = i
            while j + 1 < n, contexts[j + 1].isEasy { j += 1 }
            if j - i + 1 >= PacingTunables.groupMinRun {
                for k in i...j {
                    pacings[k].weight = clamp(pacings[k].weight * PacingTunables.groupSweep)
                    pacings[k].groupsWithNext = k < j
                }
            }
            i = j + 1
        }
    }

    private func clamp(_ w: Double) -> Double {
        min(max(w, PacingTunables.minWeight), PacingTunables.maxWeight)
    }
}

// MARK: - Classification helpers (pure; used by the off-main layout pass)

enum PacingClassifier {
    /// Trailing-punctuation class, ignoring closing quotes/brackets — the same
    /// rule ticket 05 used, lifted out so the engine and layout share it.
    static func punctuation(of word: String) -> PunctuationClass {
        guard let last = word.unicodeScalars.reversed().first(where: {
            !CharacterSet(charactersIn: "\"')]»’”").contains($0)
        }) else { return .none }
        if CharacterSet(charactersIn: ".!?…").contains(last) { return .sentence }
        if CharacterSet(charactersIn: ",;:—–)").contains(last) { return .clause }
        return .none
    }

    /// Highest-precedence structural class for a body word.
    /// chapterEnd > sectionEnd > paragraphEnd > sentenceEnd.
    static func boundary(
        isChapterEnd: Bool, isSectionEnd: Bool, isParagraphEnd: Bool,
        punctuation: PunctuationClass
    ) -> PacingBoundary {
        if isChapterEnd { return .chapterEnd }
        if isSectionEnd { return .sectionEnd }
        if isParagraphEnd { return .paragraphEnd }
        if punctuation == .sentence { return .sentenceEnd }
        return .none
    }
}
