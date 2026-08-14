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

/// Tunables for meaning-weighted bionic emphasis (ticket 25, implementing
/// ticket 15's research). Ticket 04 sized the bold prefix off character count
/// alone, so "the" and "heteroscedasticity" shouted equally and the emphasis
/// carried no information. Here bold length tracks how much a word *means*,
/// via the shared `WordFeatures.importance(floor:)` curve.
///
/// Measured on The Pragmatic Programmer (93k tokens) when this landed: mean
/// bold ink across the book fell from **43.7% → 32.2%**. The ticket's stated
/// fear — that a frequency rule would make the page *shoutier*, because
/// unknown words read as maximally rare — did not survive contact with the
/// numbers, and the backoffs in `WordFrequencyTable.lookup` are why (see the
/// `Resolution` doc there for the miss-rate measurement).
enum EmphasisTunables {
    /// Fraction of a word that would be bolded at maximum importance. Ticket
    /// 15 §5's coefficient: an importance-1.0 word gets half its letters bold,
    /// which is a shade more than ticket 04's 40% tail rule gave long words.
    static let maxBoldFraction = 0.5
    /// Importance floor — function words, numerals, and the commonest words.
    /// Not zero: ticket 04's wide-kern rhythm reads as stepping stones, and a
    /// word with no bold anchor at all punches a hole in that texture.
    static let importanceFloor = 0.15
    /// Letters that always stay bold. 0 permits fully unemphasised words —
    /// a bigger visual change than it sounds, since it removes the word's
    /// anchor entirely (ticket 25 decision 2; left at 1 for the taste pass).
    static let minimumBoldLetters = 1

    /// Snap the computed boundary to a syllable break where the hyphenation
    /// API offers one within `snapDistance` letters (ticket 15's rank-2 win:
    /// bold that ends mid-syllable fights the reader's own segmentation).
    static let snapToSyllables = true
    /// How far the boundary may move to reach a break. 1 keeps the snap
    /// honest — it nudges, it does not redraw the emphasis.
    static let snapDistance = 1

    /// Ink of the bold head at the importance floor, as a fraction of full
    /// ink. Length alone cannot make "of" or "the" recede — a 1-of-2-letter
    /// bold prefix is still half the word — so the lowest-meaning words also
    /// give up some ink. 1.0 disables the effect, restoring uniform head ink.
    static let minimumHeadInk = 0.72
    /// Importance at/above which the head is drawn at full ink.
    static let fullInkImportance = 0.45

    /// Bold-prefix length in significant letters for a word with `letters`
    /// significant characters and the given importance.
    static func boldLetters(letters: Int, importance: Double) -> Int {
        guard letters > 0 else { return 0 }
        let raw = Int((Double(letters) * maxBoldFraction * importance).rounded(.up))
        return min(max(raw, minimumBoldLetters), letters)
    }

    /// Head ink multiplier: full ink for words that carry meaning, easing to
    /// `minimumHeadInk` at the floor.
    static func headInk(importance: Double) -> Double {
        guard fullInkImportance > importanceFloor else { return 1 }
        let t = (importance - importanceFloor) / (fullInkImportance - importanceFloor)
        return minimumHeadInk + (1 - minimumHeadInk) * min(max(t, 0), 1)
    }

    // MARK: Which words are highlighted in full (ticket 26, second revision)
    //
    // A word gets every letter bolded when it is one of the most INFORMATIVE
    // words in its sentence; everything else gets ticket 04's flat bionic
    // prefix. "Informative" is measured two ways and the better one wins:
    //
    //   • keyness — how much more this book uses the word than English does
    //     (see `BookTermWeights`), which is what catches `programming`,
    //     `orthogonality`, `tensorflow`;
    //   • rarity — ticket 25's Zipf importance, which catches a word that is
    //     unusual anywhere, like `painting` in a book that never discusses it.
    //
    // Rarity is ignored for words the frequency table could not resolve. We do
    // not know those are rare, only that we could not look them up, and pricing
    // them as rare is exactly what made the first revision highlight our
    // lexical gaps instead of the book's ideas.

    /// Times a word must occur in a book before its rate is trusted. Below
    /// this, a single stray token in a short book looks like a term of art.
    static let minimumOccurrences = 3

    /// The rate an out-of-table word is *assumed* to have in general English,
    /// as a Zipf, when computing keyness. Deliberately far above
    /// `WordFrequencyTable.defaultZipf` (1.5): the compact table's misses are
    /// mostly ordinary English, not jargon, and charging them the rare rate let
    /// any table gap that appeared twice outrank the book's real subject.
    ///
    /// Measured: at 3.0, `unexpected` (14 occurrences, absent from the table)
    /// scored ABOVE `programming` (279 occurrences) in The Pragmatic
    /// Programmer. At 4.5 the order is `orthogonality` > `programming` >
    /// `ways` > `unexpected`, which is the order a reader would give.
    static let outOfTableExpectedZipf: Float = 4.5

    /// Keyness (a log10 ratio) that counts as fully salient. A word occurring
    /// 100× more often than English predicts is as topical as we need to know.
    static let keynessSpan = 2.0

    /// Salience a word must clear before it may be highlighted at all, however
    /// weak its sentence. Without it, a sentence made entirely of glue still
    /// bolds its best word and the page gains ink where there is no idea.
    ///
    /// 0.42 is where the sweep put it: at 0.38 the highlight set picks up
    /// *depends*, *simple*, *answer* — mid-frequency words that win only
    /// because nothing better is present.
    static let salienceFloor = 0.42

    /// Fraction of its sentence's best salience a word must reach to be
    /// highlighted alongside it. This is the part that reads context: a word is
    /// emphasised for standing out among the words around it, not for clearing
    /// an absolute bar, which is why `painting` can be highlighted next to
    /// `programming` while `events` is not highlighted next to `exceptions`.
    static let sentencePeakRatio = 0.55

    /// Most words one sentence may highlight. Long sentences otherwise parade.
    static let maxHighlightsPerSentence = 2

    /// Sentence-ending punctuation, for splitting a paragraph's tokens into the
    /// units salience is judged within.
    static let sentenceTerminators: Set<Character> = [".", "!", "?", ":", ";"]

    /// Superseded (ticket 26, first revision): the absolute importance bar.
    ///
    /// Kept only as the record of why the rule changed. Measured over 94,335
    /// tokens, importance was *bimodal*, not continuous: every word found in
    /// the frequency table topped out at **0.5317**, and every word missing
    /// from it scored exactly **0.9167** (`WordFrequencyTable.defaultZipf`),
    /// with nothing in between. So every threshold from 0.54 to 0.92 selected
    /// an identical 8,484 words (9.0%) and 0.93 selected none — the constant
    /// was inert, and **the highlight meant "not in our 6k word list", not
    /// "important"**. 100% of highlighted words resolved as `.unknown`.
    ///
    /// The demonstration that killed it: in a chapter about exceptions,
    /// *exceptions* is in the table and never highlighted, while
    /// `exceptions should be reserved for UNEXPECTED events` shouted the
    /// adjective. Under ticket 25's continuum a table miss cost one bold
    /// letter; under a binary rule it decided whether a word shouts, so the
    /// table's coverage gaps became the entire signal.
    static let supersededFullHighlightImportance = 0.72

    // MARK: Phrase-level salience (ticket 26, superseded)

