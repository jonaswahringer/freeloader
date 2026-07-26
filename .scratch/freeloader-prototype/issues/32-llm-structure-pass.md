# Prototype: the LLM structure pass — type the blocks the font metadata can't see

Type: prototype (HITL)
Status: **reopened then closed** 2026-07-26 — the first close was wrong; see
"Reopened" at the bottom. The pass had never written a block in the app.
Blocked by: —

## Question

Ticket 20 built structure end-to-end and it works — where the *signal* exists. On the
user's real library the signal mostly doesn't, and ticket 20 measured that and shipped
anyway, naming the LLM structure pass as the upgrade path. This ticket builds it.

### The evidence (measured 2026-07-26 against the live store, not reasoned)

The user hit it in the reading view: topic **4 Good-Enough Software** opens with a King
Lear epigraph that renders as ordinary body prose, with the attribution glued to the
joke that follows. The stored blocks say exactly why:

```json
{"kind":"paragraph","items":[{"text":"Striving to better, oft we mar what's well."}]}
{"kind":"paragraph","items":[{"text":"King Lear 1.4 There's an old(ish) joke about a U.S. company…"}]}
```

Block-kind census over the whole library (`ZBOOKSECTION.ZBLOCKS`, 228 sections):

| paragraph | box | code | numberedList | bulletList | quote |
|---|---|---|---|---|---|
| 1417 | 200 | 189 | 115 | 7 | **0** |

**Zero quotes.** The italic-serif / softened-ink / amber-left-rule quote treatment ticket
20 designed and built has never once been on screen. Its detector keys on italic font
traits, and ticket 20's own answer records that PDFKit's font substitution erases italic
metadata across all 352 pages of this book (`quote=0`, confirmed by font probe).

The epigraph pattern is systematic — 26 sections open with a short standalone paragraph,
and the attribution lands inconsistently:

- `4 Good-Enough Software` — "Striving to better…" → **"King Lear 1.4 There's an old(ish) joke…"** (glued)
- `44 It's All Writing` — "The palest ink…" → **"Chinese Proverb Typically, developers don't give…"** (glued)
- `26 Decoupling and the Law of Demeter` — "Good fences make good neighbors." → "Robert Frost, "Mending Wall"" (split, by luck)

This is verbatim the ticket-06 epigraph-merge bug that **ticket 20's Question claimed
quote detection would fix** ("also fixes the recorded ticket-06 limitation where
epigraphs merge into the first paragraph"). It didn't, because the fix keyed on a signal
this book doesn't emit.

Ticket 20 recorded two more misfires from the same root cause, both still live:

- **Boxes over-fire on footnotes** in DDIA — footnotes sit in the same smaller-font band
  as callouts and PDFKit gives no border geometry to tell them apart (`box=267`).
- **The TOC types as `numberedList`** — structurally list-shaped, semantically front matter.
- **`code=1` in DDIA**, implausible for a systems book — ticket 20 flagged it and didn't chase it.

### What to decide and build

**Scope was set with the user (2026-07-26): the whole detection-quality bar, not just
epigraphs.** The mechanism is the offline import-time LLM pass ticket 20 deferred and the
map's fog already names, running on ticket 07's ContextAssembler machinery through ticket
30's lanes. **Re-import to see the fix is acceptable** — the user chose it over an
in-place `ZBLOCKS` repair migration; no back-fill path is owed.

Open decisions:

1. **What does the model actually see, and how much of it.** 228 sections is a lot of
   calls. Per-chapter batch? Only blocks the heuristics flag as uncertain? The map has a
   strong precedent here — ticket 26 decided *local and deterministic as the base, LLM as
   an upgrade that must never be a prerequisite*. The cheap answer may be to keep every
   confident heuristic and spend the pass only on the ambiguous middle (short paragraphs,
   small-font runs, list-shaped front matter). Decide this first; it sets cost and latency.
2. **Which lane.** Ticket 30's whole point is that lanes are separated by *task shape*,
   not subject — and block typing is a mechanical n-way pick over short text, which is
   what `classification` (haiku@low, background) already is. Reusing it tests ticket 30's
   own principle; a new `structure` lane needs a reason beyond "different feature".
3. **Import time.** This lands work *inside* the import path that ticket 27 turned into
   measured stages (`BookPreparer`, `StageWeights`) and that **[ticket 28](28-preparation-experience.md)
   is currently designing the wait screen for.** An LLM pass could take import from
   seconds to minutes and changes what the wait *is*. Either land ahead of 28 so it has
   real stage timings, or hand 28 a named stage and a weight. Coordinate — don't let 28
   ship a bar calibrated on an import that no longer exists.
4. **Degradation.** Claude unavailable / rate-limited / a junk generation must leave a
   book importable with today's heuristic typing, not a failed import. (The wiki already
   has one observed schema-valid-junk generation on record — fog.)
