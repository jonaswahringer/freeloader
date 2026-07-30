# Task: citation keys are stealing the sentence's ink

Type: task (AFK)
Status: **closed** 2026-07-30 — premise measured false; no code shipped, and that is the answer
Assignee: Jonas Wahringer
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

---

## Resolution (2026-07-30) — no, they are not, and they never were

The ticket asked for a fix to a defect that does not exist. Measured with the real rule
rather than read off a screenshot, **a citation key has never won an emphasis slot in any
shipped version of this app**, and neither has a URL. No code was written; the harness that
proves it is `Tools/EmphasisProbe`, which is the deliverable.

### 1. The citation half: vetoed twice over, since ticket 25

`WordFrequencyTable.lookup` has a `.numeric` branch (`WordFrequencyTable.swift:112`) for
exactly this token class. It does **not** leave a digit-bearing token unresolved — it scores
it at `numeralZipf = 6.0`, which is the *common* end of the scale, and sets
`impliesFunctionWord`, which makes `WordFeatures.isFunctionWord` true. So:

- `importance(floor:)` returns the floor, 0.15, for being closed-class;
- `isEligible` rejects it for being a function word, and rejects it again on
  `resolution != .numeric` (`ChapterBuilder.swift:288`).

The ticket's stated cause — *"`WordFrequencyTable` cannot resolve a word containing digits …
an unresolvable word scores as maximally rare"* — conflates `.numeric` with `.unknown`. They
are different cases with opposite consequences, and `[Bro95,` takes the harmless one.

Driven through the real `Bionic.wordEmphases` on the ticket's own sentence:

```
token       norm     resolution   fnWord  salience  bold/sig  highlighted
measuring   ...      direct       no       0.492      9/9         <<<
elsewhere   ...      direct       no       0.473      9/9         <<<
[Bro95,     bro95    numeric      yes      0.150      3/5          —
McC95,      mcc95    numeric      yes      0.150      2/5          —
DL99],      dl99     numeric      yes      0.150      2/4          —
```

`[Bro95,` gets an ordinary three-character bionic prefix, at the salience floor. **The two
words that did win the sentence are `measuring` and `elsewhere`** — so this sentence is
arguably chosen badly, but not by the citation.

Checked against history rather than assumed: the explicit `.numeric` veto in `isEligible`
landed with ticket 26's second revision (`d3765e0`), but `impliesFunctionWord` and the
`.numeric` resolution have been there since ticket 25 (`d2acb39`) — so under the first
revision's absolute-threshold rule the key scored 0.15 against a 0.54 bar and lost there too.
There is no build in this repo's history where the screenshot's reading is true.

**What the screenshot actually showed.** Salience drives no colour anywhere: emphasis is
weight, and amber belongs to the pacing cursor, the selection wash, note underlines, search
hits and the heading ignite. A single amber token is the cursor sitting on it. (Which does
retire decision 5 of this ticket by inverting it: the ticket guessed a citation is *slow*
because it scores as rare; being closed-class, it is one of the fastest words on the page.)

### 2. The URL half: not highlighted either, for a different reason

`www.pragmaticprogrammer.com` normalizes to `wwwpragmaticprogrammercom` — `.unknown`, not
`.numeric`, so the ticket's instinct that it is a separate case was right. But ticket 26's
second revision already covers it: `salience` returns **keyness alone** for an unresolved
word (`ChapterBuilder.swift:269`), and a URL's keyness is 0 unless the book repeats it enough
to beat the `outOfTableExpectedZipf` floor — about 22 occurrences of the *same* URL in a 99K
book. Measured salience: **0.000**. What a URL does get is a 40% bionic prefix over a very
long token (`https://exampl` bold), which is ticket 04's flat rule meeting a token that is not
a word — visible, unrelated to salience, and not what this ticket was about.

### 3. The corpus this was measured against no longer exists

Every number in this ticket came from *The Pragmatic Programmer*, **the only book on the
shelf on 2026-07-27 and gone by 2026-07-30**. The store now holds the four generated fixtures
plus the QA fixture, and the source PDF is not on this machine, so those 59 occurrences and
65 URLs cannot be re-measured by anyone.

Across the four books that *are* on the shelf, with the real rule (`EmphasisProbe census`):

| book | tokens | bold whole | bracketed citations | URLs | alphanumeric (`TR-880`, `E_FENCED`) |
|---|---|---|---|---|---|
| Tidewater | 6,982 | 11.9% | 0 | 0 | 0 highlighted of 0 |
| The Ferrite Runtime | 4,460 | 15.2% | 0 | 0 highlighted of **1** | 0 highlighted of 36 |
| Thermal Drift | 5,822 | 18.3% | 0 | 0 | 0 highlighted of **199** |
| The Kitchen Sink | 2,026 | 14.1% | 0 | 0 | 0 highlighted of 0 |

