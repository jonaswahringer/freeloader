# Prototype: "Continue where you left off" resume modal

Type: prototype (HITL)
Status: done-pending-taste-pass
Blocked by: 13

## Question

The cursor's last position in each book is already persisted (SwiftData, from ticket 05; the position representation was redefined by ticket 13's infinite scroll into `ReadingPosition.chapterIndex` + `.wordIndex`, a COLUMN word index). Build the resume UX on top of it: when the user opens a book that has a saved position past the very beginning, present a modal with two options:

- **Continue Where You Left Off** — the view scrolls to the saved position (animated, so the user sees where they're landing) and the pacing cursor is placed there, paused.
- **No, Thanks** — the book opens at the beginning; the saved position is kept (not erased) so pacing/scrubbing simply proceeds from the top.

## Port notes (ticket 13/14 column surface)

This ticket was first implemented on a worktree that had forked from an old commit before tickets 13 (infinite scroll) and 14 (centered auto-scroll) landed — its `ReadingView.swift` was still the **paginated** surface from ticket 05 (`Paginator`, `pageIndex`, page-turn animation). That branch's own ticket file claimed 13/14 "hadn't landed" in the tracker; that was an artifact of its stale fork point, not the real state of the project — 13 and 14 **are** built (see map.md, commits `13e3c40`/`4c03285`), they just weren't visible from that worktree's checkout. This write-up replaces that claim: the actual work here was **re-porting the ticket 16 integration onto the real, current column surface** (`ChapterLayout`, `ColumnView`, `scrollToCursor(_:animated:)`), not onto pagination.

What ported over **verbatim**: `ResumeModal.swift`'s presentation (parchment card, palette, copy, layout, `appeared` transition) — the palette helper names (`ReadingPalette.scrim/brand/ink/inkFaded/paperGlow`) already matched exactly, so the view needed no adaptation. `ResumeTunables` (40/20 word thresholds) and the overall decision shape (trivial / finished / ask) also carried over unchanged.

What was **rebuilt** for the column surface:
- **Landing mechanics.** The stale branch reused ticket 10's `NoteJump`/`apply(_:in:)` (section-relative addressing) to "animate a page-turn to the saved page/word." The current surface doesn't need that: `ReadingPosition.wordIndex` is *already* a full column word index (see `persistPosition()`), so landing is just `scrollToCursor(_:animated:)` — the exact primitive ticket 14 built for teleprompter centering, and the one the position-model doc comment at the top of `ReadingView.swift` already earmarked for ticket 16. A new `PendingResumeLanding` (mirrors `NoteJump`'s two-phase "set chapterIndex, finish in `present(_:)` once that chapter's layout lands" pattern) replaces the old `NoteJump`-based `landResume`.
- **Heading-word interaction (ticket 17, landed after the stale branch forked).** `ChapterLayout.words` now contains synthetic, zero-width heading stop words (`LayoutWord.isHeading`) interleaved with body text — one for the chapter title, one per titled section. These inflate a raw column-index count relative to a true body-word count, and a cursor is never supposed to rest on one outside of the heading-ignite treatment. Handled in two different ways depending on when the code runs relative to layout:
  - **Pre-layout (`restore()`, at book-open):** the saved chapter may not even be the one about to render — the book always opens at chapter 0, so building/laying out a possibly-distant saved chapter just to show a hint would be wasteful. `approxWordCount` (the original cheap whitespace-run scan) is now wrapped by two new helpers, `approxTotalBodyWords` and `approxBodyWordsBefore(_:in:)`, that walk the *same* segment shape `ChapterLayoutEngine.build` actually lays down (chapter-title heading, then per section: heading-if-titled, then body words) so a persisted column-index `wordIndex` converts to an accurate body-word position without ever touching CoreText or the real layout.
  - **Post-layout (landing a cursor, and the decline gate):** once a chapter's real `ChapterLayout` exists, use it directly and exactly — `nudgedAwayFromHeading(_:in:)` walks a landing index off any heading stop before the cursor is set (covers both `applyResume` and the plain fresh-chapter restore path in `present(_:)`), and `withinDeclineGate()` counts real non-heading words before the cursor (`column.words[0..<cursor].filter { !$0.isHeading }.count`) instead of comparing a raw column index straight against the threshold, which the original persistPosition() guard did (fine for it — no heading words existed yet in its fork).
- **Skip/ask timing.** The stale `resumeGate` flag existed to stop `present(_:)`'s auto-restore from racing ahead of the modal even when the saved chapter *was* chapter 0. That mechanic (and the name) carried over as-is — `present(_:)`'s fresh-chapter branch is gated by `resumeGate`, defaulting `true` and flipped `false` only when `restore()` has a genuine choice to offer.
- **Percent hint math.** Same chapter-relative-percent decision as before, but now explicitly BODY-word-relative (`bodyBefore / bodyTotal`, both heading-excluded) rather than a raw word-count ratio, so a chapter with a subheading near the top doesn't skew the shown percentage.

## Decisions made (unchanged from the original prototype)

**Presentation.** A small parchment card, same family as the Note composer (ticket 10) and Define/Explain modal (ticket 08): `ReadingPalette.paperGlow` fill, 18pt rounded corners, brand-amber hairline border, scrim behind. `Freeloader/Reading/ResumeModal.swift`. Shown only once the target chapter has actually rendered (`displayedLayout != nil`), per the ticket's ask.

**Hint shown.** Chapter title (serif, quoted, matching the DEFINE/EXPLAIN/NOTE kicker+quote pattern) plus **% through that chapter** — e.g. "You were 62% through this chapter." Chose chapter-relative percent over whole-book percent: it's informative enough to make the choice, and cheap to compute (a single-chapter word-count scan, not a whole-book scan). The percent is a fast estimate (`approxWordCount`/`approxBodyWordsBefore`, whitespace-run counting — no array allocation, no CoreText), not the exact layout-measured word count; fine for a hint, never used for layout.

**Skip thresholds** (`ResumeTunables` in `ResumeModal.swift`):
- **Trivial** — saved position is chapter 0 and fewer than **40 BODY words** in (`trivialWordThreshold`). Roughly the first paragraph / ~10s of reading at typical pace. Below this, land there directly and silently — no prompt.
- **Finished** — saved position is in the last chapter and within **20 BODY words** of its end (`finishedTailThreshold`, estimated via the same word-count scan). Below this, land there directly and silently too — "continue?" is a non-question once the book is done.
- Both thresholds are word-count estimates over chapter text, computed synchronously once at `restore()` (book-open) time.

**Decline semantics.** Declining does **not** touch the saved `ReadingPosition` immediately. `suppressPersistUntilRead` makes `persistPosition()` a no-op as long as the reader is still within the trivial zone (chapter 0, < 40 BODY words — `withinDeclineGate()`) — i.e. until they've genuinely read past the same threshold used for the trivial check, or navigated to a different chapter. The moment either happens, the gate lifts for the rest of the session and normal persistence resumes (now legitimately overwriting the old saved position). Reuses `ResumeTunables.trivialWordThreshold` for both jobs, which keeps the behavior easy to reason about.

**Skip-vs-ask flow.** `ReadingView.restore()` (on book open) computes trivial/finished directly from the saved `ReadingPosition` and the target chapter's raw text; only the genuine third case (a real, non-trivial, unfinished saved position) sets `resumePrompt` and holds the view at the beginning via `resumeGate`. `resumeGate` exists specifically for the edge case where the saved chapter *is* chapter 0 (e.g. a long single first chapter) — without it, `present(_:)`'s existing "fresh chapter, restore from readingPosition" logic would auto-jump to the saved word before the reader ever saw the prompt. **The book always opens visually at chapter 0** regardless of which chapter the saved position is in — declining just means normal reading proceeds from there; accepting jumps (possibly across chapters, via `PendingResumeLanding` — same two-phase pattern as `NoteJump`) to the saved word.

## Files touched (this port)

- **New:** `Freeloader/Reading/ResumeModal.swift` — `ResumeTunables`, `approxWordCount`, `approxTotalBodyWords`, `approxBodyWordsBefore`, `ResumePrompt`, `ResumeModal` view.
- **`Freeloader/Reading/ReadingView.swift`** (existing file, edited):
  - New `@State` block (`resumePrompt`, `resumeGate`, `pendingResumeJump: PendingResumeLanding?`, `suppressPersistUntilRead`), inserted after the ticket-10 notes state, before `var book: Book?`.
  - `restore()` — rewritten. No longer unconditionally copies `readingPosition` into `chapterIndex`/`cursor` (that silent auto-resume is exactly what this ticket replaces); now branches trivial / finished / ask using the `approxBodyWordsBefore`/`approxTotalBodyWords` heading-aware estimate.
  - `persistPosition()` — one new guard clause at the top (the decline no-op, via `withinDeclineGate()`).
  - `present(_:)` — two small, additive changes: (1) the "fresh chapter, pull from `readingPosition`" branch is gated by `resumeGate` and nudges off any heading word; (2) a new block mirroring `pendingJump` handling, for `pendingResumeJump`.
  - Body: added `.overlay { resumeOverlay }`; `plainKeysActive` now also checks `resumePrompt == nil` (Space/arrows shouldn't fire under the modal).
  - New `extension ReadingView { ... }` at the end of the file (before the `Comparable` clamp helper): `PendingResumeLanding`, `resumeOverlay`, `landResume(_:)`, `applyResume(_:in:)`, `nudgedAwayFromHeading(_:in:)`, `withinDeclineGate()`, `acceptResume(_:)`, `declineResume()`.
  - **Not touched:** `playbackLoop()`, `advance()`, `togglePlay()`, `centerOnCursor`/`centeredTargetY`, `ChapterBuilder.swift`, `ColumnLayout.swift`/`ColumnView.swift`, `PacingTunables`/`MagnifierTunables`/`ReadingMotion`, `ChapterLayoutEngine` — none of the pacing/playback/layout surface.

## What to taste-test

- Open a book with a meaningfully-advanced saved position (different chapter than 0): does the card read clearly, does "Continue" land cleanly on the right word (animated, at the reading focus), does "No, Thanks" genuinely leave the book at the top with the old position intact if you quit without reading?
- Open a book where the saved position is deep in **chapter 0 itself** (e.g. resume a long first/only chapter) — this is the trickiest case (`resumeGate`); confirm the book visibly opens at the top before the modal appears, not already jumped ahead.
- A saved position sitting on or near a section/chapter heading (e.g. quit right after a chapter switch) — confirm "Continue" never lands the cursor ON the heading's ignite treatment; it should nudge to the first body word.
- Nudge `ResumeTunables.trivialWordThreshold` / `finishedTailThreshold` up or down if 40/20 words feels off in practice.
- Whether chapter-relative percent is the right hint, or whole-book percent would feel more honest (deferred here for the cheaper compute — see rationale above).
- Copy: "CONTINUE READING" kicker, "You were X% through this chapter." — feel free to punch these up.