    /// Ticket 25 scores each word in isolation, so a clause of middling words
    /// all bold middlingly and the reader gets no help picking the one that
    /// carries it. This attenuates each word by how far it falls short of the
    /// *best* word in its own clause, which is the reader's actual ask: "First
    /// we start with backpropagation" should spend its ink on one word.
    ///
    /// The rule only ever REMOVES ink — a word's salience can never exceed the
    /// importance ticket 25 already gave it (`rel <= 1`, so `pow(rel, c) <= 1`
    /// for `c >= 0`). That is deliberate and load-bearing: it means the page
    /// can only get calmer than the 32.2% ticket 25 measured, never shoutier,
    /// and it is why no new visual channel is needed — an attenuated word is
    /// rendered exactly like the function words ticket 25 already quietened,
    /// through the same `boldLetters`/`headInk` curves. Nothing composes on
    /// top of the magnifier or the amber sweep that did not already. Verified
    /// over 94,335 real tokens: zero words gained bold length or ink.
    ///
    /// **Off, and superseded.** The clause rule shipped, was measured, and
    /// then lost its job to `fullHighlightImportance` above.
    ///
    /// It worked exactly as designed — it just did not work *loudly enough*.
    /// Ticket 25's per-word rule already gave a clause's best word ~2.97× the
    /// mean loser's ink; this took it to 3.40×, and 3.40× turns out to be a
    /// ratio a reader does not notice. What capped it was never this curve but
    /// `minimumBoldLetters`/`minimumHeadInk` — an attenuated word already sat
    /// at ~1.0 bold letters, so there was nowhere further down to go.
    ///
    /// The revised model goes the other way instead: rather than pushing
    /// losers quieter within a clause, it makes winners *louder* absolutely.
    /// Turning this back on would make a word's treatment depend on its
    /// neighbours again, which the absolute bar exists to avoid — so it stays
    /// off unless the taste pass asks for clause-relative behaviour by name.
    static let phraseSalience = false
    /// How hard a clause's losers recede. 0 disables the rule and reproduces
    /// ticket 25 exactly (`pow(x, 0) == 1`) — which is what makes this safe to
    /// hand ticket 29's switcher as a third arm. 1.0 attenuates a word in
    /// linear proportion to its shortfall from the clause peak; higher values
    /// approach winner-take-all.
    ///
    /// 0.5 is the measured knee, not a taste guess. Swept over the same 94,335
    /// real tokens ticket 25 used, winner-to-loser ink and the share of tokens
    /// pinned at the floor go:
    ///
    ///     contrast   0.0    0.5    0.75   1.0    2.0
    ///     ratio      2.97×  3.40×  3.56×  3.66×  3.85×
    ///     at floor   47.7%  52.9%  57.1%  61.4%  72.0%
    ///
    /// Past 0.5 the ratio crawls while the floor crowds, which is the whole
    /// case for stopping here: a page where three quarters of the words are
    /// pinned at the same minimum has stopped ranking anything.
    static let phraseContrast = 0.5
    /// Longest run of words treated as one clause when punctuation does not
    /// arrive. Without a cap a 30-word sentence gets a single winner and reads
    /// starved; the cap gives long sentences more than one anchor.
    static let phraseMaxWords = 12

    /// Attenuates one word's importance toward the floor by its shortfall from
    /// `peak`, the highest importance in its clause.
    static func salience(importance: Double, peak: Double) -> Double {
        guard phraseSalience, phraseContrast > 0, peak > 0 else { return importance }
        let relative = min(importance / peak, 1)
        return max(importanceFloor, importance * pow(relative, phraseContrast))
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
    /// Speed a reader who has never touched the slider starts at. Lives here
    /// rather than in `ReadingView` because `ReadingPosition` needs the same
    /// number for a book opened for the first time, and two literals drift.
    /// A multiple of `sliderStep` so the slider can return to it exactly.
    static let defaultWPM: Double = 475
    /// Slider granularity, from `range.lowerBound`. `defaultWPM` must stay a
    /// multiple of this (offset from 100), or the first drag snaps off the
    /// default and the reader can never land back on it.
    static let sliderStep: Double = 5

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
    /// Ticket 39: playback stops when it reaches a code listing and waits for
    /// the reader, instead of pausing one beat and skipping the block on their
    /// behalf. `skipCodeBlocks` still governs what happens when they press on —
    /// the cursor resumes PAST the listing rather than sweeping it word by word,
    /// which bionic pacing through code was never going to do sensibly.
    static let holdAtCodeBlock = true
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

    // --- Content blocks (ticket 20) ---
    // Boxes are treated like mini-sections: a brief wall-clock ENTRY beat on the
    // block's first word (heading-style — longer when the box carries a label
    // like "TIP"/"Exercise 9" worth registering), then the body sweeps normally,
    // and the box's last item ends on a paragraph-style beat before prose
    // resumes. List items sweep normally with a small paragraph-style beat
    // between items. Code blocks: the cursor PAUSES on the block's first line
    // (a beat to notice the listing), then SKIPS past the rest of the run —
    // bionic pacing through code is nonsense (ticket 15), and the reader can
    // still click INTO the code to scrub/select. All wall-clock so the beats
    // survive high WPM. Skipping is a tunable (turn off to sweep code line-by-
    // line at the code cursor's leisure).
    /// Entry beat (seconds) on a box's first word when it has NO label.
    static let boxEntryDwell = 0.45
    /// Entry beat (seconds) on a labelled box's first word (TIP/Exercise/…) —
    /// a touch longer, the label is worth registering.
    static let boxLabelEntryDwell = 0.8
    /// Entry beat (seconds) the cursor rests on a code listing's first line
    /// before it skips past the block — "here's some code" (figure-style).
    static let codeEntryDwell = 0.7
    /// Entry beat (seconds) on the first word of a note at the foot of the page.
    /// Longer than a box's: the reader has just been taken out of the sentence
    /// they were in, and the beat is what tells them so.
    static let noteEntryDwell = 0.6
    /// When true (default), the pacing cursor jumps from a code block's first
    /// line straight to the word after the block instead of sweeping every
    /// line. The reader reads the code at leisure; a click lands the cursor
    /// inside it to scrub/select. Turn OFF to sweep code line-by-line.
    static let skipCodeBlocks = true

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
    /// Rendering/pacing role within the word's content block (ticket 20).
    /// `.body` sweeps + magnifies + bolds bionically as usual; `.code` is a
    /// whole verbatim monospace line — no bionic, no magnification — that the
    /// pacing cursor skips past (the reader can still click it to scrub/select).
    var role: WordRole = .body
    /// Index into `ChapterLayout.links` when this word sits inside a link
    /// label (ticket 48).
    ///
    /// Deliberately NOT a `WordRole` case: `role` is a single enum, and a link
    /// label can also be inline code — forcing that either/or would silently
    /// change `magnifies` and Focus Stream's monospace decision. Link-ness is
    /// something a word *also* is.
    var linkID: Int32? = nil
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

    /// Whether this word participates in Dock magnification: headings and code
    /// lines do not (ticket 20 — magnifying a whole code line is noise).
    var magnifies: Bool { !isHeading && role != .code && role != .attribution }

    var isLink: Bool { linkID != nil }
}

/// Rendering/pacing role of a laid-out word within its content block.
enum WordRole: UInt8, Sendable, Equatable {
    case body
    case inlineCode
    case code
    /// A quote's citation ("King Lear 1.4").
    ///
    /// Ticket 32 drew this as chrome, reasoning that an attribution is not
    /// prose and the pacing cursor should not sweep it at reading speed. The
    /// pacing half of that is right; the rest of it was too much. Chrome is
    /// invisible to `ChapterLayout.words`, which is the one list search lands
    /// in, selection sweeps over, and Copy reads from — so the citation could
    /// not be found, selected or copied, and the reader had no way to tell it
    /// apart from a rendering glitch.
    ///
    /// So it is a WORD with a role, exactly like `.code`: laid out and hit-
    /// testable, skipped by playback, excluded from magnification, and styled
    /// at build time rather than by the renderer.
    case attribution
}

/// Chrome drawn behind/around a content block (ticket 20) — the card for a box,
/// the left rule for a quote, the inset panel for code, and a list item's
/// marker glyph. Positioned in chapter-column coordinates like everything else.
struct LayoutDecoration: Sendable, Identifiable {
    enum Kind: Sendable {
        case box(label: String?)
        case quote
        /// A plate's or table's number ("PLATE I.", "FIGURE 2.1"), set above the
        /// legend it belongs to. Chrome rather than a word for the same reason a
        /// box's label is: it names the block, it isn't a sentence in it.
        case kicker(String)
        /// The short hairline a press rules above the notes at the foot of a
        /// page — the one mark that says "the page has ended and this is the
        /// apparatus".
        case noteRule
        /// A note's number, set in the gutter beside the note it opens.
        case noteMarker(String)
        /// A quote's citation (ticket 32). Drawn as chrome rather than flowed
        /// as words, following the box label: an attribution is not prose, and
        /// the pacing cursor should not sweep it as if the reader were meant
        /// to read "King Lear 1.4" at 300 words a minute.
        case attribution(String)
        case code
        case listMarker(String)
        /// Shaded row and column rules behind a semantic table grid.
        /// `dividers` are the rule offsets in the row's own space, because
        /// columns are sized to their content and are not evenly spaced.
        case tableRow(header: Bool, dividers: [CGFloat])
    }
    let id: Int
    let kind: Kind
    let frame: CGRect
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

/// One data row retained for Focus Stream, which cannot show a column grid.
/// Its word range maps the pacing cursor back to the row's labeled values.
struct LayoutTableRow: Sendable {
    let wordRange: Range<Int>
    let headers: [String]
    let cells: [String]
}

/// A block Focus Stream renders WHOLE instead of streaming word-by-word.
/// A code listing read one line per beat loses its shape; a display formula
/// read one symbol per beat loses its meaning. When the cursor is inside one
/// of these ranges the stream swaps the word carousel for a full render —
/// the same contract `LayoutTableRow` already established for tables.
struct LayoutFullBlock: Sendable {
    enum Kind: Sendable, Equatable {
        case code
        case formula
    }
    let kind: Kind
    let wordRange: Range<Int>
}

struct ChapterLayout: Sendable {
    let chapterID: String
    /// The layout spec these frames were built for — the view must render
    /// with this (not the current spec) so frames always match.
    let spec: ColumnLayoutSpec
    let words: [LayoutWord]
    let blocks: [LayoutBlock]
    /// Content-block chrome (box cards, quote rules, code panels, list markers).
    let decorations: [LayoutDecoration]
    let lines: [LayoutLine]
    let tableRows: [LayoutTableRow]
    /// Blocks Focus Stream renders whole (code listings, display formulas).
    var fullBlocks: [LayoutFullBlock] = []
    /// Full column height (includes top/bottom insets).
    let totalHeight: CGFloat
    /// Destinations for this chapter's link words (ticket 48), carried over
    /// from the `BuiltChapter` that minted the ids.
    var links: LinkTable = LinkTable()

