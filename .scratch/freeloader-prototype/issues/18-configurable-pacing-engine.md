# Prototype: dynamically configurable per-word pacing engine

Type: prototype (HITL) — design-heavy
Status: done-pending-taste-pass
Blocked by: 13

## Question

Today the pacing cursor's dwell-per-word is a single weighted-WPM heuristic (longer words take longer — from ticket 05). That default behavior is fine and should stay, but the mechanism is hard-coded and not extensible. Refactor pacing into a **composable per-word timing engine**: the time the cursor rests on each word is produced by a pipeline of scoring functions over precomputed, per-word features, so new pacing strategies can be added and tuned without rewriting the cursor.

Target extensibility (strategies we want to be able to plug in later, not necessarily all ship now):

- **Word difficulty / entropy** — rare, high-entropy, or unfamiliar words dwell longer; common words move faster.
- **Function vs. content words** — articles, prepositions, and pronouns can be sped through or grouped; content words get the focus.
- **Grouping** — collapse easy adjacent words (e.g. "of the", "in a") into a single quick sweep instead of pacing each individually.
- **Structural classes** — headings (ticket 17), sentence/paragraph ends, and punctuation get their own dwell rules. Note: a structural class must be able to express **hold** (pause playback until the user nudges play), not just a duration multiplier — user evidence in ticket 17 shows section/chapter ends need an auto-stop or a much longer wait, not a scaled dwell.

Design constraints:

- Must render locally and **instantly** — feature extraction runs off-main in the ChapterBuilder actor (ticket 12) and is cached per chapter; the cursor only reads precomputed per-word timing/feature data. No per-word or per-page LLM latency on the reading path.
- Shares its per-word feature store with ticket 15 (smarter bionic emphasis) — both want "how hard / important is this word"; compute it once, let emphasis and pacing each consume it. If ticket 15's research lands first, reuse its recommended importance signal.
- Every strategy's contribution is a tunable weight (extend PacingTunables) so the user can dial strategies up/down and taste-test; the current weighted-WPM curve is the default profile.

Decisions to resolve in the prototype:

- The engine's shape: a list of scorers each returning a multiplier/offset for a word's base dwell, composed into a final duration — vs. a simpler feature→weight dot-product. Keep it small but genuinely pluggable.
- Which feature set is cheap enough to precompute for every word (length, frequency-table lookup, function-word membership, syllable count) vs. what needs offline LLM/wiki assist and should be deferred.
- How grouping interacts with the magnifier and click-to-scrub (a grouped run still needs individual word frames for selection/magnification).

Depends on ticket 13 because the pacing/position model is being reworked by infinite scroll; related to ticket 15 (shared word-difficulty data) and ticket 17 (headings as a pacing class).

---

## Resolution (2026-07-24)

New files: `Freeloader/Reading/PacingEngine.swift`, `WordFeatures.swift`,
`WordFrequencyTable.swift`. Touched: `ColumnLayout.swift` (tunables + resolve
pass + `LayoutWord.pacing`), `ReadingView.swift` (HOLD wiring). Both platforms
build. Default profile reproduces ticket 05's weighted-WPM curve *exactly*
(verified by construction — see "Default = today" below).

### Engine shape + rationale

Chosen: **a list of composable scorers returning additive/multiplicative
contributions**, not a flat feature→weight dot-product.

- `PacingContribution { addedWeight, multiplier, hold }` — each scorer returns
  one. The engine folds them: `weight = base + Σ addedWeight`, then
  `weight *= Π multiplier`, clamp; `hold = OR of all holds`.
- Why not a dot-product: (1) a structural class must express **HOLD**, which a
  scalar can't carry; (2) today's curve is already a *sum* of independent
  effects (base + length + punctuation + paragraph), so additive scorers
  reproduce it exactly, one scorer per effect; (3) the multiplier channel lets
  a strategy scale the whole dwell (grouping uses it) without perturbing the
  additive terms. Small (five scorers) but genuinely pluggable — a new strategy
  is "add a `PacingScorer`", never "rewrite the cursor".
- Scorers shipped: `LengthScorer`, `PunctuationScorer`, `ParagraphScorer`
  (these three reproduce today), `DifficultyScorer` (ticket 15 signal, **off by
  default**), `StructuralScorer` (boundary dwell + HOLD, **off by default**).
- `PacingEngine.resolveChapter([WordPacingContext]) -> [WordPacing]` is the one
  entry point; called once per chapter inside `ChapterLayoutEngine.build`
  (off-main, `Task.detached`). Grouping is a chapter-level post-pass there
  (needs neighbor context).

### Feature set (precomputed, off-main, shared with ticket 15)

`WordFeatures { zipfFrequency, isFunctionWord, syllableCount, length }`, cached
process-wide by normalized lowercase form in `WordFeatureStore` (a lock-guarded
dictionary, not an actor — the layout pass is synchronous and must not hop
executors per word). Computed inside the existing off-main layout build; the
playback timer only ever reads the resolved `LayoutWord.pacing`. Zero added
latency on the reading path.

