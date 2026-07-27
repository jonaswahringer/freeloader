# Task: citation keys are stealing the sentence's ink

Type: task (AFK)
Status: open
Blocked by: —

## Question

The screenshot that opened this thread was meant to show *where a reference lives on the page*.
It accidentally showed a defect: in `[Bro95, McC95, DL99]`, the token `[Bro95,` is **amber
highlighted** — it has won one of ticket 26's two per-sentence emphasis slots, in a sentence
whose actual subject is *communication*.

The cause is mechanical and measured. `WordFeatures.normalize` strips edge punctuation, so
`[Bro95,` → `bro95` (`WordFeatures.swift:300-306`); `WordFrequencyTable` cannot resolve a word
containing digits (`WordFrequencyTable.swift:112`); and ticket 26's second revision made an
unresolvable word score as maximally rare unless keyness vetoes it — which it cannot, because a
citation key genuinely does occur more often in this book than in general English. A citation
key is therefore, by construction, the most "important" word in any sentence that contains one.

Ticket 26 already built the fix for the neighbouring case and stopped one token short: numerals
are detected (`isNumeral`, `ChapterBuilder.swift:252`) and excluded from the salience
competition, with the stated reason *"a page number or a figure reference never spends one of a
sentence's two highlights."* A citation key is the same class of thing and was never named. So
is a bare URL — `www.pragmaticprogrammer.com` normalizes to something no table resolves either.

**This ticket types citations and URLs as what they are, and takes them out of the competition.
It ships no new UI.** [Ticket 49](49-reference-card.md) hangs the reader-facing feature off the
role this creates, which is why this one goes first: 45 needs to know which words are citations,
and that question is worth answering once.

## Measured before filing (2026-07-27, against the live store)

One book on the shelf — *The Pragmatic Programmer*, 11 chapters — so **every number here is
n=1**. Treat them as existence proofs, not as a corpus.

- **59 inline citation occurrences** outside the bibliography, **47 distinct keys**. Top cited:
  `Mey97b` ×4, `GHJV95` ×3, then a long tail of ×2 and ×1.
- **65 URL-ish tokens** in body text (`https?://` or `www.`).
- The shape is stable: `[Key]` or `[Key, Key, Key]`, where a key is an initial capital, 1–4 more
  letters, two digits, and an optional disambiguating lowercase letter (`Mey97b`).

That is a **narrow** feature by volume and the ticket should be honest about it: 59 occurrences
in a 99K-word book. The argument for doing it anyway is that the defect is not narrow — every
one of those 59 lands in a sentence and silently outranks that sentence's real subject.

## What the codebase already decides for you

- **`WordRole` already exists with exactly this shape** (`ColumnLayout.swift:459-475`):
  `body / code / attribution`. Ticket 39 added `attribution` for quote citations; ticket 42's
  `sentenceRange(containing:)` then gated on `role != .body` to exclude both code lines and
  attribution words. A new case joins a pattern that is two tickets old, and it inherits that
  exclusion for free.
- **The emphasis seam is `ChapterBuilder`** (`:252` for the numeral veto, `:285-326` for the
  per-sentence salience pass). Ticket 26 moved emphasis so the settled bold split travels in
  `BuiltParagraph.emphases` and is never re-derived — one decision site. Do not add a second.
- **`ContentBlock` is the wrong altitude for this.** A citation is a *token inside* a paragraph,
  not a block; `ContentBlockKind` (`PDFExtraction.swift:59`) types whole blocks. The
  bibliography *section* is a different question and belongs to ticket 49.
- **Tokens are dirty by design** — a bare space split, no trimming (`ChapterBuilder.swift:63`),
  which is why `BookSearch` needed its own `trimmedOfPunctuation`. A detector must handle
  `[Bro95,` and `DL99].` as they actually arrive, not as they would arrive if someone had
  cleaned them.
- **Ticket 35's `startsWord` is the precedent for where a predicate belongs**: one definition of
  "matches" serving every caller, rather than three that can drift.
- **Nothing downstream migrates.** Positions, notes, search hits and checkpoints are word
  indices; this changes how a word is *scored and typed*, never how many words there are. Guard
  that with a before/after word count, the way ticket 32 did.

## Open decisions

1. **One role or two.** `citation` and `url` are different destinations (in-book vs outbound) but
   identical in every way this ticket cares about: neither is prose, neither should compete for
   emphasis, neither is part of a sentence for ticket 42's walk. One case `.reference` with the
   distinction carried elsewhere, or two cases — decide by what ticket 49 needs to branch on.
2. **Whether a multi-key bracket is one word or three.** `[Bro95, McC95, DL99]` arrives as three
   space-split tokens (`[Bro95,` `McC95,` `DL99].`), which is convenient — each already *is* a
   separately selectable word. But nothing guarantees a book spaces them, and `[Bro95,McC95]`
   would arrive as one token. Decide whether to split within a token or to accept whole-token
   granularity and record the limitation.
3. **Whether emphasis is suppressed or merely un-competed.** Ticket 26's numerals are excluded
   from *competition* but still **bold whole** (the user's `10,000` report). A citation key is
   the opposite case — it should almost certainly be quiet, not loud. But "quiet" has a floor:
   ticket 25's `minimumBoldLetters`/`minimumHeadInk` exist so no word is inkless. Measure what
   `[Bro95,` looks like at the floor before choosing.
4. **False positives.** The key pattern is tight, but a bracketed array index in prose, or
   `[1]`-style numeric citations, sit near it. `[12]` already normalizes to a numeral and is
   already vetoed, so the numeric case may need nothing. Sweep the real book rather than reason.
5. **Whether a citation is pronounceable by the pacing engine.** A HOLD or a weight change is out
   of scope, but the cursor still crosses `[Bro95,` at some speed. Today it is weighted as a
   maximally rare word, i.e. slow. Leaving that unchanged is defensible; changing it is a pacing
   decision and belongs with ticket 18's scorers, not here.

## Acceptance

Measured, not looked at — this is an AFK ticket with a number attached:

- The screenshot's sentence highlights *communication* (or whatever its real subject is), and
  `[Bro95,` does not. Before/after on the same paragraph.
- Across the real book: all 59 citation occurrences and 65 URL tokens carry the new role; a
  census of what each was scored before and after.
- Book word count byte-identical before and after (ticket 32's discipline).
- Ticket 42's paused-sentence wash does not treat a citation as sentence content — the same
  check that `role != .body` already buys for code and attributions.

Skills: none beyond the map's Notes; this is measurement and typing.

Related: 26 (the emphasis rule that causes this, and the numeral veto that is the template),
25 (the ink floors that bound "quiet"), 39 (the `attribution` role this follows), 42 (the
`role != .body` gate that inherits the fix), 35 (one predicate, not three), 32 (word-count
invariance as a guard), 45 (what this unblocks).