    var wordCount: Int { words.count }

    func frame(ofWord index: Int) -> CGRect? {
        guard words.indices.contains(index) else { return nil }
        return words[index].frame
    }

    /// Where the word at `index` points, if anywhere.
    func destination(ofWord index: Int) -> LinkDestination? {
        guard words.indices.contains(index), let id = words[index].linkID else { return nil }
        return links[id]
    }

    /// The contiguous run of words sharing this word's link id — the underline
    /// unit, and the thing an activation is "on".
    ///
    /// A multi-word label falls out of this, and so does a label split across
    /// a line break: the run is found by id, not by line, and the drawing pass
    /// groups it by line afterwards.
    func linkRun(containing index: Int) -> Range<Int>? {
        guard words.indices.contains(index), let id = words[index].linkID else { return nil }
        var lower = index
        while lower > 0, words[lower - 1].linkID == id { lower -= 1 }
        var upper = index
        while upper + 1 < words.count, words[upper + 1].linkID == id { upper += 1 }
        return lower..<(upper + 1)
    }

    func tableRow(containing wordIndex: Int) -> LayoutTableRow? {
        tableRows.first { $0.wordRange.contains(wordIndex) }
    }

    /// The code listing or display formula the cursor is inside, if any —
    /// Focus Stream renders it whole instead of streaming its words.
    func fullBlock(containing wordIndex: Int) -> LayoutFullBlock? {
        fullBlocks.first { $0.wordRange.contains(wordIndex) }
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

    /// The line indices whose word ranges intersect `window` — the unit the
    /// renderer diffs at (ticket 21: one Equatable ColumnLineView per line
    /// instead of one view per word). Windows produced by
    /// `wordRange(intersecting:)` are always line-aligned, so this is an
    /// exact cover, not an approximation. O(log lines).
    func lineRange(covering window: Range<Int>) -> Range<Int> {
        guard !lines.isEmpty, !window.isEmpty else { return 0..<0 }
        // First line whose word range reaches the window.
        var lo = 0, hi = lines.count
        while lo < hi {
            let mid = (lo + hi) / 2
            if lines[mid].wordRange.upperBound <= window.lowerBound {
                lo = mid + 1
            } else {
                hi = mid
            }
        }
        let first = lo
        // One past the last line whose word range starts inside the window.
        hi = lines.count
        while lo < hi {
            let mid = (lo + hi) / 2
            if lines[mid].wordRange.lowerBound < window.upperBound {
                lo = mid + 1
            } else {
                hi = mid
            }
        }
        return first..<lo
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

    /// The sentence containing `index`, as a global word range (ticket 42) —
    /// the primitive behind the paused-sentence wash and the tiered Left
    /// Arrow. Computed on demand rather than baked into `LayoutWord`: it is
    /// O(sentence) and only ever runs when playback STOPS, never per frame.
    ///
    /// The walk is over `pacing.boundary`, not over punctuation, and that is
    /// the whole trick. `PacingBoundary` is already the resolved, highest-
    /// precedence structural class of every word (`PacingClassifier.boundary`),
    /// so `!= .none` means "something ends here" — a sentence, a paragraph, a
    /// section, a chapter, or a heading stop. Walking back to the first word
    /// after such a word therefore stops at a paragraph break even though the
    /// coarser class SHADOWS the sentence class there, which a punctuation
    /// re-scan would have got wrong (a paragraph's first word would have found
    /// the previous paragraph's full stop and washed across the gap).
    ///
    /// Returns nil for anything that is not a body word: headings have no
    /// sentence, and a `.code` word is a whole verbatim source line whose
    /// trailing `;` or `)` is not punctuation (ticket 20).
    /// Words the sentence walk will travel in each direction before giving up.
    /// Well past any real sentence; small enough that the pathological case
    /// costs nothing.
    static let sentenceWalkLimit = 120

    func sentenceRange(containing index: Int) -> Range<Int>? {
        guard words.indices.contains(index) else { return nil }
        let word = words[index]
        guard !word.isHeading,
              word.role == .body || word.role == .inlineCode else { return nil }
        let section = word.sectionIndex

        // Both walks are capped. Extraction can produce a long run carrying no
        // terminator at all (a table flattened to prose, a stretch of list
        // items), and the honest answer there is "no sentence" — a wash over
        // 200 words is not a unit anyone is about to re-read, it just looks
        // like the page broke. Bailing also keeps this bounded no matter how
        // often the view body re-evaluates while paused.
        var start = index
        while start > 0, index - start < Self.sentenceWalkLimit {
            let prev = words[start - 1]
            guard (prev.role == .body || prev.role == .inlineCode),
                  prev.sectionIndex == section,
                  prev.pacing.boundary == .none else { break }
            start -= 1
        }
        guard index - start < Self.sentenceWalkLimit else { return nil }

        // Forward to the terminator inclusive: the word that ENDS the sentence
        // carries the boundary, so it belongs to the wash.
        var end = index
        while end + 1 < words.count, end - index < Self.sentenceWalkLimit,
              words[end].pacing.boundary == .none {
            let next = words[end + 1]
            guard (next.role == .body || next.role == .inlineCode),
                  next.sectionIndex == section else { break }
            end += 1
        }
        guard end - index < Self.sentenceWalkLimit else { return nil }
        return start..<(end + 1)
    }
}

// MARK: - Layout spec

struct ColumnLayoutSpec: Hashable, Sendable {
    var fontSize: CGFloat
    var columnWidth: CGFloat
    var dark: Bool
    /// Ticket 29. The layout engine keys its cache on `(chapterID, spec)`, and
    /// a chapter id says nothing about emphasis — so without this a Meaning
    /// build would be handed the widths measured for the Classic one, and
    /// every glyph after the first bold run would sit wrong. Mode changes
    /// glyph widths, so it belongs in the layout identity, not beside it.
    var mode: ReadingMode = .fallback
    var typography: TypographyPreset = .fallback

    var lineSpacing: CGFloat { fontSize * 0.58 }
    var paragraphSpacing: CGFloat { lineSpacing * 1.6 }

    // --- Heading rhythm (ticket 36) ---
    //
    // These were three bare multipliers of `lineSpacing` inline in the build
    // pass, and they added up to a heading with LESS air around it than two
    // ordinary paragraphs have between them: at 25pt the gap above a section
    // title was 14.5pt and the gap below 15.6pt, against a paragraph-to-
    // paragraph 23.2pt. So the one element on the page whose whole job is to
    // separate was the most crowded thing on it, and a title read as glued to
    // the prose beneath it.
    //
    // The rule now is stated rather than tuned: a heading always gets more air
    // than a paragraph break, and always more above than below — more above
    // because the break from the previous section is the bigger one, more
    // below only than a paragraph break, because a heading still belongs to
    // the text it introduces. Everything derives from `paragraphSpacing`, so
    // the relationship holds at every font size instead of at 25pt alone.

    /// Space above a section title — the largest break the page has below a
    /// chapter opening.
    var headingSpaceAbove: CGFloat { paragraphSpacing * 1.5 }
    /// Space below a section title. Smaller than `headingSpaceAbove` on
    /// purpose, but no longer smaller than a paragraph break.
    var headingSpaceBelow: CGFloat { paragraphSpacing * 0.9 }
    /// Space below the chapter title, which is the biggest type on the page
    /// (1.9×) and so needs the most room under it.
    var chapterTitleSpaceBelow: CGFloat { paragraphSpacing * 1.8 }
    /// Space between the kicker and the chapter title it labels. They are one
    /// unit, so this is the page's tightest gap — but it scales, where the
    /// flat 14pt it replaces was a third of the whole gap at 15pt type.
    var kickerSpaceBelow: CGFloat { lineSpacing * 0.9 }
    /// Word gap: matches the reading view's wide-gap language
    /// (space width is measured; kern 0.28×size added on top).
    var extraKern: CGFloat { fontSize * 0.28 }
    /// Breathing room baked into the column coordinates.
    /// Keeps the full opening title clear of the clipped scroll surface.
    var topInset: CGFloat { max(fontSize * 1.6, 32) }
    var bottomInset: CGFloat { fontSize * 3 }

    // --- Content-block geometry (ticket 20) ---
    /// Left indent for indented blocks (quotes, boxes, code, and the list text
    /// column past its marker gutter).
    var blockIndent: CGFloat { fontSize * 1.35 }
    /// A real hanging indent: enough gutter for multi-digit markers, with all
    /// wrapped lines returning to the text edge rather than the marker.
    var listGutter: CGFloat { fontSize * 1.7 }
    /// Inner padding of a box card (also the code inset padding).
    var boxPadding: CGFloat { fontSize * 0.7 }
    /// Vertical rhythm between successive list items (roomier than a wrapped
    /// line, tighter than a paragraph — a comfortable inter-item beat).
    var itemSpacing: CGFloat { lineSpacing * 1.15 }
    /// Height reserved above a labelled box's body for its header row.
    var boxLabelHeight: CGFloat { fontSize * 1.35 }
    /// Height of one citation line below a quote (ticket 32; flowed as real
    /// words since ticket 39).
    var attributionHeight: CGFloat { fontSize * 1.5 }
    /// Type size of a quote's citation — smaller than the quote it credits.
    var attributionSize: CGFloat { fontSize * 0.78 }
    /// Line advance for a verbatim code line (no wrapping/paragraph spacing).
    var codeLineHeight: CGFloat { (fontSize * ReadingTypeScale.code) * 1.5 }
    /// Type size of a note at the foot of the page, or a plate's legend.
    var asideSize: CGFloat { fontSize * ReadingTypeScale.aside }
    /// Gutter a note's number is set in, to the left of the note's own measure.
    var noteGutter: CGFloat { fontSize * 1.4 }
    var tableCellPadding: CGFloat { max(fontSize * 0.45, 7) }
    var tableRowSpacing: CGFloat { max(fontSize * 0.28, 5) }
    /// Average column width below which a grid stops being readable and the
    /// table is drawn as labeled cards instead.
    var tableMinimumColumnWidth: CGFloat { max(fontSize * 6.2, 104) }
    /// Floor for one column once the grid shares its width out by content.
    /// A column carrying two words should not be squeezed to nothing just
    /// because the column beside it carries a paragraph.
    var tableMinimumCellWidth: CGFloat { max(fontSize * 3.6, 62) }
    var chapterTitleScale: CGFloat { typography == .technical ? 2.15 : 1.9 }
    var sectionTitleScale: CGFloat { typography == .technical ? 1.48 : 1.25 }
}

extension ColumnLayoutSpec {
    /// Widest the column ever gets, however large the window.
    static let maxColumnWidth: CGFloat = 720
    static let technicalMaxColumnWidth: CGFloat = 880

    /// THE derivation of a spec from the three things that vary (ticket 27).
    ///
    /// This used to live inline in `ReadingView.layoutSpec`, which was fine
    /// while the reading view was the only thing that laid a chapter out. It
    /// no longer is: `BookPreparer` warms a chapter *before* any view exists,
    /// and a warm keyed on even a slightly different width is worse than no
    /// warm at all — the reader waits for a layout that then misses the cache.
    /// One function, both callers.
    init(
        fontSize: CGFloat, pageWidth: CGFloat, dark: Bool,
        mode: ReadingMode = .fallback,
        typography: TypographyPreset = .fallback
    ) {
        let maximum = typography == .technical
            ? Self.technicalMaxColumnWidth : Self.maxColumnWidth
        let ems: CGFloat = typography == .technical ? 43 : 34
        self.init(
            fontSize: fontSize,
            columnWidth: min(fontSize * ems, maximum, pageWidth).rounded(),
            dark: dark,
            mode: mode,
            typography: typography
        )
    }
}

/// The last width the reading surface was measured at, remembered across
/// launches (ticket 27).
///
/// This is a **cache hint, not a preference**: nothing shows it, nothing lets
/// you set it, and being wrong costs exactly one cache miss (the reader gets
/// today's fade-in). It lives in `UserDefaults` beside `ClaudeBinaryPath`
/// rather than in the store, precisely because it is not a setting and not
/// per-book — it describes the window, which the reader may resize between
/// any two sessions. Type size, which *is* a per-book preference, went the
/// other way onto `ReadingPosition` next to `wordsPerMinute`.
enum ReadingViewportMemory {
    private static let widthKey = "ReadingViewportWidth"

    /// nil until the reader has opened a book once on this machine — the
    /// first import of a fresh install therefore can't pre-warm the layout
    /// (it still pre-warms the build, which is the expensive half).
    static var pageWidth: CGFloat? {
        let stored = UserDefaults.standard.double(forKey: widthKey)
        return stored > 60 ? CGFloat(stored) : nil
    }

    static func remember(pageWidth: CGFloat) {
        guard pageWidth > 60 else { return }
        // Only rewrite on a real change; this is called from a geometry
        // callback that fires on every live resize frame.
        if let current = Self.pageWidth, abs(current - pageWidth) < 1 { return }
        UserDefaults.standard.set(Double(pageWidth), forKey: widthKey)
    }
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
        let started = ContinuousClock.now
        let result = await Task.detached(priority: .userInitiated) {
            Self.build(chapter, spec: spec)
        }.value
        // The map carried "is the chapter seam actually felt?" as a taste
        // question for a long time. It is a number, and this is where the
        // number lives — a cache MISS is the whole cost of crossing a seam.
        #if DEBUG
        let elapsed = ContinuousClock.now - started
        let ms = Double(elapsed.components.seconds) * 1000
            + Double(elapsed.components.attoseconds) / 1e15
        print(String(format: "[layout] miss %@ words=%d %.0fms",
                     chapter.sourceID, result.wordCount, ms))
        #endif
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
    private static func monoFont(size: CGFloat) -> NSFont {
        NSFont.monospacedSystemFont(ofSize: size, weight: .regular)
    }
    #else
    private static func serifFont(size: CGFloat, weight: UIFont.Weight) -> UIFont {
        let sys = UIFont.systemFont(ofSize: size, weight: weight)
        guard let desc = sys.fontDescriptor.withDesign(.serif) else { return sys }
        return UIFont(descriptor: desc, size: size)
    }
    private static func monoFont(size: CGFloat) -> UIFont {
        UIFont.monospacedSystemFont(ofSize: size, weight: .regular)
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
        let inlineMono = monoFont(size: spec.fontSize * ReadingTypeScale.inlineCode)

        // ascender is positive, descender negative on both platforms.
        let lineHeight = ceil(regular.ascender - regular.descender)
        let lineAdvance = lineHeight + spec.lineSpacing

        // NSAttributedString.Key.font ("NSFont") is what CoreText reads too.
        let spaceWidth = lineWidth(NSAttributedString(
            string: " ", attributes: [.font: regular]
        ))
        let gap = spaceWidth + spec.extraKern

        // Keyed on the bold split as well as the word: ticket 26 lets the same
        // word bold differently in different clauses, so a bare-string key
        // would hand the second "the" on a page the first one's width and
        // drift every glyph after it out of its frame.
        struct WidthKey: Hashable {
            let word: String
            let boldCount: Int
            let inlineCode: Bool
        }
        var widthCache: [WidthKey: CGFloat] = [:]
        func measure(_ word: String, boldCount: Int, inlineCode: Bool) -> CGFloat {
            let key = WidthKey(
                word: word, boldCount: boldCount, inlineCode: inlineCode
            )
            if let w = widthCache[key] { return w }
            if inlineCode {
                let w = lineWidth(NSAttributedString(
                    string: word, attributes: [.font: inlineMono]
                ))
                widthCache[key] = w
                return w
            }
            let attr = NSMutableAttributedString(
                string: word,
                attributes: [.font: regular]
            )
            // The split the renderer actually drew, carried from the build pass
            // rather than re-derived — see `Bionic.WordEmphasis`.
            if boldCount > 0,
               let boldEnd = word.index(
                   word.startIndex, offsetBy: boldCount, limitedBy: word.endIndex
               ) {
                let boldRange = NSRange(word.startIndex..<boldEnd, in: word)
                if boldRange.length > 0 {
                    attr.addAttribute(.font, value: bold, range: boldRange)
                }
            }
            let w = lineWidth(attr)
            widthCache[key] = w
            return w
        }

        // Verbatim code lines are set in the same monospace face ChapterBuilder
        // built them with (size × ReadingTypeScale.code), so measured widths
        // match what is drawn.
        let monoRegular = monoFont(size: spec.fontSize * ReadingTypeScale.code)
        // Ticket 39: a citation is set smaller and italic, so it needs its own
        // metric — the body measure would leave every glyph in a frame wider
        // than the ink drawn inside it.
        let attributionFont = serifFont(size: spec.attributionSize, weight: .regular)
        func measureAttribution(_ word: String) -> CGFloat {
            lineWidth(NSAttributedString(
                string: word.isEmpty ? " " : word, attributes: [.font: attributionFont]
            ))
        }

        func measureMono(_ line: String) -> CGFloat {
            lineWidth(NSAttributedString(
                string: line.isEmpty ? " " : line, attributes: [.font: monoRegular]
            ))
        }

        // Notes and legends are bionic prose like any other, just set smaller —
        // so they need the same bold/regular measure, taken with their own pair
        // of fonts.
        let asideRegular = serifFont(size: spec.asideSize, weight: .regular)
        let asideBold = serifFont(size: spec.asideSize, weight: .bold)
        let asideInlineMono = monoFont(size: spec.asideSize * ReadingTypeScale.inlineCode)
        var asideWidths: [WidthKey: CGFloat] = [:]
        func measureAside(_ word: String, boldCount: Int, inlineCode: Bool) -> CGFloat {
            let key = WidthKey(
                word: word, boldCount: boldCount, inlineCode: inlineCode
            )
            if let w = asideWidths[key] { return w }
            if inlineCode {
                let w = lineWidth(NSAttributedString(
                    string: word, attributes: [.font: asideInlineMono]
                ))
                asideWidths[key] = w
                return w
            }
            let attr = NSMutableAttributedString(
                string: word, attributes: [.font: asideRegular]
            )
            if boldCount > 0,
               let boldEnd = word.index(
                   word.startIndex, offsetBy: boldCount, limitedBy: word.endIndex
               ) {
                let boldRange = NSRange(word.startIndex..<boldEnd, in: word)
                if boldRange.length > 0 {
                    attr.addAttribute(.font, value: asideBold, range: boldRange)
                }
            }
            let w = lineWidth(attr)
            asideWidths[key] = w
            return w
        }

        /// The metrics one flowing unit is measured and stacked with. Body prose
        /// uses the reading size; an aside its own smaller one.
        struct FlowMetrics {
            let measure: (String, Int, Bool) -> CGFloat
            let lineHeight: CGFloat
            let lineAdvance: CGFloat
            let gap: CGFloat
        }
        let bodyMetrics = FlowMetrics(
            measure: measure, lineHeight: lineHeight, lineAdvance: lineAdvance, gap: gap
        )
        let asideLineHeight = ceil(asideRegular.ascender - asideRegular.descender)
        let asideMetrics = FlowMetrics(
            measure: measureAside,
            lineHeight: asideLineHeight,
            lineAdvance: asideLineHeight + spec.lineSpacing * 0.8,
            gap: lineWidth(NSAttributedString(string: " ", attributes: [.font: asideRegular]))
                + spec.asideSize * 0.28
        )
        let tableSize = spec.fontSize * 0.82
        let tableRegular = serifFont(size: tableSize, weight: .regular)
        let tableBold = serifFont(size: tableSize, weight: .semibold)
        let tableLineHeight = ceil(tableRegular.ascender - tableRegular.descender)
        var tableWidths: [WidthKey: CGFloat] = [:]
        func measureTable(_ word: String, boldCount: Int, inlineCode: Bool) -> CGFloat {
            let key = WidthKey(
                word: word, boldCount: boldCount, inlineCode: inlineCode
            )
            if let width = tableWidths[key] { return width }
            let font = inlineCode
                ? monoFont(size: tableSize * ReadingTypeScale.inlineCode)
                : (boldCount > 0 ? tableBold : tableRegular)
            let width = lineWidth(NSAttributedString(
                string: word, attributes: [.font: font]
            ))
            tableWidths[key] = width
            return width
        }
        let tableMetrics = FlowMetrics(
            measure: measureTable,
            lineHeight: tableLineHeight,
            lineAdvance: tableLineHeight + spec.tableRowSpacing,
            gap: lineWidth(NSAttributedString(
                string: " ", attributes: [.font: tableRegular]
            )) + tableSize * 0.18
        )

        // Header / title metrics (measured with the fonts the view uses).
        let titleFont = serifFont(size: spec.fontSize * spec.chapterTitleScale, weight: .bold)
        let sectionFont = serifFont(size: spec.fontSize * spec.sectionTitleScale, weight: .semibold)
        let kickerHeight: CGFloat = 16

        var words: [LayoutWord] = []
        // Per-word pacing inputs gathered during layout; resolved into
        // `WordPacing` in one off-main pass after the whole chapter is laid out
        // (grouping needs neighbor context, boundaries need lookahead).
        // `headingLevel` is non-nil for the synthetic heading words (ticket 17);
        // `entryDwell` is the wall-clock block-entry beat (ticket 20).
        // `salience` is ticket 26's clause-attenuated importance — the same
        // number the bold ink was spent from, so pacing and emphasis cannot
        // disagree about which word carries a clause (ticket 26 decision 5).
        // Nothing reads it while `PacingTunables.difficultyStrength` is 0.
        var pacingInputs: [(
            features: WordFeatures, punct: PunctuationClass,
            paraEnd: Bool, headingLevel: Int?, entryDwell: Double, salience: Double
        )] = []
        var blocks: [LayoutBlock] = []
        var decorations: [LayoutDecoration] = []
        var lines: [LayoutLine] = []
        var tableRows: [LayoutTableRow] = []
        var fullBlocks: [LayoutFullBlock] = []
        var blockID = 0
        var decorationID = 0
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
                features: .neutral, punct: .none, paraEnd: false,
                headingLevel: level, entryDwell: 0, salience: 0
            ))
            lines.append(LayoutLine(
                minY: frame.minY, maxY: frame.maxY, wordRange: idx..<(idx + 1)
            ))
            lineIndex += 1
            return idx
        }