5. **Quality bar and how it's judged.** Ticket 20's bar was "wrong-but-plausible type,
   never wrong content" and it passed while being useless for quotes. This ticket needs a
   bar that would have caught that — a census with expected counts per book is a start:
   *The Pragmatic Programmer* should end with a non-zero `quote` count and its TOC out of
   `numberedList`.
6. **Attribution as a first-class thing.** "King Lear 1.4" is not the quote and not the
   body — does `ContentBlock` grow an attribution field, does the attribution become its
   own item, or does the renderer just get a trailing-item convention? Ticket 20's `label`
   (box headers) is the nearest precedent.

Acceptance is the human opening topic 4 in a re-imported Pragmatic Programmer and seeing
a Shakespeare epigraph set as a quote with its citation — the thing that started this.

Related: 20 (built the renderer this finally feeds), 06 (original epigraph-merge bug),
07 (ContextAssembler), 30 (lanes), 27/28 (import stages and the wait). Chapter/section
detection shares this machinery and stays in fog — see the map.

---

## Resolution (2026-07-26, commit d15fd3e) — done pending taste pass

Built, and **measured against the real book at every decision**. Two of the ticket's own
premises did not survive that, including the one about where the pass runs.

### The result

Re-typing the whole of *The Pragmatic Programmer* (11 chapters, 237 sections):

| kind | heuristics only | after the pass |
|---|---|---|
| paragraph | 1424 | 1456 |
| box | 132 | **73** |
| code | 190 | 204 |
| numberedList | 116 | 116 |
| bulletList | 7 | 11 |
| **quote** | **0** | **9** |
| **total words** | **96,493** | **96,493** |

`quote` is off zero for the first time — ticket 20's italic-serif treatment can finally
appear. `box` halving is the footnote over-fire being corrected. And the word count is
**byte-identical**, which is the bar, not a nicety: see the safety boundary below.

The acceptance case, verified end to end:

```
── 4 Good-Enough Software
  [0] quote      label=King Lear 1.4
      Striving to better, oft we mar what's well.
  [1] paragraph  label=nil
      There's an old(ish) joke about a U.S. company that places an order…
```

The epigraph is a quote, the citation is attached to it, and the joke that follows starts
where it should. That is the ticket-06 bug, open since import existed, closed.

### Decision 3 was wrong, and measurement is what proved it

The plan put the pass inside import and handed ticket 28 a named stage — which was built,
wired, and then **removed**, because the numbers made it indefensible:

- **47–88 seconds per call**, measured across 10 real calls (`claude-metrics.jsonl`).
- ~10 calls for one book ⇒ **import would go from 4 seconds to ~10 minutes.**

No wait screen redeems that, and ticket 27 exists specifically to get the reader reading
sooner. So the pass joins the lane the app already has for minutes-long work: kicked off
beside `WikiGenerator.ensureWiki` and `SubjectClassifier.ensureSubject`, invisible, free to
fail. Import is 4 seconds again and ticket 28's bar is untouched — **the coordination
banner is resolved by the pass leaving 28's territory entirely.**

Consequence, stated plainly: this is **the first thing in the app that rewrites
`BookSection.blocks` after import**, which were write-once. The guard that keeps it safe is
that a chapter the reader currently has open is skipped — re-typing blocks under a reader
re-lays out the page beneath them. That is ticket 26's decided policy for the wiki emphasis
boost, applied to the same class of problem. `Book.structureRefinedAt` makes it once-per-book.

### The batch-size mistake, which is the most useful thing here

Per-call cost is almost entirely **fixed**: ~$0.05 for a ~5K-token prompt is roughly 50K
tokens of Claude Code CLI overhead per invocation. That argues for enormous batches, so the
batch went to 60 candidates. Over the whole book that setting found 9 quotes — and **missed
the King Lear epigraph whose exact text is quoted in the pass's own prompt.**

Re-run as a single 5-candidate chapter batch, the same model at the same lane caught it,
attribution and all, **in 23 seconds** — a third the latency of the 60-candidate call.

**Cheaper per candidate is not cheaper per correct answer.** Batching is now per chapter
(cap 30), which is also the unit the refiner writes back in. Anyone tempted to raise it to
save money should read this paragraph first.

