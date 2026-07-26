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
/// (in the same "beats" unit as today's curve, so WPM-scaled); `multiplier`
/// scales the folded weight; `addedDwellSeconds` adds a WALL-CLOCK pause on top
/// of the word's interval (a structural breath that must survive high WPM —
/// ticket 17's heading dwell); `hold` requests a playback hold at this word.
struct PacingContribution {
    var addedWeight: Double = 0
    var multiplier: Double = 1
    var addedDwellSeconds: Double = 0
    var hold: Bool = false

    static let none = PacingContribution()
}

/// Per-word input to the scorers. Pure value; built off-main.
struct WordPacingContext: Sendable {
    let features: WordFeatures
    let boundary: PacingBoundary
    let punctuation: PunctuationClass
    let isParagraphEnd: Bool
    /// Heading depth when `boundary == .heading` (0 = chapter title, 1 =
    /// section title); nil otherwise. Scales the heading dwell (ticket 17).
    var headingLevel: Int? = nil
    /// Wall-clock ENTRY beat (seconds) for a content block's first word — the
    /// "notice this" pause the cursor takes as it arrives at a box or a code
    /// listing (ticket 20). 0 for ordinary words. Wall-clock, not weight, so it
    /// survives high WPM exactly like the heading dwell.
    var blockEntryDwell: Double = 0
    /// Ticket 39: this word opens a block the reader should be left alone with
    /// (a code listing), so playback HOLDS here rather than timing a beat and
    /// moving on by itself.
    var blockEntryHolds: Bool = false
    /// Ticket 26's clause-attenuated importance — the exact number the word's
    /// bold ink was spent from. 0 for words that never went through the
    /// emphasis pass (synthetic headings, code lines), which is why
    /// `DifficultyScorer` falls back rather than trusting it blindly.
    var salience: Double = 0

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
        return PacingContribution(
            addedWeight: PacingTunables.difficultyStrength * Self.importance(of: ctx)
        )
    }

    /// 0 (effortless) … 1 (costly).
    ///
    /// Prefers the salience the emphasis pass already settled (ticket 26), so a
    /// word the page tells the reader to skim is also *paced* as skimmable —
    /// one importance source, two signals. Words that never went through that
    /// pass carry 0 and fall back to the isolated per-word curve.
    static func importance(of ctx: WordPacingContext) -> Double {
        ctx.salience > 0 ? ctx.salience : importance(of: ctx.features)
    }

    /// The isolated curve, which lives on `WordFeatures` (ticket 25) so pacing
    /// and bold length can never drift apart; only the floor is ours to tune.
    static func importance(of f: WordFeatures) -> Double {
        f.importance(floor: PacingTunables.functionWordFloor)
    }
}

/// Structural classes → wall-clock dwell and/or HOLD. This is where ticket 17's
/// boundary behavior lives.
///
/// Two mechanisms, deliberately separated:
///   • HOLD (section/chapter end, default ON) — playback stops ON the boundary
///     word until the reader nudges play, which resumes past it. A hard stop:
///     the direct answer to the 600-WPM "blows through the boundary" evidence.
///     A hold makes any extra dwell moot, so the end dwells default to 0.
///   • Wall-clock DWELL (heading, default a short breath) — a fixed pause in
///     SECONDS, NOT weight, so a heading breath doesn't shrink to nothing at
///     600 WPM (weight is WPM-scaled and clamped ≤ maxWeight ≈ 0.36s @ 600).
///     Heading dwell auto-resumes (mid-flow sub-headings shouldn't stall).
///     Scaled by heading level: a chapter title lingers longer than a section.
///
/// The section/chapter-end dwells are wall-clock too, exposing the ticket's
/// "long wait" alternative to a hard hold (set a dwell, turn the hold off).
struct StructuralScorer: PacingScorer {
    let name = "structural"
    func contribution(for ctx: WordPacingContext) -> PacingContribution {
        switch ctx.boundary {
        case .sectionEnd:
            PacingContribution(
                addedDwellSeconds: PacingTunables.sectionEndDwell,
                hold: PacingTunables.holdAtSectionEnd
            )
        case .chapterEnd:
            PacingContribution(
                addedDwellSeconds: PacingTunables.chapterEndDwell,
                hold: PacingTunables.holdAtChapterEnd
            )
        case .heading:
            PacingContribution(
                addedDwellSeconds: PacingTunables.headingDwell
                    * PacingTunables.headingLevelMultiplier(ctx.headingLevel),
                hold: PacingTunables.holdAtHeading
            )
        case .none, .sentenceEnd, .paragraphEnd:
            .none
        }
    }
}

/// Content-block entry beats (ticket 20): a wall-clock pause on a block's first
/// word so a box/code listing reads as a distinct thing to notice, not more
/// prose swept past. Seconds (not weight) so the beat holds at high WPM. Off
/// (0) for ordinary words, so the default prose feel is untouched.
struct BlockScorer: PacingScorer {
    let name = "block"
    func contribution(for ctx: WordPacingContext) -> PacingContribution {
        // Ticket 39: a code listing HOLDS. A timed beat is the wrong instrument
        // for it — how long a listing takes is a property of the listing and
        // the reader, not of a tunable, and the old behaviour (beat, then skip
        // the block automatically) meant the cursor moved on while the reader
        // was still on line two. A hold hands that decision back: the reader
        // presses on when they are done, exactly as at a section end.
        if ctx.blockEntryHolds {
            return PacingContribution(addedDwellSeconds: ctx.blockEntryDwell, hold: true)
        }
        return ctx.blockEntryDwell > 0
            ? PacingContribution(addedDwellSeconds: ctx.blockEntryDwell)
            : .none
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
        BlockScorer(),
    ])

    /// Resolve one word (per-word scorers only; grouping is a chapter pass).
    func resolve(_ ctx: WordPacingContext) -> WordPacing {
        var weight = PacingTunables.baseShare
        var multiplier = 1.0
        var dwellSeconds = 0.0
        var hold = false
        for scorer in scorers {
            let c = scorer.contribution(for: ctx)
            weight += c.addedWeight
            multiplier *= c.multiplier
            dwellSeconds += c.addedDwellSeconds
            hold = hold || c.hold
        }
        weight = clamp(weight * multiplier)
        return WordPacing(
            weight: weight, boundary: ctx.boundary, holds: hold,
            dwellSeconds: dwellSeconds, groupsWithNext: false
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