        // Break a slice that cannot fit its measure on a line of its own into
        // pieces that can. Wrapping only ever moves a word to the next line, so
        // without this a single long token — a URL, a dotted identifier, a
        // German compound — is placed at its full width and runs straight over
        // whatever sits to its right. In a table that is the neighbouring cell.
        //
        // The cut prefers the token's own punctuation, so a URL breaks after a
        // slash or a dot the way a reader expects; a blind character cut is the
        // fallback for a run with no seam in it. Returns `[slice]` untouched —
        // and after a single memoized measure — for the overwhelming majority
        // of words, which fit.
        func fittingSlices(
            _ slice: WordSlice, width: CGFloat, metrics: FlowMetrics
        ) -> [WordSlice] {
            guard width > 0,
                  metrics.measure(slice.plain, slice.boldCount, slice.inlineCode) > width
            else { return [slice] }
            let chars = Array(slice.plain)
            guard chars.count > 1 else { return [slice] }

            var pieces: [Range<Int>] = []
            var start = 0
            while start < chars.count {
                // Widest prefix of chars[start...] that still fits, plus the
                // last seam inside it we would rather break on.
                var fitEnd = start + 1
                var seam = start
                var end = start + 1
                while end <= chars.count {
                    let piece = String(chars[start..<end])
                    let bold = max(0, min(end, slice.boldCount) - start)
                    if end > start + 1,
                       metrics.measure(piece, bold, slice.inlineCode) > width { break }
                    fitEnd = end
                    if end < chars.count, Self.breaksAfter.contains(chars[end - 1]) {
                        seam = end
                    }
                    end += 1
                }
                let cut = seam > start ? seam : fitEnd
                pieces.append(start..<cut)
                start = cut
            }
            guard pieces.count > 1 else { return [slice] }

            let text = slice.text.characters
            return pieces.map { range in
                let lower = text.index(text.startIndex, offsetBy: range.lowerBound)
                let upper = text.index(text.startIndex, offsetBy: range.upperBound)
                return WordSlice(
                    text: AttributedString(slice.text[lower..<upper]),
                    plain: String(chars[range]),
                    boldCount: max(0, min(range.upperBound, slice.boldCount) - range.lowerBound),
                    salience: slice.salience,
                    inlineCode: slice.inlineCode,
                    // Every piece of a split link stays part of the same link,
                    // which is what gives a wrapped URL a rule on each line.
                    linkID: slice.linkID
                )
            }
        }

