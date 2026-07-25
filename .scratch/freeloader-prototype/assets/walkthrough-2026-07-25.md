# Freeloader walkthrough — 2026-07-25

Replaces [walkthrough-2026-07-23.md](walkthrough-2026-07-23.md), which is **dead as a
script**: it was written against the paginated surface and a missing fourth pillar.
Since then tickets 09, 13, 14, 17–22 landed — there are no pages, the arrow keys mean
something else entirely, and retention exists. Control surface below re-derived from
HEAD (`579188a`).

## State going in

- HEAD builds clean on both platforms. `/Applications/Freeloader.app` was current as of
  the ticket-22 build; the delete button added during this session needs a fresh Run.
- Library on disk: *Hands-On Machine Learning* (43 ch), *Introduction to the Modeling and
  Analysis of Complex Systems* (20 ch), *The Pragmatic Programmer* (11 ch, imported 3×).
- **Everything below marked "judge" is something no agent can check** — the agent has no
  Screen Recording permission on this Mac, so all layout and feel is yours to confirm.

## What actually responds to what (current, not the old guide)

| Input | Now does | Old guide claimed |
|---|---|---|
| **Space** | Play/pause pacing | same |
| **← / →** | Checkpoint **Back / Forward** (ticket 19) | turn pages — **dead** |
| **↑ / ↓** | Scroll one viewport (0.85×) | — |
| **Click a word** | Move cursor there (drops a checkpoint if ≥24 words away) | same |
| **Click a heading** | Ignites that title, cursor jumps to it | — |
| **Double-click** | Select one word → Define/Explain/Note | — |
| **Drag from a word** | Select passage; auto-pauses | same |
| **Drag from whitespace** | **Nothing** (rejected) | turned pages — **dead** |
| **Scroll by hand** | Releases teleprompter centering, pauses, drops a checkpoint | — |
| **Esc** | Modals only — does *not* clear a selection | — |

Not wired, so don't hunt for them: hover magnification, pinch, swipe, any ⌘-shortcut
(there's no menu-bar command block), manually summoning a check-in, selecting a heading.

Back/Forward start disabled — the checkpoint stack is session-only and empty at launch.

## The walkthrough

### 0. Library & the new delete button (3 min)
Run from Xcode (⌘R) so the delete button is in the build you're testing.

- Each row now has a trailing trash button; click it → confirmation naming the book and
  what goes with it → **Delete Book** or **Cancel**. Two steps, no accidental loss.
- **Judge**: is the trash button too loud sitting in every row? Should it only appear on
  hover/selection? Does the confirmation say enough, or too much?
- Use it to clear the two duplicate *Pragmatic Programmer* imports.
- Import a fresh PDF. **Re-import is required to see ticket 20's content structure**
  (boxes, lists, quotes, code) — books imported before it landed have empty blocks and
  fall back to plain paragraphs. Watch the amber wiki ring appear on the row.
- Try a scanned PDF → friendly "no extractable text" alert.

### 1. Opening a book: the resume prompt (2 min)
A book always opens at chapter 0, then offers "Continue where you left off?" once the
chapter has rendered. It's **skipped** when the saved position is trivial (ch. 0, <40
words in) or the book is finished (last chapter, within 20 words of the end).

- **Judge**: does the card land at the right moment, or does it feel like it interrupts a
  page you were already reading? Is the chapter-relative % hint useful or noise?
- Try **No, Thanks** too — your saved place should survive until you actually read past
  the 40-word line.

### 2. Paced reading on the infinite column (10 min) — the core
Space to start. This is the surface three tickets reworked; it's the main thing to judge.

- **Auto-scroll / teleprompter (ticket 14)**: the column glides per line to keep the
  cursor at the focus fraction. At 600 WPM it should blend into continuous drift; at 150
  it should settle calmly. **Judge**: does it ever feel like the text is running away
  from you, or lurching?
- **Magnification**: cursor-driven Dock-style scale + push-apart. Still the biggest open
  aesthetic question from ticket 05. **Judge** at 25pt: too much, too little, right?
- **Scroll smoothness**: ticket 22 measured this from 57% → 16% main-thread duty cycle
  and you called it smooth. **Judge**: still smooth on a dense chapter after everything
  that has landed since?
