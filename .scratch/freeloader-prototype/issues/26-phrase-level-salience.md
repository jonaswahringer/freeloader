# Prototype: phrase-level salience — emphasise the word that carries the sentence

Type: **prototype** (HITL)
Status: **claimed** 2026-07-26 — in progress
Blocked by: 25 (done 2026-07-26, commit d2acb39)

## Question

Ticket 25 makes each word's emphasis a function of *that word alone*. That still misses
what the reader actually asked for:

> the first few syllables might be generic "First we start with…", "Let's go on to the
> next…". There we just want to highlight the one important word, and let the reader
> basically ignore the words containing minimal meaning.

That is a **budget across a phrase**, not a per-word score. "First we start with
backpropagation" should put nearly all its ink on one word. Ticket 15 ranked this strategy
D, evidence-adjacent and highest-risk, and explicitly deferred it past the first
implementation (research doc lines 77-85, 147). The frontier has now reached it.

**Mechanism (decided at charting):** local and deterministic as the base, with the wiki's
per-chapter key-ideas/glossary as an *upgrade* when it lands. Never a prerequisite — see
constraints.

### What to decide

1. **What's the unit?** Sentence, clause, or a fixed-width window? Long sentences with one
   winner will look starved; clause-splitting on punctuation is cheap and probably closer
   to how the eye moves. `PunctuationClass` already exists on `WordPacingContext`
   (`Freeloader/Reading/PacingEngine.swift:68-89`) and can supply the boundaries.
2. **How is emphasis budgeted?** Winner-take-most, top-k, or normalise so every unit
   spends the same total ink (which makes dense sentences quieter and sparse ones louder —
   possibly exactly right, possibly maddening). Softmax over ticket 25's importance is the
   obvious first try.
3. **What does "ignore me" look like?** Ticket 25 asks the same question about function
   words; here it's sharper, because a *content* word can lose to a better content word in
   the same clause. Options: no bold, tail-ink for the whole word, or reduced size/opacity.
   Anything touching opacity has to survive the cursor magnifier and the amber highlight
   sweep on top of it (`ColumnView.swift:664`, `WordGlyph`).
4. **How does the wiki boost arrive without emphasis visibly shifting under the reader?**
   This is the risk that can sink the feature — text that re-emphasises itself mid-page
   reads as a bug and destroys trust in the signal. Candidates: apply the boost only on
   the next chapter open; apply only to chapters the reader hasn't started; or hold it
   until the whole book's wiki is done and treat it as a one-time "the book has been read
   ahead of you" upgrade. Pick one and make it observable.
5. **Does salience feed pacing too?** A word the reader is meant to skim should probably
   also be *paced* faster. `DifficultyScorer` already exists for exactly this and ships
   disabled (`PacingTunables.difficultyStrength = 0.0`, `ColumnLayout.swift:85`). Deciding
   to turn it on is in scope; the two signals sharing one importance source is the point.
6. **Does emphasis survive a re-read?** A second pass over a chapter the reader knows might
   want *less* emphasis, not the same. Note it and move on if it's not cheap.

### Data path

Nothing per-word comes from the LLM today — `BookWiki` / `WikiGenerator` /
`ContextAssembler` all work at chapter/section granularity, and `WordFeatures.swift:15-17`
states the word path is deliberately offline. The wiki boost therefore needs a new,
small artefact: a per-chapter list of terms the book actually cares about (the glossary and
key-ideas files already written to
`AppSupport/Freeloader/Wiki/<wikiID>/` are most of it), loaded once per chapter build and
consulted as a set lookup. No new CLI call, no per-word LLM anything.

### Constraints

- **Chapter 1 must look right before any wiki exists.** [Ticket 27](27-prepare-first-chapter.md)
  guarantees a reader can start immediately after import; wiki generation takes minutes.
  The deterministic base is the product, the boost is a bonus.
- Same two-call-site rule as ticket 25 (`ChapterBuilder.swift:118` and
  `ColumnLayout.swift:527`) — bold widths must match measured widths.
- Salience is per-chapter and cacheable, so it belongs in the `ChapterBuilder` build pass,
  not the render path. If the wiki boost changes the answer, that's a cache-key change
  (`ChapterBuilder.swift:224-228` keys on `(chapterID, fontSize, dark)` today).

### Acceptance

Read a chapter that opens with filler ("First we start with…"). The reader should be able
to skim the paragraph on the bold alone and get the gist. If they instead have to *fight*
the emphasis to read normally, this strategy is wrong and the honest outcome is to record
that and keep ticket 25's per-word rule as the ceiling.