        // Lay one FLOWING (wrapping) text unit — a paragraph, a quote/box/list
        // item — at [indentX, indentX+width]. Applies `entryDwell` (the block-
        // entry beat) to its first word and, when `unitEnd`, a paragraph-style
        // beat to its last. Returns whether it produced any words. Advances `y`
        // to the bottom of its last line; the caller adds inter-item/-block gaps.
        @discardableResult
        func flowUnit(
            _ paragraph: BuiltParagraph, indentX: CGFloat, width: CGFloat,
            sectionIndex: Int, unitEnd: Bool, entryDwell: Double,
            metrics: FlowMetrics? = nil
        ) -> Bool {
            let metrics = metrics ?? bodyMetrics
            let lineHeight = metrics.lineHeight
            let slices = wordSlices(of: paragraph).flatMap {
                fittingSlices($0, width: width, metrics: metrics)
            }
            guard !slices.isEmpty else { return false }
            var x: CGFloat = 0
            var lineStartWord = words.count
            var firstWord = true
            for (i, slice) in slices.enumerated() {
                let w = metrics.measure(
                    slice.plain, slice.boldCount, slice.inlineCode
                )
                if x > 0, x + w > width {
                    lines.append(LayoutLine(
                        minY: y, maxY: y + lineHeight,
                        wordRange: lineStartWord..<words.count
                    ))
                    lineIndex += 1
                    lineStartWord = words.count
                    x = 0
                    y += metrics.lineAdvance
                }
                words.append(LayoutWord(
                    id: words.count, text: slice.text, plain: slice.plain,
                    frame: CGRect(x: indentX + x, y: y, width: w, height: lineHeight),
                    line: lineIndex, sectionIndex: sectionIndex,
                    role: slice.inlineCode ? .inlineCode : .body,
                    linkID: slice.linkID,
                    pacing: .neutral
                ))
                pacingInputs.append((
                    features: WordFeatureStore.shared.features(for: slice.plain),
                    punct: PacingClassifier.punctuation(of: slice.plain),
                    paraEnd: unitEnd && i == slices.count - 1,
                    headingLevel: nil,
                    entryDwell: firstWord ? entryDwell : 0,
                    salience: slice.salience
                ))
                firstWord = false
                x += w + metrics.gap
            }
            lines.append(LayoutLine(
                minY: y, maxY: y + lineHeight, wordRange: lineStartWord..<words.count
            ))
            lineIndex += 1
            y += lineHeight
            return true
        }

