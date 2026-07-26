# Prototype: phrase-level salience — emphasise the word that carries the sentence

Type: **prototype** (HITL)
Status: **closed** 2026-07-26 — revised (binary emphasis); pending taste pass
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

---

## Resolution (2026-07-26, commit afe7bb9) — done pending taste pass

Built and shipping, on by default. But the ticket's premise needed correcting, and the
correction is the most useful thing here.

### The headline finding: most of this already existed

The ask was that a clause put its ink on one word. Measured over the same 94,335 real
body tokens ticket 25 used (*The Pragmatic Programmer*, extracted from the live store),
**ticket 25's per-word rule already gave the clause winner 2.97× the mean loser's ink**,
purely by scoring rarity. Rare words are usually the ones carrying a clause, so scoring
each word alone gets you most of the way to a phrase rule for free.

The clause rule takes that to 3.40×. It *sharpens* an effect that already existed; it
does not create one. Anyone reading this later and expecting a dramatic before/after
should calibrate on that number and not be disappointed.

### What actually caps the effect — and it is not this ticket's curve

Sweeping `phraseContrast` over the corpus:

| contrast | bold ink | ink-weighted | at floor | winner/loser ink |
|---|---|---|---|---|
| 0.00 (off) | 32.3% | 28.3% | 47.7% | 2.97× |
| 0.50 | 30.7% | 26.2% | 52.9% | 3.40× |
| 0.75 | 30.2% | 25.6% | 57.1% | 3.56× |
| 1.00 | 29.8% | 25.2% | 61.4% | 3.66× |
| 2.00 | 29.3% | 24.5% | 72.0% | 3.85× |

Past 0.5 the ratio crawls while the floor crowds. The reason is not the attenuation
curve: **the mean loser already sits at ~1.0 bold letters**, so `minimumBoldLetters = 1`
and `minimumHeadInk = 0.72` absorb whatever the curve takes away. Ticket 25 set both
deliberately and left them "for the taste pass" — they are now the actual lever. If the
taste pass wants losers quieter, it should drop `minimumBoldLetters` to 0, not raise
`phraseContrast`. Default is the measured knee, **0.5**.

(The sweep skips the private syllable `snapped()` nudge, so its c=0 row reads 32.3%
against 33.7% measured through the real path — a ≤1-letter-per-word difference, and the
comparison between rows is unaffected.)

### The decisions

1. **Unit: clause**, from the existing `PacingClassifier.punctuation(of:)` — no new
   parser. Capped at `phraseMaxWords = 12` so a long unpunctuated sentence gets more
   than one anchor. Measured: mean clause 7.17 words, 19.8% hit the cap, so punctuation
   is doing most of the segmentation and the cap is a backstop, not the mechanism.
2. **Budget: winner-take-most by attenuation, never normalisation.** `salience =
   max(floor, u × (u/peak)^contrast)`. Normalising each clause to a fixed ink budget was
   rejected: it makes a filler clause *louder*, which is the "possibly maddening" outcome
   the ticket flagged. Attenuation gives a strong invariant instead — **salience can only
   ever remove ink, never add it** (`rel ≤ 1`, so `rel^c ≤ 1`). Verified over all 94,335
   tokens: **zero** words gained bold length or head ink. So the worst case is a page too
   quiet, never a page shoutier than the 32.2% ticket 25 measured.
3. **"Ignore me" reuses ticket 25's two channels** (bold length + head ink) rather than
   adding opacity or size. This is why the ticket's stated risk — anything touching
   opacity must survive the cursor magnifier and the amber sweep — never materialised:
   `headInk` is baked into the `AttributedString` at build time and already composed
   correctly before this ticket. An attenuated word renders exactly like the function
   words ticket 25 already quietened. No new visual channel, nothing new on the render
   path.
4. **Wiki boost: not built, and the evidence says don't.** See below.
5. **Salience feeds pacing — wired, still off.** `WordPacingContext.salience` carries the
   exact number the ink was spent from, and `DifficultyScorer` prefers it over the
   isolated curve. Behaviour is unchanged (`PacingTunables.difficultyStrength = 0`);
   turning it on is now a one-number change and gets clause-aware pacing for free. Left
   off deliberately: enabling it in the same ticket would mean the taste pass could not
   attribute what it disliked to emphasis or to timing.
6. **Less emphasis on a re-read:** not cheap (needs per-chapter read counts and a cache
   key that changes under the reader). Recorded as fog, not built.

### Why the wiki boost is not just deferred but wrong as specified

Charting decided the wiki glossary would be an *upgrade* to the deterministic base. The
real glossaries on disk say a word-level boost would be actively harmful:

- **86.1% of the 361 real glossary entries are multi-word** ("Design by Contract", "Good-
  Enough Software"). Their head words are ordinary English — `the` (Zipf 7.35), `be`
  (6.37), `use` (5.85), `make` (5.60), `software` (5.56), `good` (5.55), `design` (5.41).
  65.4% of head words are Zipf ≥ 4.5.
- Decomposing one chapter's glossary into a word set gives **312 word hits against 53
  true contiguous phrase occurrences — a 5.9× overcount, 83% false positives.** `what`
  alone contributes 43 hits, dragged in solely by the term "Critically Analyze What You
  Read and Hear".
- The 13.9% that *are* single words (`Orthogonality`, `Heisenbug`, `Metaprogramming`) are
  45/50 **out-of-vocabulary in our 6k table — so they already score maximally rare and
  already get maximum emphasis.** Where the boost is safe it is redundant; where it is
  not redundant it is noise.

So the honest answer is not "later" but "not this way": the only sound version is
contiguous-phrase matching against literal term text, and even that misses terms the
body only paraphrases (observed: "Provide Options, Don't Make Lame Excuses" appears
verbatim zero times in its chapter). Graduated to fog on that basis. **If it is ever
built, the timing policy is decided: apply only at chapter open**, never to a chapter
the reader has already started — text that re-emphasises itself mid-page reads as a bug.

### Shape of the change, and a hazard found on the way

Emphasis is no longer a pure function of a token, which invalidated the exact property
ticket 25 relied on. Two consequences, both handled:

- The layout engine's `widthCache` was keyed on the bare word string. The same word now
  bolds differently in different clauses, so that key would hand the second "the" on a
  page the first one's width and drift every glyph after it. **The measurer no longer
  re-derives emphasis at all** — the settled split travels in `BuiltParagraph.emphases`
  and the cache keys on `(word, boldCount)`. There is now exactly one place that decides
  bold length, which is a stronger guarantee than the old two-sites-must-agree rule.
- Carrying the split as a `String.Index` looked natural and is a trap: an index is only
  valid for the string that produced it. The renderer slices a *different* `String`
  instance with the same contents (works by luck), and a `Substring` of a larger string
  carries offsets into that larger string (traps outright — it did, in the driver, with
  `Range requires lowerBound <= upperBound`). `WordEmphasis` carries a plain character
  offset instead, converted back to an index only against the string being sliced.

### Verification

- macOS build green. Emphasis is exercised through the **real** code path, not a
  reimplementation: all 35 app sources compiled into a CLI driver against `Bionic
  .wordEmphases`. The baseline needs no toggle — a one-word clause is its own peak, so
  `wordEmphases(for: [word])` *is* ticket 25's isolated score, which is how A/B was taken
  from one binary.
- `First we start with BACKPROPagation` renders as the ticket asked: the four filler
  words at the floor (1 bold letter, 0.72 ink), the winner at 8/15 letters and full ink.
- **Not verified visually** — an agent cannot screenshot this app (no Screen Recording
  permission). Whether the page *reads* better is the human's acceptance test, and the
  ticket's own stated honest outcome still stands: if the emphasis has to be fought to
  read normally, set `phraseContrast = 0` and keep ticket 25's per-word rule as the
  ceiling. That switch is one number and is already the "Classic"/"Meaning" seam ticket
  29 needs.

### Independently corroborated

The numbers above come from the real code path. A second, independently written harness
(different corpus extraction, different clause bookkeeping, only the small
`EmphasisTunables`/`snapped` pieces ported) was run against the same store and agrees:

| | this driver | independent harness |
|---|---|---|
| invariant violations | 0 / 94,335 tokens | 0 / 93,005 tokens × 6 contrasts |
| at floor, off → c=1.0 | 47.7% → 61.4% | 48.05% → 61.62% |
| winner/loser ink, off → c=1.0 | 2.97× → 3.66× | 2.84× → 3.40× |
| contrast 0 reproduces ticket 25 | by construction | asserted exactly, PASS |

The ratio and clause-length columns differ slightly because the two count clause
membership differently (significant-letter tokens only vs all tokens); the invariant and
the floor-crowding — the two numbers the decisions rest on — match closely.

Two things it surfaced that are worth keeping:

- Its own first draft let **punctuation-only tokens set the clause peak** (a stray `.`
  scored ~0.92 and crushed every real word in its clause). Ours cannot: `clauseSaliences`
  filters to `letters > 0` before taking the peak *and* before attenuating. Worth stating
  because it is the single most damaging way to get this rule wrong, and it is invisible
  in a spot check — it only shows up on paragraphs containing inline code fragments.
- Pre-existing quirk, found not fixed: `PacingClassifier.punctuation(of:)` strips trailing
  `)` as a closing bracket *before* classifying, while `)` is also in its clause-ending
  set — so a bare `)` can never register as a clause end. It costs us a few clause splits
  and belongs to ticket 18, not here.

### Assets

Measurement driver is throwaway (`/tmp/salcheck/`, second harness `/tmp/salience/`); every
number that matters is recorded
above and in the `EmphasisTunables.phraseContrast` doc comment, where the next person
tempted to raise it will read it.

---

## Revision (2026-07-26, commit 1a0f49f) — emphasis becomes binary

Re-opened by the user with a different model, which supersedes the clause rule above:

> We want to highlight important words fully and in less important words use the bionic
> reading format only.

Two choices settled with the user before building:

- **Which words highlight:** any word above an **absolute** importance bar, *regardless of
  its clause* — not the clause winner. So a highlight means the same thing on every page,
  and a page of ordinary words may carry none at all.
- **What the rest get:** ticket 04's **flat** bionic prefix — the "Classic" treatment,
  literally "the bionic reading format only". Neither branch dims its ink; ink-dimming was
  the continuum's way of separating near-equal words, and a hard threshold leaves no
  near-equal words to separate.

`phraseSalience` is now **off**. It shipped, it worked, and it lost its job: 2.97× → 3.40×
best-to-worst ink is not a ratio a reader notices. The revision goes the other way — rather
than pushing losers quieter within a clause, it makes winners louder absolutely.

It does what was asked:

```
First we start with [backpropagation]     ← winner whole, rest flat bionic
[Fi]rst [w]e [st]art [wi]th [backpropagation]
```

### The measured problem, which matters more than the mechanism

The bar is not really a bar. Over 94,335 real tokens, importance is **bimodal**:

| band | importance | share |
|---|---|---|
| any word found in the frequency table | ≤ **0.5317** | 91.0% |
| any word **missing** from it (`defaultZipf`) | exactly **0.9167** | 9.0% |

Nothing lives in between — 212 distinct values in the corpus, and one hard gap. So **every
threshold from 0.54 to 0.92 selects an identical 8,484 words, and 0.93 selects none.** The
constant is inert; 0.72 just sits mid-gap.

Which means: **the highlight currently means "not in our 6k word list", not "important".**
100% of highlighted words resolve as `.unknown`. Measured consequences:

- It catches real jargon and code identifiers — `FileNotFoundException`, `open_passwd()`,
  `backpropagation`. Good.
- It also catches ordinary English the table simply lacks — *unexpected*, *disappeared*,
  *tries*, *warranted*.
- It **misses** load-bearing domain words precisely because they are common enough to be
  listed. In a chapter about exceptions:

  > exceptions should be reserved for **UNEXPECTED** events

  "unexpected" shouts; "exceptions" — the actual subject — never highlights at all.

Under ticket 25's continuum a table miss cost a word one extra bold letter. Under a binary
rule it decides whether the word shouts, so **the table's coverage gaps became the entire
signal**. Ticket 25 predicted this class of problem and fixed the contraction half of it;
the remaining ~9% OOV is now load-bearing rather than cosmetic.

### Density and weight

| metric | value |
|---|---|
| words fully highlighted | 9.0% |
| mean bold ink | **52.7%** (ticket 25's continuum: 32.2%; ticket 04 flat: 43.7%) |
| per-paragraph highlight density (≥20 words) | median 8%, p90 15%, max 35% |
| paragraphs with no highlight at all | 15.0% |

Density is sane — the runaway "dense passage goes all bold" case did not materialise. But
the page is **substantially heavier** than either previous rule, because the losers pay
ticket 04's generous flat rate rather than a meaning-weighted one.

### The fix this needs, which is not this ticket's constant

The 30–50k frequency table [ticket 15](15-smarter-bionic-emphasis.md) recommended and
[ticket 25](25-meaning-weighted-emphasis.md) declined. With a larger table the OOV set
narrows to genuinely rare words, and the in-table band spreads far enough that the
threshold becomes a real dial instead of a gap-straddler. **Recorded as the top follow-up;
not done here because bundling a new lexical resource is a scope decision, not a tuning
one.**

### Verification

- macOS build green; staged tree typechecked in isolation (a concurrent session is editing
  `ColumnLayout.swift` — only this ticket's hunks were committed from it).
- All three modes exercised through the real code path; numbers above are from the real
  corpus, not estimates.
- **Not verified visually.** Whether a page at 52.7% ink reads as emphatic or as shouting
  is exactly the taste call an agent cannot make.

---

## Second revision (2026-07-26): meaning, not rarity

Reader, on seeing the binary rule: *"You seem to be confusing 'meaningful' with 'rare'."*
With a test case:

> In some ways **programming** is like **painting**.

Neither word is rare, but both carry the sentence.

### The measurement that reframed the ticket

| word | Zipf | importance |
|---|---|---|
| painting | 4.33 | 0.445 |
| **programming** | 4.69 | **0.385** |
| **ways** | 4.75 | **0.375** |

`programming` and `ways` are equally rare to within 0.01. **No frequency rule — absolute,
clause-relative or sentence-relative — can separate the subject of that sentence from its
padding.** The first revision's problem was not the threshold and not the table size; it
was the choice of signal. That also retires the "30–50k table" follow-up as the headline
fix: a bigger table sharpens rarity, and rarity was never the thing being asked for. (It
is also unobtainable offline — the fetch of Norvig's `count_1w.txt` returned an error page.)

### What replaced it

Salience takes the better of two readings, and selection is sentence-relative.

1. **Keyness** (new `BookTermWeights.swift`) — the ratio of a word's rate in THIS book to
   the rate general English predicts. Needs no bundled resource: the book is its own
   corpus. Over 328k tokens it reads each book's subject straight off:

   - *The Pragmatic Programmer* → pragmatic, duplication, orthogonality, refactoring,
     metadata, tracer, prototype
   - *Hands-On ML* → dataset, tensorflow, neural, regression, gradient, batch, keras

2. **Rarity** — ticket 25's score, but **only for words the table resolved**. An
   out-of-table word is not known to be rare, only to be unlookuppable. Charging it the
   rare rate is precisely what made the previous revision highlight our lexical gaps.

3. **`LightWords`** — open-class words that carry no topic (`ways`, `thing`, `use`,
   `figure`) plus an `-ly` adverb test. `ways` is a noun as much as `programming` is, so
   neither the table nor a part-of-speech tagger can reach it; it is lexical knowledge and
   is written down as such.

4. **Sentence-relative selection** — a word is highlighted for leading its own sentence
   (≥55% of the sentence peak, ≥0.42 absolute, max 2 per sentence). This is the part that
   reads context, and it is what lets `painting` stand beside `programming` while `events`
   does not stand beside `exceptions`.

### Both test cases, through the shipped code path

```
In SOme WAys [programming] Is LIke [painting].
[Exceptions] SHOuld Be REServed For UNEXpected EVEnts.
```

The exceptions failure from the first revision is fixed by consequence, not by patch.

### Numerals (reader, same session)

> Numbers shall be fully bold as well. In these cases it doesn't make sense to just
> highlight a part.

Correct, and a real defect: a bionic prefix anchors the eye on the letters that let it
*predict* the rest of the word, and a number's digits predict nothing — `10,000` read as
`10` for the instant before the eye finished it. Numerals now bold whole, with trailing
punctuation left plain (`[10,000].`). They stay out of the salience competition, so a page
number never spends one of a sentence's two highlights.

### Density

| metric | PragProg | Hands-On ML |
|---|---|---|
| words fully bold | 11.2% | 9.6% |
| …of which numerals | 19.5% | 11.1% |
| p90 per paragraph | 18.2% | 17.4% |
| paragraphs with none | 3% | 2% |

Non-numeral highlight rate (~9%) matches the previous rule's ink budget — the difference is
entirely in *which* words get it.

### Rejected along the way

- **`NLTagger` part-of-speech vetoes.** Measured slightly better (8.8% vs 9.6%) but does
  not separate `ways` from `programming` (both nouns), is not thread-safe on the
  synchronous build pass, and needs its tokens mapped back onto the space-split ones. The
  `-ly` stem test plus a small adverb list recovered nearly all of it for none of the cost.
- **Chapter-level keyness.** Far cheaper (no plumbing, no ordering constraint) and
  unusable: across 64 real chapters the median is 5,333 words but the 10th percentile is
  **60**, and a 60-word chapter makes every word it repeats look like a term of art.

### Verification

- macOS build green. Staged tree reconstructed and compiled in isolation — a concurrent
  session holds `ColumnLayout.swift`, so only this ticket's hunks were committed from it.
- Numbers above come from driving the **real `Bionic.wordEmphases`**, not a mirror of it.
  The first pass at that harness reported `a` as the most-highlighted word in the book — a
  detector bug (a 1-letter word is "fully bold" under ticket 04 too), fixed before the
  numbers above were taken. Worth recording: the mirror driver used earlier in this ticket
  could not have caught that.
- **Not verified visually.** Whether ~9% of words at full weight reads as guidance or as
  clutter is the taste call that still needs a human.

### Open

- Keyness is computed per book on first chapter build (~400ms, off-main, cached). A book
  opened for the very first time therefore pays it inside the first chapter's build.
- `EmphasisTunables.phraseSalience`/`phraseContrast`/`phraseMaxWords` and
  `Bionic.snapped` are now dead. Left in place as the record of two superseded rules;
  worth a sweep if the file is touched again.
