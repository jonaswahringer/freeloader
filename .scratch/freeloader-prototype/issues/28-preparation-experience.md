# Prototype: the preparation moment — progress before the first read

Type: **prototype** (HITL)
Status: **closed** 2026-07-26 — done pending taste pass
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

---

## Resolution (2026-07-26, commit 356dcbf) — done pending taste pass

Built. Two of the ticket's premises were corrected by measurement — the honest weighting
it asked for turned out to be *more* lopsided than feared, and the animation risk it
warned about turned out not to exist.

### What the stage timings actually say

`StageWeights` had real data from ticket 27's imports on this machine:

| stage | measured | share | equal-fifths would show |
|---|---|---|---|
| reading | 2.887s | **70.6%** | 20% |
| structuring | 0.305s | 7.4% | 20% |
| cover | 0.151s | 3.7% | 20% |
| saving | **0.000043s** | ~0.001% | 20% |
| typesetting | 0.750s | 18.3% | 20% |

Decision 4 was right and then some: a five-segment equal bar would sit at 20% through
70% of the wait. Weighting is already measured (ticket 27 built `StageWeights`), so this
ticket only had to decide what happens *between* boundaries — see below.

The 43-microsecond `saving` stage is the interesting one, because it falsifies decision 3.

### Decision 3 was insurance, not a fix — say so plainly

The ticket predicted the main-actor persist stage would starve the animation "exactly when
the bar moves". It cannot: `PDFImporter.importPDF` is `@MainActor` but does its heavy work
inside a `Task.detached`, and the only genuinely main-actor stage costs **43µs**. The main
thread is essentially never blocked during preparation.

The animation is still written to run on the render server — a single committed
`repeatForever` on the stage icon rather than a `TimelineView` or `Timer` — because that
costs nothing, is the natural way to write it, and survives a future stage that is less
well behaved ([ticket 32](32-llm-structure-pass.md) is about to add one). But it did not
rescue a stutter anyone observed, and the code comment says so.

### What the 43µs stage *did* break

Captions. A label naming a stage that lasts 43 microseconds does not read as information,
it reads as a glitch — and `cover` (151ms) is barely better, so the reader would get a
convulsion of three labels right before the book appears. The caption now holds each stage
**420ms minimum and then jumps to whatever is running now**, skipping micro-stages rather
than queueing them: the point is to name what the app is spending the reader's time on,
and a stage that took no time did not spend any. The bar is deliberately *not* delayed by
this, so the two never disagree by more than one label's worth of lag.

This was only findable by looking at real measurements. A bar built from the stage list
alone would have shipped the strobe.

### The decisions

1. **Where: on the shelf, in place — no takeover.** A takeover frames the moment more
   strongly but traps the reader in a modal for three to seven seconds and then owes them
   an escape hatch: a lot of ceremony for a wait they will spend looking at the card
   anyway. The bridge from ticket 24's cool shelf to the warm reading page is built out of
   **colour over time** instead. Both palettes are hue-seeded (shelf 218°, page 38°), so
   "the card warms as it progresses" is a literal hue interpolation rather than hand-picked
   in-between colours — it cannot drift out of agreement with either room if one is
   retuned. The book visibly *becomes* the thing about to be read, without a scene change.
2. **Copy: one honest present participle per stage**, naming the real work ("Reading the
   pages", "Finding the chapters", "Setting the type"). Nothing rotates on a timer — a verb
   that changes while the work does not is the same lie as a fake bar, just prettier.
   **No elapsed-time readout**: Claude Code earns its timer because its waits run to
   minutes; on a 4-second wait a ticking number invites the reader to watch the number
   instead of the work, and makes five seconds feel like thirty.
3. **Animated icon**: the current stage's SF Symbol breathes (opacity + 1.06 scale,
   `repeatForever`), swapping with `.symbolEffect(.replace)`. See above for why the
   starvation framing was wrong.
4. **Overrun behaviour** (the part decision 4 left open): within a stage the fill eases
   toward — but never reaches — the next real boundary, over a long `easeOut`. A stage that
   overruns its estimate **decelerates and parks just short** instead of freezing at a hard
   edge or marching past it. The bar can only ever be *behind* the truth, never ahead of
   it, which is the honest direction to be wrong in. Combined with the measured weights,
   nothing about the bar is invented — it is smoothing between real boundaries, which the
   constraint explicitly permits.
5. **The ready moment: yes, it gets a beat.** The card holds 1.1s on "Ready to read" fully
   warm before retiring, rather than vanishing the instant work finishes — the map already
   recorded that complaint for the wiki ring, and a progress indicator that disappears
   silently reads as something going wrong, not as something completing. It costs the
   reader nothing, because the book is already openable underneath.
6. **Failure degrades the card in place**, with a Dismiss, instead of throwing an alert
   over it. A bar that vanishes behind a dialog loses the thread of what was happening and
   makes the reader reconstruct which book failed. Failed cards do not auto-retire.
7. **The two lanes stay distinct.** Readiness is seconds and blocking-ish; the wiki is
   minutes and never blocks. The preparation card ends at "Ready to read" and says nothing
   about notes; the existing amber ring carries the wiki, in [ticket 31](31-wiki-incomplete-warning.md)'s
   vocabulary (chapters counted, never a percentage). Merging them would mean announcing a
   background process at the exact moment the reader should be starting to read, and would
   put the wiki caption in a *third* place — which ticket 31 deliberately confined to two.
8. **Reduce Motion**: no breathing, no creep, no warming spring — the bar jumps between
   real boundaries and the icon sits still.

### A bug fixed on the way

The card was driven by `importingName`, a filename set and cleared around the import call.
`importAndPrepare` returns at **persist** — before typesetting — so the old card vanished
partway through the wait it existed to explain, and the reader watched a blank shelf for
the last ~0.75s. It is now driven by `BookPreparer.active`, which lives until `.ready`.

### Coordination with ticket 32 (not yet landed)

The banner asked for room for a stage whose weight dwarfs the rest. Nothing needed doing:
`StageWeights` normalises measured shares and falls back to a nominal weight for any stage
never measured on this machine, so a new LLM stage slots in and takes its true share after
one import. The bar's creep is proportional to the *remaining* bar, so a stage that runs
for a minute decelerates across it rather than pinning. Worth re-reading these numbers
after 32 lands, since `reading` will stop being the dominant stage.

### Verification

- macOS build green; app launches and runs clean (no crash, no fatalError) against the
  real store, behind the `ClaudeBinaryPath` quota guard.
- The stage weights quoted above are read from this machine's real `StageWeights` history,
  not estimated.
- **Not verified visually, and this ticket is more visual than most** — an agent cannot
  screenshot this app. The warming hue ramp, the breathing icon, the creep, and the ready
  beat all need the human's eye. The acceptance test is unchanged: import a book and see
  whether the wait is reassuring rather than obstructive. **"Just make it faster and show
  nothing" remains a legitimate verdict** — and if it comes back, the honest follow-up is
  that 70% of the wait is PDF extraction, so that is the only thing worth optimising.