        // Ticket 39: lay a quote's citation as real, wrapping WORDS.
        //
        // It used to be a `LayoutDecoration`, which made it invisible to
        // `ChapterLayout.words` — the single list that search lands in,
        // selection sweeps and Copy reads. So the one line on the page naming
        // the source could not be found, selected or copied. Flowing it fixes
        // all three at once, because all three are built on words.
        //
        // The em dash is prepended here rather than drawn by the renderer, so
        // what the reader selects is what they see. It rides on the first word
        // so it can never be selected alone.
        func layoutAttribution(
            _ text: String, indentX: CGFloat, width: CGFloat, sectionIndex: Int
        ) {
            let pieces = text.split(separator: " ").map(String.init)
            guard !pieces.isEmpty else { return }
            let words_ = ["\u{2014} " + pieces[0]] + pieces.dropFirst()

            y += spec.lineSpacing * 0.5
            let height = ceil(attributionFont.ascender - attributionFont.descender)
            var x: CGFloat = 0
            var lineStartWord = words.count
            for piece in words_ {
                let w = measureAttribution(piece)
                if x > 0, x + w > width {
                    lines.append(LayoutLine(
                        minY: y, maxY: y + height, wordRange: lineStartWord..<words.count
                    ))
                    lineIndex += 1
                    lineStartWord = words.count
                    x = 0
                    y += height + spec.lineSpacing * 0.5
                }
                words.append(LayoutWord(
                    id: words.count,
                    text: Bionic.buildCitationWord(
                        piece, size: spec.attributionSize,
                        scheme: spec.dark ? .dark : .light
                    ),
                    plain: piece,
                    frame: CGRect(x: indentX + x, y: y, width: w, height: height),
                    line: lineIndex, sectionIndex: sectionIndex,
                    role: .attribution, pacing: .neutral
                ))
                pacingInputs.append((
                    features: WordFeatureStore.shared.features(for: piece),
                    punct: .none, paraEnd: false, headingLevel: nil,
                    entryDwell: 0, salience: 0
                ))
                x += w + gap * 0.6
            }
            lines.append(LayoutLine(
                minY: y, maxY: y + height, wordRange: lineStartWord..<words.count
            ))
            lineIndex += 1
            y += height
        }

        // Lay a code block as verbatim monospace lines (ticket 20): one word per
        // source line (kept whole so indentation/spacing survive), NO bionic, its
        // own non-wrapping layout line. Marks the first line with the code-entry
        // beat and the last with a paragraph-style boundary so a checkpoint drops
        // just past the block. Draws the inset code panel behind the lines.
        func layoutCodeBlock(_ block: BuiltBlock, sectionIndex: Int) {
            let pad = spec.boxPadding
            let innerX = spec.blockIndent
            let panelTop = y
            let blockStartWord = words.count
            y += pad * 0.6
            for (i, item) in block.items.enumerated() {
                let slices = wordSlices(of: item.paragraph)
                guard let slice = slices.first else { continue }
                let w = measureMono(slice.plain)
                words.append(LayoutWord(
                    id: words.count, text: slice.text, plain: slice.plain,
                    frame: CGRect(x: innerX, y: y, width: max(w, 1), height: spec.codeLineHeight),
                    line: lineIndex, sectionIndex: sectionIndex, role: .code, pacing: .neutral
                ))
                pacingInputs.append((
                    features: .neutral, punct: .none,
                    paraEnd: i == block.items.count - 1,
                    headingLevel: nil,
                    entryDwell: i == 0 ? PacingTunables.codeEntryDwell : 0,
                    salience: 0
                ))
                lines.append(LayoutLine(
                    minY: y, maxY: y + spec.codeLineHeight,
                    wordRange: (words.count - 1)..<words.count
                ))
                lineIndex += 1
                y += spec.codeLineHeight
            }
            y += pad * 0.6
            decorations.append(LayoutDecoration(
                id: decorationID, kind: .code,
                frame: CGRect(
                    x: innerX - pad, y: panelTop,
                    width: spec.columnWidth - (innerX - pad), height: y - panelTop
                )
            ))
            decorationID += 1
            if blockStartWord < words.count {
                fullBlocks.append(LayoutFullBlock(
                    kind: .code, wordRange: blockStartWord..<words.count
                ))
            }
        }

        // A display equation arrives as a quote (set italic by the press) or
        // as a short paragraph of its own; either way the stream must not
        // read it one symbol per beat. Reuses the content classifier's rule
        // so "what counts as a formula" has exactly one definition.
        func recordIfFormula(_ item: BuiltItem, from startWord: Int) {
            guard startWord < words.count else { return }
            let plain = String(item.paragraph.text.characters)
            guard plain.count <= 240,
                  PresentationModeInference.looksLikeFormula(plain) else { return }
            fullBlocks.append(LayoutFullBlock(
                kind: .formula, wordRange: startWord..<words.count
            ))
        }

