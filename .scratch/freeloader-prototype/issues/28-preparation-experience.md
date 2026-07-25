# Prototype: the preparation moment — progress before the first read

Type: **prototype** (HITL)
Status: **claimed** 2026-07-26 — in progress
Blocked by: 27 (done 2026-07-26, commit 110d1a8) — unblocked

> **Coordinate with [ticket 32](32-llm-structure-pass.md) (added 2026-07-26).** 32 puts an
> LLM structure pass *inside* the import path, which can take import from seconds to
> minutes and adds a stage. Don't calibrate the bar on `StageWeights` from an import that
> 32 is about to change — check whether 32 has landed, and if not, leave room for a stage
> whose weight dwarfs the rest.

## Question

Ticket 27 makes the app do real work before the reader gets in. This ticket decides what
that wait *feels like* — and the user was explicit that it matters:

> Showing a loading state with a progress bar and animated icons (maybe inspired by Notion
> AI and Claude Code's loading spinners & wording as well) is crucial.

What exists today is the opposite of that: one indeterminate linear `ProgressView`, a grey
rectangle, and the fixed string *"Reading the PDF and finding its chapters…"* in the
importing card (`Freeloader/Library/LibraryView.swift:454-479`). It never changes, never
advances, and tells the reader nothing about what's happening or how long it'll take.

### What to decide

1. **Where does it live?** Two shapes, and they imply different products:
   - **On the shelf**: the importing card grows into a real staged progress card and the
     book simply isn't openable until it's ready. Non-blocking — the reader can do other
     things — but the "before you even enter the reading view" framing is weaker.
   - **A takeover**: tapping the book (or finishing import) leads into a full-screen
     preparation scene that resolves *into* the reading page. Stronger moment, but it traps
     the reader in a modal for a few seconds and needs an escape hatch.
   Ticket 24 made the shelf cool (`LibraryPalette`, 218°) deliberately so that everything
   warm on screen is a book. A preparation scene is the **bridge** between the cool shelf and
   the warm reading page — a candidate worth prototyping is one that literally warms as it
   progresses, landing on the parchment the reader is about to read.
2. **The copy.** Claude Code's register is a rotating present-participle verb with live
   elapsed time and a token count — honest, slightly playful, never fake. Notion AI's is a
   single calm line under a shimmer. Ours should be neither pastiche: the stages are real
   (reading the PDF, finding chapters, setting the type, warming chapter one) and naming them
   honestly is most of the win. Decide whether the verb rotates per stage or per beat, and
   whether elapsed time helps or makes 5 seconds feel like 30.
3. **Animated icons.** What's actually animating — a per-stage SF Symbol that settles as its
   stage completes, a page-of-text forming, a checklist filling in? Whatever it is has to
   read at 60fps *while the main thread is doing the import* — the persist stage is
   main-actor (`PDFImporter.swift:23-41`), so an animation that stutters exactly when the bar
   moves will look broken. Prefer animation that can't be starved, or move the stage off-main.
4. **Honest weighting.** Ticket 27's stages have wildly unequal durations (extraction
   dominates the 3–7s). A bar with equal-width segments will sit at 20% for most of the wait.
   Decide the weighting from measured stage times, not from stage count — and decide what the
   bar does if a stage overruns its estimate rather than freezing.
5. **The "ready" moment.** The map's fog already records this complaint for the wiki: *"a
   'notes ready' moment instead of the progress ring vanishing silently."* Same problem here.
   Does completion get a beat before the page appears, or does the page arriving *be* the
   beat?
6. **Failure.** The scanned/locked gate (`PDFExtraction.swift:137-151`) fires mid-progress and
   today surfaces as an alert. Decide whether the progress surface itself degrades into the
   error, which reads better than a bar disappearing behind a dialog.
7. **The two lanes.** Wiki generation runs for minutes after preparation finishes, shown by
   the amber ring (`LibraryView.swift:381-409`). Decide how "your book is ready to read" and
   "notes are still being written" coexist without the reader thinking the book is broken.
8. **Reduce Motion** — every animated element needs a still form.

### Constraints

- No fake progress. The bar maps to ticket 27's real stage signal or it doesn't ship; a
  smoothed/interpolated bar over real stage boundaries is fine, a timer pretending to be
  work is not.
- The preparation surface is the reader's first impression of a book they just chose. It
  should feel like the app is *reading ahead for them*, which is literally what it's doing.

### Vocabulary already fixed by ticket 31 (added 2026-07-26)

[Ticket 31](31-wiki-incomplete-warning.md) settled how the *reading* surface talks about
an unfinished wiki, and this ticket has to decide how "ready to read" and "still writing
notes" read side by side — so start from its answers rather than re-litigating them:

- The unit is **chapters, counted** ("12 of 31 chapters"), never a percentage.
- The wiki is described as the book's **notes**, and its unfinished state as "still being
  written" — with a *separate* line once the build has stalled, because "still being
  written" promises improvement that a `.failed` build won't deliver.
- The reading-surface caption is deliberately confined to the two modals. If the
  preparation scene also carries a wiki line, that's the *third* place it appears; decide
  whether the two signals merge into one "still reading ahead" story or stay distinct
  (readiness is seconds and blocking-ish, the wiki is minutes and never blocks).

### Acceptance

The user imports a book and doesn't mind the wait — ideally notices what the app is doing
and finds it reassuring rather than obstructive. If the honest verdict is "just make it
faster and show nothing", that's a legitimate outcome to record.