- **Scroll-grab**: scroll by hand mid-playback — it should release centering and pause.
  Press Space; it should re-capture. **Judge**: is the hand-off legible or startling?
- **The hidden scrollbar** (known, on the map's fog): drag near the right edge and you
  may grab an invisible scroller. Confirm you can reproduce it — it decides whether that
  fog patch becomes a ticket.
- WPM popover (100–600, default 250). Effective speed runs ~10% under nominal.
  **Judge**: at your usual speed, does it read as guided rather than forced?
- "Aa" popover, 15–27pt. Re-layout no longer animates (that was the ticket-12 lag).
  **Judge**: do you miss the breathing resize?

### 3. Structure: headings, holds, blocks (8 min) — tickets 17 & 20
- Let the cursor reach a heading: the title should **ignite** amber with a glow and
  underline sweep, dwell ~1.9s for a chapter / ~1.1s for a section, then move on.
  **Judge**: is the ignite treatment right, and are the dwells right at *your* WPM?
- Let it reach a **section or chapter end**: it HOLDs — cursor rests on the last word
  until you nudge on with Space. This was the direct answer to your 600-WPM evidence.
  **Judge**: does the hold feel like a breath or a stall?
- In a freshly imported book, find a box, a list, a quote, and a code panel.
  Code is pause-at-block-then-skip in playback (you can still click into it).
  **Judge**: does the chrome read as part of the page or as bolted-on UI? Known nit —
  the cursor capsule can sit a hair off inside italic quotes.

### 4. Retention check-in (5 min) — never yet observed live
The fourth pillar. Grading has only ever been build-verified; **this run is the first
live round-trip.** It only fires when *auto playback* reaches a section/chapter end in a
real book, the section is ≥80 words, and that section hasn't been graded before.
Scrubbing onto the last word will not trigger it.

- Let playback run into a boundary in a substantial section. Answer in your own words.
- **Judge**: verdict (nailed/close/revisit) fair? Feedback encouraging without being
  saccharine? Does "Keep Reading" resume cleanly?
- Also test skipping ("Not now") — it should leave no trace and stay paused on the hold.

### 5. Define / Explain (7 min)
- Drag a passage → **Define** on a term the glossary knows. Answer should be wiki-grounded.
- Follow up. Close, reopen from the Discussions toolbar popover, follow up again — it
  should resume the same CLI session.
- **Judge**: answers land whole with no streaming (known gap). Does the wait feel broken?
- Check the reading position is untouched underneath.

### 6. Notes & checkpoints (7 min)
- Select → **Note** → save (an empty thought is a valid bare highlight). Look for the
  faint amber underline. **Judge**: does it fight the bionic text?
- "Save to notes" from a thread answer.
- Notes popover → tap a note in a *different* chapter → it should jump and land the
  cursor there. **Judge**: no arrival pulse — is the cursor landing marker enough?
- **Checkpoints**: after a few jumps, walk ← back through them and → forward again.
  Depth 5, session-only. **Judge**: does back-navigation land where you expected?

### 7. iPad (5 min)
Reading, scrolling, selection, notes, checkpoints work. Define/Explain and retention are
gated off (`unavailableOnPlatform`) — expected, iPad LLM strategy is still fog.

- **Judge**: the untested one is drag-vs-pan arbitration (ticket 13's watch item) and
  `.interacting` scroll-phase detection on a real trackpad/iPad pan (ticket 14's).

## Known gaps — recorded, not bugs

Retention grading unobserved live until now · no token streaming in the modal · note
anchors don't survive re-import · overlapping notes draw stacked underlines · schema-valid
junk wiki generations aren't caught (delete the file and relaunch) · figures/tables/images
lost in reflow, multi-column PDFs interleave · heuristic chapter detection is coarse
(Pragmatic Programmer → 11 chapters, 5 wiki-eligible; the LLM structure pass is unbuilt) ·
the column is one VoiceOver element after ticket 22 · iPad LLM strategy is fog.

## The verdict to declare

The map's destination is all four pillars end-to-end on macOS. All four are now **built**;
what is untested is whether they're *good*. At the end, say either:

- **Destination reached** — and what remains becomes fog/polish on the map, or
- **What's left** — the specific gap that still stands between this and the destination,
  charted as a ticket.