        /// Lay a semantic table as an equal-column grid. Each visual band is
        /// appended as one `LayoutLine`, even though its words come from
        /// several cells, which keeps the line index sorted for windowing.
        func layoutTable(_ block: BuiltBlock, sectionIndex: Int) {
            guard let first = block.tableCells.first, !first.isEmpty else {
                // Legacy table rows were persisted before cells were retained.
                for item in block.items {
                    flowUnit(
                        item.paragraph, indentX: 0, width: spec.columnWidth,
                        sectionIndex: sectionIndex, unitEnd: true, entryDwell: 0
                    )
                    y += spec.paragraphSpacing
                }
                return
            }
            let columnCount = first.count
            guard spec.columnWidth / CGFloat(columnCount) >= spec.tableMinimumColumnWidth else {
                // A grid below the minimum becomes a set of labeled rows; the
                // importer already stored each data row in that form.
                for item in block.items {
                    let cardTop = y
                    y += spec.tableCellPadding
                    flowUnit(
                        item.paragraph,
                        indentX: spec.tableCellPadding,
                        width: spec.columnWidth - spec.tableCellPadding * 2,
                        sectionIndex: sectionIndex, unitEnd: true, entryDwell: 0
                    )
                    y += spec.tableCellPadding
                    decorations.append(LayoutDecoration(
                        id: decorationID, kind: .box(label: nil),
                        frame: CGRect(
                            x: 0, y: cardTop, width: spec.columnWidth,
                            height: y - cardTop
                        )
                    ))
                    decorationID += 1
                    y += spec.tableRowSpacing
                }
                y += spec.paragraphSpacing
                return
            }

            // Size the columns to their content rather than splitting the
            // measure evenly: the even split is what left a prose column too
            // narrow to hold its own text.
            let natural: [CGFloat] = (0..<columnCount).map { column in
                block.tableCells.reduce(CGFloat(0)) { widest, row in
                    guard column < row.count else { return widest }
                    let content = wordSlices(of: row[column])
                        .reduce(CGFloat(0)) { total, slice in
                            total + tableMetrics.measure(
                                slice.plain, slice.boldCount, slice.inlineCode
                            ) + tableMetrics.gap
                        }
                    return max(widest, content + spec.tableCellPadding * 2)
                }
            }
            let cellWidths = Self.distributedColumnWidths(
                natural: natural,
                total: spec.columnWidth,
                minimum: spec.tableMinimumCellWidth
            )
            var cellOrigins: [CGFloat] = []
            var origin: CGFloat = 0
            for width in cellWidths {
                cellOrigins.append(origin)
                origin += width
            }
            let contentWidths = cellWidths.map {
                max($0 - spec.tableCellPadding * 2, 1)
            }

            for (rowIndex, sourceCells) in block.tableCells.enumerated() {
                let cells = Array(sourceCells.prefix(columnCount))
                let wrapped: [[[WordSlice]]] = cells.enumerated().map { column, paragraph in
                    let contentWidth = contentWidths[column]
                    let slices = wordSlices(of: paragraph).flatMap {
                        fittingSlices($0, width: contentWidth, metrics: tableMetrics)
                    }
                    var result: [[WordSlice]] = [[]]
                    var x: CGFloat = 0
                    for slice in slices {
                        let width = tableMetrics.measure(
                            slice.plain, slice.boldCount, slice.inlineCode
                        )
                        if x > 0, x + width > contentWidth {
                            result.append([])
                            x = 0
                        }
                        result[result.count - 1].append(slice)
                        x += width + tableMetrics.gap
                    }
                    return result
                }
                let visualLineCount = max(wrapped.map(\.count).max() ?? 1, 1)
                let rowTop = y
                let rowStartWord = words.count
                y += spec.tableCellPadding
                for visualLine in 0..<visualLineCount {
                    let lineStartWord = words.count
                    for column in cells.indices {
                        guard wrapped[column].indices.contains(visualLine) else { continue }
                        var x = cellOrigins[column] + spec.tableCellPadding
                        for slice in wrapped[column][visualLine] {
                            let width = tableMetrics.measure(
                                slice.plain, slice.boldCount, slice.inlineCode
                            )
                            words.append(LayoutWord(
                                id: words.count, text: slice.text, plain: slice.plain,
                                frame: CGRect(
                                    x: x, y: y, width: width,
                                    height: tableMetrics.lineHeight
                                ),
                                line: lineIndex, sectionIndex: sectionIndex,
                                role: slice.inlineCode ? .inlineCode : .body,
                                linkID: slice.linkID,
                                pacing: .neutral
                            ))
                            pacingInputs.append((
                                features: WordFeatureStore.shared.features(for: slice.plain),
                                punct: PacingClassifier.punctuation(of: slice.plain),
                                paraEnd: false, headingLevel: nil,
                                entryDwell: 0, salience: slice.salience
                            ))
                            x += width + tableMetrics.gap
                        }
                    }
                    if lineStartWord < words.count {
                        lines.append(LayoutLine(
                            minY: y, maxY: y + tableMetrics.lineHeight,
                            wordRange: lineStartWord..<words.count
                        ))
                        lineIndex += 1
                    }
                    y += tableMetrics.lineAdvance
                }
                y += spec.tableCellPadding - spec.tableRowSpacing
                decorations.append(LayoutDecoration(
                    id: decorationID,
                    kind: .tableRow(
                        header: rowIndex == 0, dividers: Array(cellOrigins.dropFirst())
                    ),
                    frame: CGRect(
                        x: 0, y: rowTop, width: spec.columnWidth,
                        height: y - rowTop
                    )
                ))
                decorationID += 1
                if rowIndex > 0, rowStartWord < words.count {
                    tableRows.append(LayoutTableRow(
                        wordRange: rowStartWord..<words.count,
                        headers: block.tableHeaders,
                        cells: cells.map { String($0.text.characters) }
                    ))
                }
            }
            y += spec.paragraphSpacing
        }

        // Chapter header at the top of the column.
        blocks.append(LayoutBlock(
            id: blockID, kind: .kicker(chapter.kicker),
            frame: CGRect(x: 0, y: y, width: spec.columnWidth, height: kickerHeight)
        ))
        blockID += 1
        y += kickerHeight + spec.kickerSpaceBelow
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
        y += titleHeight + spec.chapterTitleSpaceBelow