Two things follow. The detector this ticket asked for would have had **zero test cases** in
the entire corpus — the map's own complaint about ticket 37 ("built, build-verified only,
never seen to fire"), booked in advance. And the 235 alphanumeric tokens that *do* exist are
all correctly quiet, which is the `.numeric` veto working in the field.

### 4. What the measurement found instead: the numerals

The defect class in this ticket's title is real and present; the culprit is a token class the
ticket named as *the template for the fix* rather than as a suspect. Numerals are excluded
from the sentence competition and then **bolded whole unconditionally** anyway
(`full = chosen.contains(i) || isNumeral(ink)`, `ChapterBuilder.swift:230`), so they do not
*spend* a highlight — they are simply granted one.

Share of all fully-bold ink that is numerals: **47.3%** (Thermal Drift), 26.7% (Kitchen
Sink), 23.6% (Tidewater), 15.4% (Ferrite). In the academic book that is 503 bold-whole
numerals against 560 bold-whole words — the treatment means "important word" about half the
time and "there is a number here" the other half.

And the top forms are exactly what ticket 26's own doc comment promised would never happen:
`(3.2)`, `(3.6)`, `4.1`, `3.1`, `5.1` — table, equation and section cross-references, because
`normalize` strips the dot and `3.1` becomes the numeral `31`. One real sentence, six
bold-whole tokens, four of them numbers:

> **Table 5.1** sets the full **model** against four alternatives, and the **correction**
> reduces the whole-array **RMSE** to **10.6** mK, a factor of **4.3**, using **equation**
> **(3.6)**.
>
> (bold-whole as shipped: `5.1`, `RMSE`, `10.6`, `4.3`, `equation`, `(3.6)` — while
> `correction`, the highest-scoring word in the sentence at 0.845, is not)

**Deliberately not fixed here**, for two reasons. It is a taste call sitting directly on top
of the user's own report that `10,000` read as `10`, and the honest split — a *quantity* is
read, a *cross-reference* is a label — is a decision for the human, not an AFK task. And the
one book where it looks alarming is a synthetic instrumentation paper; generalising 47.3%
from it would be precisely the mistake this ticket's own "existence proofs, not a corpus"
warning names. Graduated to its own ticket.

### 5. What ticket 49 inherits

- **It unblocks, and it loses its reason to be blocked.** The role this ticket was to create
  exists only to serve 49's Source door; with no emphasis defect to fix, typing references is
  one predicate with one consumer, and it belongs in the ticket that can judge whether the
  card opens the right thing. Decisions 1 and 2 here (one role or two; whether to split
  within a token) move to 49 unanswered.
- **49 has no book to demonstrate on.** Zero bracketed keys and one URL across the whole
  shelf. `Tools/PDFFixtures` is the way to get one — but it is deterministic on purpose, and
  the pdf-fidelity audit's baselines are pinned to the current four PDFs, so this wants a
  *fifth* fixture book rather than an edit to `03-thermal`.
- **A fact 49 will need:** `WordFeatureStore.normalize` strips inner punctuation entirely, so
  a URL's dots and slashes do not survive it. Any resolution must work off the raw token, the
  way `BookSearch` had to (ticket 35).
- Acceptance item 4 of this ticket was **wrong as written** and should not be carried into 49.
  It asked that a citation be excluded from ticket 42's sentence wash "the same check that
  `role != .body` already buys for code and attributions" — but code lines and attributions
  are whole *blocks*, and a citation sits *inside* a sentence. `sentenceRange` breaks its walk
  on the first non-`.body` word (`ColumnLayout.swift:673, 685`), so giving a mid-sentence
  token a new role would truncate the wash at it. If 49 adds a `.reference` case it must be
  admitted to the walk, not excluded from it.

### Reproducibility note

A concurrent session was editing `PDFExtraction.swift` in the working tree throughout this
measurement (caption and footnote block kinds), so every census was re-run in a detached
worktree at committed `HEAD` (`41a6942`). **All quoted figures are byte-identical between the
two** — token counts, highlight counts, shape tables. So the numbers above are reproducible
from the commit, and the in-flight extraction work is emphasis-neutral as it stands.

Also worth knowing for the next session: building this probe type-checks the entire app
source set minus `FreeloaderApp.swift`, which is a stronger build check than the app target
alone gives you for free.

### Deliverable

`Tools/EmphasisProbe` — the app's real emphasis pass, driven headlessly over an extracted
book, in the shape `ExtractProbe` established. The map has wanted this since ticket 26's
method note; every claim above is one of its four modes.
