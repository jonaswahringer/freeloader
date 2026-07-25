# Prototype: meaning-weighted emphasis (implement ticket 15's recommendation)

Type: **prototype** (HITL)
Status: **closed** 2026-07-25 — done pending taste pass
Blocked by: (none)

## Question

Ticket 15 researched this and recommended an algorithm; **nobody ever filed the
implementation ticket** the map promised. This is it. Today the reader still gets the
flat character-count table from ticket 04 — `Bionic.prefixCount(letters:)`
(`Freeloader/Reading/ChapterBuilder.swift:22-32`): 1–3 letters → 1 bold, 4–5 → 2, 6–8 → 3,
else 40%. "the" and "heteroscedasticity" are emphasised by the same rule, so everything
shouts equally and the emphasis carries no information.

Replace it with the frequency-weighted prefix length from
[assets/bionic-emphasis-research.md](../assets/bionic-emphasis-research.md) (algorithm at
lines 117-133), so bold length tracks how much *information* a word carries. Word
frequency is self-information — a rare word is a surprising word — which is exactly the
"entropy" signal this map now wants emphasis to follow.

**Most of the parts already exist and are wired to nothing:**

- `WordFeatureStore.shared.features(for:)`
  (`Freeloader/Reading/WordFeatures.swift:133-182`) — zipf, isFunctionWord, syllableCount,
  length; `NSLock`-guarded, pure function of the token, safe to call from the synchronous
  build pass. Today its **only** caller is the pacing layout at
  `Freeloader/Reading/ColumnLayout.swift:628`.
- The importance curve itself — `DifficultyScorer.importance(of:)`
  (`Freeloader/Reading/PacingEngine.swift:145-150`): `isFunctionWord ? functionWordFloor :
  clamp((7 - zipf)/6, floor...1)`. Written, correct, and unused by the emphasis path.
- `Syllables.count(of:)` (`WordFeatures.swift:89-110`) already drives the hyphenation API —
  but it returns a *count*; boundary snapping needs the break *location*, so that's new.

### What to decide (this is a taste ticket, not just a port)

1. **Does "low meaning" mean less bold, or also lighter ink?** The research recommends
   varying bold *length* only, preserving ticket 04's head-full-ink / tail-62% design
   (`Bionic.bionicWord`, `ChapterBuilder.swift:115-129`). The user's framing — "let the
   reader basically ignore the words containing minimal meaning" — points further: a
   function word might deserve *no* bold at all, or a fainter head. Try it; a page where
   "of the" visually recedes may read calmer or may read broken.
2. **Is a one-character floor right, or should some words get zero emphasis?** Zero bold
   is a bigger visual change than it sounds — it removes the word's anchor entirely.
3. **The frequency table is probably too small for this curve.**
   `Freeloader/Reading/WordFrequencyTable.swift` embeds **6,000** Norvig-derived entries
   with `defaultZipf = 1.5` for everything else; ticket 15 wanted a 30–50k SUBTLEX
   resource. Under a frequency-weighted rule, every OOV word reads as maximally rare — so
   an ordinary page could come out *shoutier* than today, the opposite of the goal.
   Measure the OOV rate on a real chapter before judging the feel; if it's high, upgrading
   the table is part of this ticket (the header documents the swap path — `zipf(for:)` is
   unchanged).
4. **Syllable snapping** (research rank 2): snap the computed boundary to the nearest
   hyphenation break so the bold lands on a syllable, with graceful fallback to the raw
   character count when the locale has no hyphenation. Cheap additive win; judge whether
   it's visible at all at 25pt.
5. Expose the two constants the research wanted tunable (the `0.5` length coefficient and
   the `0.15...1.0` importance range) as a `EmphasisTunables` namespace, matching the
   `PacingTunables` / `MagnifierTunables` convention in `ColumnLayout.swift:34-158`.

### Constraints

- **Two call sites must stay in sync or glyph widths desync from measured widths**: the
  renderer at `ChapterBuilder.swift:118` and the CoreText measurer inside
  `ChapterLayoutEngine.build` at `ColumnLayout.swift:527`, which applies the bold font over
  `NSRange(word.startIndex..<boldEnd)`. `boldPrefixEnd(of:)` (`ChapterBuilder.swift:99-113`)
  is currently a pure `(String) -> String.Index`; a features-aware version stays cache-safe
  because features are a pure function of the token — so `widthCache`'s raw-string key
  (`ColumnLayout.swift:520-522`) remains valid.
- No new per-word cost on the render path. Both call sites are already off-main
  (`ChapterBuilder` actor, `ChapterLayoutEngine` actor), and `WordFeatureStore` is a
  process-wide cache, so the marginal cost is one dictionary hit per word *type*.
- Non-English must degrade to today's behaviour, not break.

### Acceptance

The user reads a real chapter and says whether emphasis now points at the words that
matter. Judging this properly wants an A/B against the current look —
[ticket 29](29-reading-modes-switcher.md) builds that switcher and is blocked on this one,
so either land them together or accept a cruder comparison (two builds) for the first pass.

---

## Resolution (2026-07-25) — done pending taste pass