        for (sectionIndex, section) in chapter.sections.enumerated() {
            if let title = section.title {
                let h = wrappedHeight(
                    NSAttributedString(string: title, attributes: [.font: sectionFont]),
                    width: spec.columnWidth
                ) + 4
                y += spec.headingSpaceAbove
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
                y += h + spec.headingSpaceBelow
            }

            for block in section.blocks {
                switch block.kind {
                case .caption:
                    // A legend for something the importer could not bring across
                    // — a plate, a chart. Set on the block measure, a size down,
                    // under its own number so "Plate I." reads as the label it is
                    // instead of a stray numeral at the head of a sentence.
                    let indent = spec.blockIndent
                    let legendWidth = spec.columnWidth - indent
                    y += spec.paragraphSpacing * 0.4
                    if let label = block.label {
                        decorations.append(LayoutDecoration(
                            id: decorationID, kind: .kicker(label),
                            frame: CGRect(
                                x: indent, y: y,
                                width: legendWidth, height: spec.boxLabelHeight
                            )
                        ))
                        decorationID += 1
                        y += spec.boxLabelHeight
                    }
                    for (i, item) in block.items.enumerated() {
                        flowUnit(
                            item.paragraph, indentX: indent, width: legendWidth,
                            sectionIndex: sectionIndex, unitEnd: true,
                            entryDwell: i == 0 ? PacingTunables.boxEntryDwell : 0,
                            metrics: asideMetrics
                        )
                        if i < block.items.count - 1 { y += spec.lineSpacing }
                    }
                    y += spec.paragraphSpacing

                case .footnote:
                    // The apparatus at the foot of the page: a short rule, then
                    // each note a size down with its number in the gutter. The
                    // rule is the whole point — without it a note reads as the
                    // next paragraph of the argument, which is exactly what it
                    // is not.
                    let gutter = spec.noteGutter
                    let noteWidth = spec.columnWidth - gutter
                    y += spec.paragraphSpacing * 0.6
                    decorations.append(LayoutDecoration(
                        id: decorationID, kind: .noteRule,
                        frame: CGRect(
                            x: 0, y: y, width: max(spec.columnWidth * 0.22, 40), height: 1
                        )
                    ))
                    decorationID += 1
                    y += spec.lineSpacing
                    for (i, item) in block.items.enumerated() {
                        let itemTop = y
                        let produced = flowUnit(
                            item.paragraph, indentX: gutter, width: noteWidth,
                            sectionIndex: sectionIndex, unitEnd: true,
                            entryDwell: i == 0 ? PacingTunables.noteEntryDwell : 0,
                            metrics: asideMetrics
                        )
                        if produced, let marker = item.marker {
                            decorations.append(LayoutDecoration(
                                id: decorationID, kind: .noteMarker(marker),
                                frame: CGRect(
                                    x: 0, y: itemTop,
                                    width: gutter, height: asideLineHeight
                                )
                            ))
                            decorationID += 1
                        }
                        if i < block.items.count - 1 { y += spec.lineSpacing * 0.9 }
                    }
                    y += spec.paragraphSpacing

                case .paragraph:
                    for item in block.items {
                        let itemStart = words.count
                        flowUnit(
                            item.paragraph, indentX: 0, width: spec.columnWidth,
                            sectionIndex: sectionIndex, unitEnd: true, entryDwell: 0
                        )
                        recordIfFormula(item, from: itemStart)
                        y += spec.paragraphSpacing
                    }

                case .table:
                    layoutTable(block, sectionIndex: sectionIndex)

                case .bulletList, .numberedList:
                    // Indented text column past a marker gutter; a comfortable
                    // beat between items.
                    let gutter = spec.listGutter
                    let textWidth = spec.columnWidth - gutter
                    for (i, item) in block.items.enumerated() {
                        let itemTop = y
                        let produced = flowUnit(
                            item.paragraph, indentX: gutter, width: textWidth,
                            sectionIndex: sectionIndex, unitEnd: true, entryDwell: 0
                        )
                        if produced, let marker = item.marker {
                            decorations.append(LayoutDecoration(
                                id: decorationID, kind: .listMarker(marker),
                                frame: CGRect(x: 0, y: itemTop, width: gutter, height: lineHeight)
                            ))
                            decorationID += 1
                        }
                        if i < block.items.count - 1 { y += spec.itemSpacing }
                    }
                    y += spec.paragraphSpacing

                case .quote:
                    // Indented, italic-serif (built), softened ink, with a quiet
                    // amber rule down the left margin.
                    let indent = spec.blockIndent
                    let textWidth = spec.columnWidth - indent
                    let quoteTop = y
                    for (i, item) in block.items.enumerated() {
                        let itemStart = words.count
                        flowUnit(
                            item.paragraph, indentX: indent, width: textWidth,
                            sectionIndex: sectionIndex, unitEnd: true, entryDwell: 0
                        )
                        recordIfFormula(item, from: itemStart)
                        if i < block.items.count - 1 { y += spec.paragraphSpacing }
                    }
                    if let attribution = block.label {
                        layoutAttribution(
                            attribution, indentX: indent, width: textWidth,
                            sectionIndex: sectionIndex
                        )
                    }
                    decorations.append(LayoutDecoration(
                        id: decorationID, kind: .quote,
                        frame: CGRect(
                            x: indent * 0.34, y: quoteTop,
                            width: max(spec.fontSize * 0.12, 2), height: y - quoteTop
                        )
                    ))
                    decorationID += 1
                    y += spec.paragraphSpacing

                case .box:
                    // A quiet inset card: faint amber-tinted parchment with a
                    // label header ("TIP", "Exercise 9") when present. A brief
                    // heading-style entry beat, then the body sweeps.
                    let pad = spec.boxPadding
                    let innerX = pad
                    let innerWidth = spec.columnWidth - pad * 2
                    let cardTop = y
                    y += pad
                    if block.label != nil { y += spec.boxLabelHeight }
                    let entry = block.label != nil
                        ? PacingTunables.boxLabelEntryDwell : PacingTunables.boxEntryDwell
                    for (i, item) in block.items.enumerated() {
                        flowUnit(
                            item.paragraph, indentX: innerX, width: innerWidth,
                            sectionIndex: sectionIndex, unitEnd: true,
                            entryDwell: i == 0 ? entry : 0
                        )
                        if i < block.items.count - 1 { y += spec.paragraphSpacing }
                    }
                    y += pad
                    decorations.append(LayoutDecoration(
                        id: decorationID, kind: .box(label: block.label),
                        frame: CGRect(
                            x: 0, y: cardTop, width: spec.columnWidth, height: y - cardTop
                        )
                    ))
                    decorationID += 1
                    y += spec.paragraphSpacing

                case .code:
                    layoutCodeBlock(block, sectionIndex: sectionIndex)
                    y += spec.paragraphSpacing
                }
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
                    isParagraphEnd: input.paraEnd,
                    blockEntryDwell: input.entryDwell,
                    // Ticket 39: hold on the FIRST line of a code run, so the
                    // reader leaves the listing rather than the timer doing it.
                    blockEntryHolds: PacingTunables.holdAtCodeBlock
                        && words[idx].role == .code
                        && (idx == 0 || words[idx - 1].role != .code),
                    salience: input.salience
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
            decorations: decorations,
            lines: lines,
            tableRows: tableRows,
            fullBlocks: fullBlocks,
            totalHeight: y + spec.bottomInset,
            links: chapter.links
        )
    }

    /// Splits a built paragraph into (attributed, plain) word pairs using the
    /// word ranges ticket 12 recorded — no re-attribution, just slicing.
    /// One laid-out word: its drawn text, its plain form, and the bold split
    /// `ChapterBuilder` already settled on. `boldCount` and `salience` ride
    /// along (ticket 26) because neither can be recovered from `plain` alone
    /// once emphasis depends on the clause.
    private struct WordSlice {
        let text: AttributedString
        let plain: String
        let boldCount: Int
        let salience: Double
        let inlineCode: Bool
        /// Index into the chapter's `LinkTable` (ticket 48), nil for the vast
        /// majority of words. Survives `fittingSlices`, so a URL forced across
        /// a line break keeps its destination on every piece.
        let linkID: Int32?
    }

    /// Characters an overlong token may be cut after. These are the seams a
    /// reader already reads URLs and identifiers at, so a forced break lands
    /// where the eye would have paused anyway.
    private static let breaksAfter: Set<Character> = [
        "/", ".", "-", "\u{2013}", "\u{2014}", "_", ":", "?", "&", "=",
        ",", ";", "+", "#", "@", "|", "\\"
    ]

    /// Share a grid's width out by what each column actually holds, with a
    /// floor so a narrow column stays legible. An equal split is what starves
    /// a prose column while a one-word column keeps room it never uses.
    ///
    /// `natural` is each column's widest unwrapped content. Columns are given
    /// width in proportion to it; any that would land under `minimum` is
    /// pinned there and the rest re-share what is left. The result always sums
    /// to `total`, so the grid neither overruns its measure nor leaves a gap.
    static func distributedColumnWidths(
        natural: [CGFloat], total: CGFloat, minimum: CGFloat
    ) -> [CGFloat] {
        guard !natural.isEmpty, total > 0 else { return natural }
        let floorWidth = min(minimum, total / CGFloat(natural.count))
        // A column never needs more than the whole grid; capping keeps one
        // long paragraph from crushing every other column onto the floor.
        let demand = natural.map { min(max($0, 1), total) }

        var widths = [CGFloat](repeating: 0, count: natural.count)
        var pinned = [Bool](repeating: false, count: natural.count)
        while true {
            let open = widths.indices.filter { !pinned[$0] }
            guard !open.isEmpty else { break }
            let taken = widths.indices
                .filter { pinned[$0] }
                .reduce(CGFloat(0)) { $0 + widths[$1] }
            let free = max(total - taken, 0)
            let demanded = open.reduce(CGFloat(0)) { $0 + demand[$1] }
            var pinnedAny = false
            for index in open {
                widths[index] = demanded > 0
                    ? free * demand[index] / demanded
                    : free / CGFloat(open.count)
                if widths[index] < floorWidth {
                    widths[index] = floorWidth
                    pinned[index] = true
                    pinnedAny = true
                }
            }
            if !pinnedAny { break }
        }
        // Rounding drift rides on the last column so the row closes flush.
        widths[widths.count - 1] += total - widths.reduce(0, +)
        return widths
    }

    private static func wordSlices(of paragraph: BuiltParagraph) -> [WordSlice] {
        var result: [WordSlice] = []
        result.reserveCapacity(paragraph.wordRanges.count)
        let chars = paragraph.text.characters
        var cursor = chars.startIndex
        var cursorOffset = 0
        for (i, range) in paragraph.wordRanges.enumerated() {
            guard range.count > 0 else { continue }
            guard let start = chars.index(
                cursor, offsetBy: range.lowerBound - cursorOffset, limitedBy: chars.endIndex
            ), let end = chars.index(
                start, offsetBy: range.count, limitedBy: chars.endIndex
            ) else { break }
            cursor = start
            cursorOffset = range.lowerBound
            let sub = AttributedString(paragraph.text[start..<end])
            // `emphases` is built parallel to `wordRanges`, so it is indexed by
            // the range's position, NOT by how many slices have been emitted —
            // empty ranges are skipped above.
            let emphasis = paragraph.emphases.indices.contains(i)
                ? paragraph.emphases[i] : nil
            result.append(WordSlice(
                text: sub, plain: String(chars[start..<end]),
                boldCount: emphasis?.boldCount ?? 0,
                salience: emphasis?.salience ?? 0,
                inlineCode: emphasis?.inlineCode ?? false,
                linkID: emphasis?.linkID
            ))
        }
        return result
    }
}