### Candidate selection, tuned not guessed

Only the ambiguous middle is sent — blocks whose heuristic verdict rests on a signal known
to be unreliable. The epigraph threshold was swept against the real book:

| max chars | section-opening paragraphs flagged (of 217) |
|---|---|
| 80 | 23 |
| 120 | 30 |
| **150** | **31** |
| 200 | 48 |
| 320 | 98 |

150 sits on a plateau — 120→150 adds one candidate, 150→200 adds seventeen. The first
draft used 320 and flagged **191 of 237 section openings**, i.e. questioned 80% of the
book: wasteful, and risky, since every unnecessary candidate is a chance for the model to
re-type something already correct. Final census: 31 epigraph candidates + 124 unlabelled
boxes + 10 list-shaped = 165, about 10% of the book's blocks.

### The other decisions

1. **What the model sees** — answered above: the ambiguous middle, per chapter, with the
   candidate's text and the *first line of the block that follows* (which is where a merged
   citation ends up).
2. **Lane: `.classification`** (haiku@low, background), reused rather than invented. Ticket
   30's principle is that lanes separate by *task shape*, and this is a mechanical n-way
   pick over short text — the same shape as picking a subject icon. It also inherits the
   background 1-slot cap, so a book being re-typed can never make a reader wait for a
   Define. Worth noting the lane was tuned for "once per book" and now carries ~11 calls
   per book; nothing about it broke, but it is no longer a trivial lane.
4. **Degradation** — every failure path returns the input book untouched: Claude
   unavailable, rate-limited, malformed JSON, an unparseable verdict, a verdict for an
   index that no longer matches. The book is fully readable with heuristic typing
   throughout; the pass is never a prerequisite.
5. **Quality bar** — the census above, plus `StructurePass.census(of:)` which reports what
   a book *would* be asked about before a single call is made. Ticket 20's bar
   ("wrong-but-plausible type, never wrong content") passed while being useless; this bar
   would have caught that, because `quote = 0` is right there in the table.
6. **Attribution reuses `ContentBlock.label`** rather than growing a field. It is already a
   block-level optional that flows untouched through `BuiltBlock.label`, so this costs no
   migration and no plumbing — the doc comment now defines `label` relative to `kind` (box
   header / quote citation). It renders as a **decoration**, not flowed words, following
   the box label: an attribution is not prose, and the pacing cursor should not sweep
   "King Lear 1.4" at 300 words a minute.

### The safety boundary — how "never wrong content" is enforced, not requested

A verdict may only change a block's `kind` and set an attribution. **Block text is never
taken from the model.** The un-merge is the one operation that moves prose, and it only
fires when the returned citation is a **verbatim prefix** of the following block — if the
model paraphrases or invents a citation, the prefix match fails and nothing moves. That is
why the word count is identical before and after, and it is a property of the code rather
than of the prompt.

### Verification

- macOS build green; the **staged tree** typechecked in isolation before commit, because a
  concurrent session is mid-flight on ticket 33 in `ColumnView.swift` — only this ticket's
  hunk was committed from that file.
- The census, the epigraph sweep, the per-call latencies and the King Lear result above are
  all from real runs against the real PDF, not estimates.
- **Not verified in the app UI.** The pass was driven through a CLI harness over the real
  extraction pipeline; the background lane, the skip-the-open-chapter guard, and the
  rendered attribution line have not been watched in the running app. First re-import
  exercises them.
- **Known gap:** recall is partial and unquantified. 9 quotes were found at batch 60; the
  per-chapter setting demonstrably does better on the one case tested, but the whole book
  has not been re-run at that setting (~11 calls, several minutes, real quota). What the
  true quote count *should* be is unknown — nobody has counted the epigraphs by hand.

---

## Reopened (2026-07-26, same day) — the user saw the epigraph still glued

The user rebuilt, deleted and re-imported the book, opened topic 4, and saw exactly
the screenshot that opened this ticket: "King Lear 1.4 There's an old(ish) joke…"
still glued to the joke.

Measured against the live store before touching anything:

```
ZBOOK.ZSTRUCTUREREFINEDAT = NULL
"4 Good-Enough Software": [0] paragraph "Striving to better…"
                          [1] paragraph "King Lear 1.4 There's an old(ish) joke…"
```

**The pass had never written a single block.** Not "wrote the wrong thing" — never
wrote. Five defects, each of which alone was enough:

1. **The skip-the-open-chapter guard skipped the first content chapter, always.**
   `PDFImporter` creates a `ReadingPosition` *at import*, pointing at
   `firstContentChapterIndex` — 1 for this book, since chapter 0 is Front Matter.
   `write` skipped `ci == readingPosition.chapterIndex`. Chapter 1 is where the King
   Lear epigraph lives. So the pass skipped its own acceptance case on every import,
   and stamped `structureRefinedAt` anyway, so it never retried. **A saved position
   is a bookmark, not a reader.** The signal now comes live from `ReadingView`
   (`readerOpened`/`readerClosed`), and a chapter refined while genuinely on screen
   is *held* and flushed when the reader turns the page — not dropped.
2. **All-or-nothing write.** ~11 calls at 47–88s, then one write at the end. The
   user's re-import ran 5 calls (~$0.25, visible in `claude-metrics.jsonl` at
   10:53–10:58Z) and was quit before the end: nothing written, nothing stamped, all
   of it lost. A chapter is now the unit of work and lands as it completes.
3. **No launch sweep.** `ensureStructure` was called only from the import-success
   handler. `WikiGenerator` has `scan`, `SubjectClassifier` gets swept — this had
   neither, so a book whose 10-minute run was interrupted was never picked up again.
   Now swept at launch beside the other two.
4. **`maxTurns = 2`.** Every other schema-passing lane sets 6–12 (`SubjectClassifier`
   6, `WikiGenerator` 8) and `ClaudeService`'s own header says >= 8, because
   `--json-schema` spends a turn. At 2 this threw `maxTurnsExceeded` and dropped a
   whole chapter. Now 6.
5. **A failed chapter was stamped as a finished one.** A dropped call and a chapter
   with nothing to ask both returned "nothing", so the book was marked done either
   way — the same mistake as (1), one level down. `ChapterOutcome` now separates
   *unchanged* from *incomplete*, and the stamp is withheld until every chapter has
   actually been written.

### Why it survived the first close

The first resolution's own Verification section says it: **"Not verified in the app
UI."** The pass was driven through a CLI harness over the extraction pipeline, so
the app's path — `ClaudeService`, the reading-position guard, the write-back, the
stamp — was never executed. Every defect above lives in exactly that untested gap.
The census that was offered as the quality bar was computed in the harness too, so
it measured a code path the reader never runs.

The runtime version of that bar now exists: each batch records what it did.

```
{"note":"structure: asked 10, 10 verdicts, 0 disagreed, 0 re-typed"}   ← Front Matter
{"note":"structure: asked 4, 4 verdicts, 1 disagreed, 1 re-typed"}     ← chapter 1
```

A billed call that changes nothing used to be indistinguishable in the log from one
that changes everything, and a decode failure after a *successful* call left no
trace at all — cost logged, no verdicts, no error. Both are now lines of their own
(`note`, and `error: "structure: …"`).

### Verified in the running app, not in a harness

```
── 4 Good-Enough Software  (chapter 1 — the chapter that used to be skipped)
  [0] quote      label='King Lear 1.4'
      Striving to better, oft we mar what's well.
  [1] paragraph
      There's an old(ish) joke about a U.S. company…
```

`King Lear 1.4` is gone from body text and present as the block label; the epigraph
text is intact. That is the ticket-06 bug, and this ticket's acceptance case, closed
for real this time.

**What is still not proven:**

- **The word-count bar was not re-checked.** The "byte-identical" claim needs a
  pre-pass snapshot of the same import; the only before-store available is a
  *different* import, and the two already differ before any pass runs (box 135 vs
  130, code 189 vs 194) — extraction is not deterministic across imports. Observed
  delta was −4 words, of which 3 are the citation moving into the label.
- **Recall is still partial and unquantified**, unchanged from the first close.
  Front Matter returned `0 disagreed` on 10 candidates; nobody has counted this
  book's epigraphs by hand, so the true target is still unknown.
- **The deferral path was not observed firing.** A chapter refined while its reader
  is looking at it should be held and flushed on page turn; that branch has code and
  a rationale but no observed run.

### The cost of the retry policy, stated plainly

Withholding the stamp on failure or on a held write means the next launch re-runs the
**whole** book, not just the missing chapter — there is no per-chapter progress
record. That is a deliberate trade (never silently declare an unfinished book
finished) and it is affordable at ~$0.5/book, but if a book ever fails permanently it
will pay that on every launch. Per-chapter refinement state is the fix if that bites;
it was considered and deferred.