Landed. Bold length now tracks `WordFeatures.importance(floor:)` — the shared
frequency-as-self-information curve — instead of ticket 04's flat character table.
`the` gets 1 bold letter, `heteroscedasticity` gets 9.

### The headline finding: the risk in decision 3 was real, and measurably backwards

The ticket's chief worry was that a frequency rule would make the page **shoutier**,
because a 6k table would leave too many words reading as maximally rare. Measured
against the real store (The Pragmatic Programmer, 93,005 body tokens, extracted from
`ZBOOKSECTION.ZBLOCKS` and run through a port of `WordFeatureStore.normalize`):

| rule | mean bold ink |
|---|---|
| ticket 04's flat table (today) | **43.7%** |
| frequency-weighted, no backoffs | 34.3% |
| frequency-weighted + backoffs (shipped) | **32.2%** |

The page gets **calmer, not shoutier** — the fear didn't survive contact with the
numbers. The reason is that the flat table was *generous*: it gave every word of 6–8
letters 3 bold characters regardless of meaning, and most running text is 6–8 letters.

**But the OOV worry was still half-right, just misdiagnosed.** Raw miss rate was 15.8%
of tokens (12.8% in chapter 1) — and the misses were led not by hard words but by
`don’t` (189), `it’s` (143), `you’ll` (108), `you’re` (84). The table stores only
expanded forms, so under a naive frequency rule **the most common words on the page
would have shouted loudest** — the exact failure the ticket feared, arriving through a
door nobody was watching.

So the fix was not a bigger table. Four cheap deterministic backoffs in
`WordFrequencyTable.lookup` (`Resolution`: contraction / compound / morphological /
numeric) take the miss rate **15.8% → 8.8%**, and what survives is the book's actual
vocabulary — *pragmatic, orthogonality, refactoring, metadata, tracer, Demeter*. That
residue is exactly what emphasis should point at, so it is a feature.

**Decision 3 answered: the 6k table stays.** The upgrade to 30–50k SUBTLEX that ticket
15 asked for is *not* needed, and would have masked the contraction bug rather than
fixing it (SUBTLEX also stores expanded forms). The upgrade path in the file header
stays open if a future book proves otherwise.

### The other decisions

1. **Less bold, or also lighter ink? → both.** Length alone cannot make glue recede:
   the 1-letter floor on "of" is still *half the word*. So the head ink also eases to
   `minimumHeadInk` (0.72) at the importance floor. Ink is renderer-only — it changes
   no glyph widths — so it was free to add without touching the measurer. This is the
   most likely thing to want re-tasting; set `minimumHeadInk = 1.0` to disable.
2. **Zero emphasis for some words? → no, kept the 1-letter floor**, exposed as
   `minimumBoldLetters`. Ticket 04's wide-kern page reads as stepping stones and an
   unanchored word punches a hole in that texture. The knob is there to try 0.
4. **Syllable snapping → shipped and visibly working.** `Syllables.breaks(of:)` now
   returns break *locations* (the count falls out as `breaks + 1`, so one backwards
   hyphenation walk serves both callers and ticket 18's syllable count got cheaper).
   Verified live against `CFStringGetHyphenationLocationBeforeIndex`: `SIMple`,
   `LANguage`, `ENTRopy`, `REFACtoring`, `HOWever`, `TRACer`. It moves the boundary at
   most 1 letter (`snapDistance`), so it nudges rather than redraws.
5. **`EmphasisTunables`** added beside `PacingTunables`/`MagnifierTunables` in
   `ColumnLayout.swift`, including `meaningWeighted = false` which restores ticket 04's
   behaviour exactly — that flag is ticket 29's "Classic" arm, already wired.

### Shape of the change

- The desync constraint held, and more robustly than the ticket assumed: renderer and
  CoreText measurer both go through the single `Bionic.emphasis(of:)`, and because
  `normalize` strips outer punctuation, `"word,"` and `"word"` resolve to identical
  features. The layout engine's raw-string `widthCache` key stays valid.
- The importance curve moved onto `WordFeatures.importance(floor:)`, so ticket 18's
  `DifficultyScorer` and this share one shape and can never drift; only the floor is
  per-surface. Pacing behaviour is unchanged in practice (`difficultyStrength = 0`),
  but the contraction/numeral fix improves it for free whenever it is switched on.

### Verification, and one caveat

`WordFeatures.swift` + `WordFrequencyTable.swift` compile clean and were exercised
standalone (`swiftc`) over the word sets in the tables above — that is where the
snapping evidence comes from. **The full app build was not green at hand-off, for a
reason unrelated to this ticket:** four other agent sessions were editing this same
working tree concurrently, and one is mid-refactor of `ChapterSource.Section`
(`text` → `legacyText`) plus a `ReadingTypeTunables` that does not exist yet. The only
three compiler errors were in that session's half-written `ReadingView.swift`; none of
the five files this ticket touched produced any. Re-run the macOS build once the tree
settles before the taste pass.

### Assets

Measurement scripts are throwaway (`/tmp/oov.py`, `/tmp/ink.py`, `/tmp/emph/`); the
numbers that matter are recorded above and in the `Resolution` doc comment in
`WordFrequencyTable.swift`, deliberately placed where the next person to doubt the 6k
table will read it.
