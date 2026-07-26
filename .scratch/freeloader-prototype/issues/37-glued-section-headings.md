# Task: headings the extractor glued to the prose

Type: task (AFK)
Status: **closed** 2026-07-26 — built, **build-verified only, not yet observed live**
Blocked by: —

## Question

Chapter 4 of *The Pragmatic Programmer* opens `You Can't Write Perfect Software Did that
hurt? It shouldn't.` — a section heading welded to the front of the body paragraph, in a
section whose title is NULL. [Ticket 36](36-heading-rhythm.md) found it while fixing
heading spacing and could not touch it: no amount of spacing helps a heading that was never
typed as one.

## What the measurement said — and it inverted the ticket

Surveyed against the **live** store (see the harness note below — the first survey was of a
deleted book):

| | count |
|---|---|
| sections in the library | 237 (one book) |
| sections with no title | 9 |
| …of those, legitimate chapter openers | 8 |
| **real glued headings** | **1** |
| over-detected (garbage) titles | ~2, both on back-matter promo pages |

The suspicious-looking single-letter titles in Appendix B (`B`, `E`, `F`, …) are **correct** —
that appendix is the book's index and those are its alphabetical dividers. `DBC` is Design
By Contract.

So section-title detection runs at roughly **1 miss in 237**, and the map's long-standing
fog about an LLM chapter/section re-cutter is **not** justified by this book: the general
machine would be built for a single instance. What is justified is the narrow case, because
it is unreachable any other way — nothing in the text distinguishes "chapter opener with no
heading" from "heading glued to the opener".

## Answer

Extended [ticket 32](32-llm-structure-pass.md)'s existing pass rather than building a second
one. Four small additions, no new call sites and no new lane:

1. **New candidate reason `untitledOpening`** — block 0 of a section whose title is empty,
   and too long to be an epigraph. On the real book this adds **9 candidates** to a pass
   that already sends ~165; 8 of the 9 are the innocent case, and that is fine, because
   resolving exactly this kind of doubt is what the pass is for.
2. **New verdict field `heading`**, alongside `attribution`.
3. **`promote(_:into:at:)`** — the safety boundary, deliberately the same shape as ticket
   32's `unmerge`, pointed at the block itself instead of the next one. The heading is only
   applied when it is a **verbatim prefix** of the text we sent. Three further guards, each
   closing a distinct failure:
   - the section must still have **no title** (never overwrite one the extractor got right);
   - the heading must not be the **whole** block (or that prose would vanish from the column,
     the search index and the wiki at once);
   - the remainder must start with a capital or a digit — which is what the split *claims*
     (`…Software` | `Did that hurt?`). A cut landing mid-sentence means the model mis-drew
     the boundary, and nothing moves.
4. **Write-back learned titles.** `write(_:into:)` had only ever written `blocks`; it now
   writes a title too, and only ever from empty to something.

The prompt says plainly that a missed heading costs one plain-looking page while a wrong one
deletes a sentence from the book, and to omit when in doubt. The guards are what enforce
that; the prompt only makes agreement likely.

### Deliberately not done

**Mid-section glued headings.** A heading glued into block 5 of a section would require
*splitting* the section, which does invalidate note anchors and reading positions for
everything after it. Zero instances measured, so it stays fog. Promoting a block-0 heading
needs no split at all — the section already exists and merely has an empty title, which is
why this was cheap.

### Verification status — read this before trusting it

macOS `xcodebuild` **BUILD SUCCEEDED**, and the guards are covered by construction. But the
pass has **not been run live**: `Book.structureRefinedAt` is already stamped for the only
book in the library, so the pass will not re-run without clearing that stamp, and doing so
re-spends the whole book's classification budget. Acceptance test is therefore either the
next import, or a deliberate re-run with the stamp cleared. **Nobody has yet seen this
promote a heading.**

## Harness note — a stale read nearly produced a phantom bug

The first survey of this ticket was **wrong**, and the way it was wrong is worth carrying.
`sqlite3 "…default.store?immutable=1"` — the incantation this project's notes recommend for
reading the store while the app holds it open — tells SQLite the file cannot change, so it
**skips the write-ahead log**. Freeloader's WAL was 3.4MB. The read returned an hours-old
snapshot with **two** books (`Z_PK` 11 and 12) where the app had **one** (`Z_PK` 13).

That disagreement looked exactly like a library bug dropping a book, and a whole survey —
including half the "garbage title" findings — was run against a book the user had deleted.
The fix: copy `default.store`, `-wal` and `-shm` together and read the copy without
`immutable`, so SQLite replays the log. **If the store disagrees with the UI, suspect the
WAL before suspecting the app.**