- **zipfFrequency**: `WordFrequencyTable`. **Source:** Peter Norvig's
  `count_1w.txt` (unigram counts from the Google Web Trillion Word Corpus,
  published freely for reuse at norvig.com/ngrams). Zipf = log10(count) −
  3.01068 (= log10 occurrences-per-billion given the ~1.025e12 corpus total),
  which reproduces the SUBTLEX Zipf scale ("the" ≈ 7.35). **Licensing note /
  gap:** the ticket asked for a bundled ~30–50k SUBTLEX resource *file*. A
  missing bundled resource fails *silently at runtime*, and this repo is
  build-verify-only (never launch the app), so instead we **embed the top
  ~6,000 forms directly in Swift source** — no runtime resource dependency to
  mis-wire. Zipf's law means these cover the large majority of running-text
  tokens; out-of-table words fall back to `defaultZipf = 1.5` (treated as
  rare), exactly ticket 15's OOV behavior. Upgrade path documented in the
  file: drop a fuller table into `Freeloader/` as a resource and swap the
  loader; the `zipf(for:)` API is unchanged.
- **isFunctionWord**: embedded English closed-class `Set` (~200 articles /
  prepositions / pronouns / conjunctions / auxiliaries / modals). Never an LLM.
- **syllableCount**: `CFStringGetHyphenationLocationBeforeIndex` walked
  backwards, count = breaks + 1; falls back to a vowel-group heuristic where
  the locale has no hyphenation data (never worse than a guess). Locale
  defaults to `en_US`.
- **length**: significant-letter (alphanumeric) count.

### HOLD mechanics (the API ticket 17 will call)

A **HOLD** pauses playback ON the boundary word until the reader nudges play,
which then resumes PAST the boundary — direct answer to the ticket-17 evidence
(600 WPM blows through section ends). Wired end-to-end:

- `WordPacing { weight, boundary: PacingBoundary, holds: Bool, groupsWithNext }`
  stored on every `LayoutWord` (`ColumnLayout.swift`).
- `enum PacingBoundary { none, sentenceEnd, paragraphEnd, sectionEnd,
  chapterEnd, heading }` — `.heading` is **reserved** (the type expresses it so
  ticket 17 needs no engine change; the cursor doesn't traverse heading blocks
  yet, so no `.heading` word is emitted today).
- Playback loop (`ReadingView.playbackLoop`): after dwelling on a word whose
  `pacing.holds` is true, it sets `heldBoundary = cursor`, flips `isPlaying =
  false`, and stops — the cursor rests on the word (reads as paused-at-word).
  On the next play, the loop sees `heldBoundary == cursor` and advances one
  word first, so play flows into the next section instead of re-holding.
  `heldBoundary` is cleared on jump/scrub and chapter change.
- **What ticket 17 calls/reads:** `displayedLayout.words[cursor].pacing.boundary`
  to render the heading/boundary highlight + dwell; `@State heldBoundary: Int?`
  (non-nil ⇒ currently held at a boundary) to drive the held-at-boundary UX;
  and it flips `PacingTunables.holdAtSectionEnd` / sets `sectionEndDwell` etc.
  to enable the behavior. No engine surgery required.

### Grouping decision

**Ships DISABLED by default** (`PacingTunables.groupingEnabled = false`),
pending a taste pass — recorded as intended. The mechanism is implemented and
correct (`PacingEngine.applyGrouping`): runs of ≥`groupMinRun` adjacent *easy*
words (function word or Zipf ≥ `groupEasyZipf`, no boundary, no trailing
punctuation) get each word's dwell multiplied by `groupSweep` and
`groupsWithNext` set. **Magnifier / click-to-scrub interaction (the ticket's
question):** grouping is **timing-only** — no `LayoutWord` frames are ever
merged, so selection, Dock magnification and click-to-scrub are untouched; the
cursor still visits every word, it just sweeps the run fast enough to read as
one gesture. That's why frames survive.

### Tunables added (all in `PacingTunables`)

Base curve (unchanged defaults, now consumed by the scorers): `baseShare`,
`perLetter`, `clauseBonus`, `sentenceBonus`, `paragraphBonus`, `minWeight`,
`maxWeight`. New: `difficultyStrength` (0), `functionWordFloor` (0.15),
`groupingEnabled` (false), `groupEasyZipf` (5.0), `groupMinRun` (2),
`groupSweep` (0.6), `holdAtSectionEnd` (false), `holdAtChapterEnd` (false),
`holdAtHeading` (false), `sectionEndDwell` (0), `chapterEndDwell` (0),
`headingDwell` (0).

**Default = today:** with `difficultyStrength = 0` (mult/add both neutral),
grouping off, and holds off + structural dwells 0, the folded weight is
`base + perLetter·letters + punct + paragraph` clamped — byte-for-byte ticket
05's curve. Everything new is opt-in.

### What to taste-test

1. Raise `difficultyStrength` (e.g. 0.4–0.9) and feel whether rare/long words
   dwelling longer helps or drags; check it agrees with ticket 15's emphasis
   (same importance curve, so bold-heavy words should also linger).
2. Flip `groupingEnabled = true` and tune `groupSweep` / `groupMinRun`: does a
   quick sweep over "of the", "in a" feel fluid or skip-y? Confirm magnifier +
   click-to-scrub still feel per-word inside a grouped run.
3. Ticket 17's call: enable `holdAtSectionEnd`, set `sectionEndDwell`, and
   decide the section/chapter-end hold vs. long-wait defaults + heading UX.
4. Syllable/Zipf spot-check on real books (proper nouns → rare fallback; is the
   6k table deep enough or does OOV feel too slow once `difficultyStrength` is
   up?).
