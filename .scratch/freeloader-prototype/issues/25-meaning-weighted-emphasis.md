# Prototype: meaning-weighted emphasis (implement ticket 15's recommendation)

Type: **prototype** (HITL)
Status: open, claimed (agent session 2026-07-25)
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
