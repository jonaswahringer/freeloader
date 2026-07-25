# Task: prepare chapter 1 (and warm chapter 2) before the reading view opens

Type: **task** (AFK)
Status: done pending taste pass (2026-07-26, commit 110d1a8)
Blocked by: (none)

## Question

Today a fresh import drops the reader into a half-built reading view. Import returns as
soon as the book is persisted (`Freeloader/Import/PDFImporter.swift:12-41`), and
*everything* the reading surface needs is deferred to the moment the view appears:

- `runPipeline()` (`Freeloader/Reading/ReadingView.swift:431-455`) fires from
  `.task(id: pipelineRequest)` (`:424`) — which stays `nil` until `pageArea` arrives from
  `.onGeometryChange` (`:373-377`), i.e. **no work can start until the view is on screen**.
- Then, cold: `ChapterSource` snapshot on the main thread (`:299-312`) — which calls
  `BookSection.text`, a full `ContentBlock.flatten` of the chapter (`Models/Models.swift:93`)
  — then the bionic `AttributedString` build (`ChapterBuilder`, its own header calls it
  "the expensive part of the reading view", `ChapterBuilder.swift:5-7`), then the CoreText
  column layout + word features + pacing pass (`ChapterLayoutEngine.build`,
  `ColumnLayout.swift:506-881`).
- While all that runs the reader sees `interimHeader` (`ReadingView.swift:890-895, 936-947`):
  a chapter title on blank paper, no spinner, text fading in when it lands.

**Readiness bar (decided at charting): chapter 1 fully laid out, plus chapter 2's bionic
build warm**, so the first seam crossing is seamless too. Make that true, and emit a real
staged progress signal while it happens — [ticket 28](28-preparation-experience.md) renders it.

### The structural blocker to solve first

`ColumnLayoutSpec` needs the viewport (`ReadingView.swift:339-346`) and the font size, and
**neither is knowable at import time**:

- Column width comes only from `.onGeometryChange` once the view is measured.
- `fontSize` is `@State ... = 25` (`ReadingView.swift:177`) and is **never persisted** — it
  resets to 25 on every open. (The WPM slider persists via `ReadingPosition.wordsPerMinute`,
  `Models/Models.swift:103-118`; font size was simply missed.)

So decide: persist the last column width and font size (the honest fix, and it also repairs
the font-size reset bug), derive a canonical spec from them, and treat a mismatch on open as
an ordinary cache miss falling back to today's fade-in. Alternatively, measure before
navigating. Pick one — but a pre-warm keyed on a guessed size that misses the cache is worse
than no pre-warm, because the reader waited for nothing.

### Scope

1. **Restructure the import into named, progress-reporting stages.** Today
   `PDFImporter.importPDF` is one opaque `Task.detached` (`:12-20`) wrapping every sync
   phase of `PDFExtraction` (extract → scanned gate → body-size mode → furniture strip →
   heading heuristics → blockify/reflow), then cover capture
   (`Import/CoverExtraction.swift:61-107`), then a main-actor persist (`:23-41`). The
   progress signal wants stage identity and a fraction; the existing `WikiProgress` /
   `wikiIndicator` pair (`Claude/WikiGenerator.swift:20-32`,
   `Library/LibraryView.swift:381-409`) is the precedent to copy for shape.
2. **Add the new warm stages** after persist: `WordFeatureStore` warm for chapter 1,
   `ChapterBuilder.built` for chapters 1 and 2, `ChapterLayoutEngine.layout` for chapter 1.
   Note the existing prefetch only warms the *build*, never the layout
   (`ReadingView.swift:518-526`) — so a chapter switch still pays a full layout pass. Decide
   whether chapter 2's layout is worth warming too, or whether that's over-eager.
3. **Kill the redundant whole-book flattens while you're in here.** The book is currently
   flattened on the main thread at least twice right after import: `ChapterWorkSet.init`
   joins every section of every chapter (`WikiGenerator.swift:151-164`, `@MainActor`), and
   `ChapterSource` flattens again per chapter at read time (`ReadingView.swift:310`). Fold
   them into the one up-front pass rather than adding a third.
4. **Cache lifetime.** `ChapterBuilder` (LRU 24, `ChapterBuilder.swift:233`) and
   `ChapterLayoutEngine` (LRU 6, `ColumnLayout.swift:442`) are in-memory singletons — warmth
   survives to the reading view within a launch but **not across relaunch**. Decide: accept
   it (import→read is one session in practice) or persist something. And decide whether
   opening an *already-imported* book gets the same treatment — the obvious cheap version is
   warming the continue-reading hero book when the shelf appears (`LibraryView`), which
   covers the relaunch case without persisting anything.
5. **Cancellation and failure.** The scanned/locked gate throws mid-pipeline
   (`PDFExtraction.swift:137-151`); a second import can start; the book can be deleted
   mid-prepare. Every stage needs to be cancellable and the progress signal needs a failure
   state (ticket 28 renders it).
6. **Wiki generation stays a separate, non-blocking lane.** `ensureWiki`
   (`LibraryView.swift:559`) takes minutes and nothing awaits it; do not fold it into the
   readiness bar. Ticket 28 decides how the two progress signals read side by side.

### Acceptance

Import a real book (99K–227K words; the whole current pipeline runs in 3–7s per `WIP.md`),
and when the reading view opens, chapter 1 paints **fully, immediately, with no fade-in** —
and crossing into chapter 2 does the same. Report the added time honestly: this ticket
moves a wait, it doesn't remove one, and ticket 28 is what makes the wait feel like
something.

---

## Resolution (2026-07-26, commit 110d1a8)

### The structural blocker, decided

Both spec inputs are now knowable before the view exists, by different means —
because they are different *kinds* of thing:

- **Font size → per book, on `ReadingPosition.fontSize`** (optional, migrates),
  next to `wordsPerMinute` which set the precedent. This also fixes the reset
  bug the ticket found.
- **Viewport width → `ReadingViewportMemory`, a UserDefaults cache hint.** It
  describes the *window*, which the reader may resize between any two sessions,
  so it is neither per-book nor a preference. Nothing shows it and being wrong
  costs exactly one cache miss. It deliberately does not touch ticket 29's
  settings question.

`ColumnLayoutSpec(fontSize:pageWidth:dark:)` is now the ONE derivation, shared
by `ReadingView.layoutSpec` and `BookPreparer`, and `ChapterSource.snapshot` is
the one snapshotter — so a warm and the read that follows cannot key differently
by construction, rather than by two call sites agreeing to.

**With no remembered width we decline to guess** and warm only the build. The
ticket's own warning is the reason: a pre-warm keyed on a guessed size is worse
than none, because the reader waits and misses the cache anyway.

**Seeded in `ReadingView.init`, not `.onAppear`.** Correcting the size in
`restore()` would fire the first layout request at 25, build and lay out the
chapter, throw it away, and miss the chapter that was warmed. The seed has to
precede the first `pipelineRequest`, so it lives in the initializer.

### Which chapter actually paints first (the trap)

`ReadingView.chapterIndex` starts at **0** and only moves before the first
layout request when `restore()` calls `landResume` — the shelf's Continue
(`resumeAnswered`) or a finished book. Otherwise the view paints chapter 0 while
the resume prompt is up, *even for a book whose saved position is chapter 7*.
Warming only the saved chapter would therefore have missed the very paint this
ticket exists for, on the most common route.

Resolved by warming both ends instead of predicting the route: the saved chapter
gets build + layout (expensive, and where Continue lands), chapter 0 gets a build
when it differs. Chapter 0 is "Front Matter" in every real book the pipeline has
seen, so covering the other route is nearly free.

### Stages

`PDFImporter.importPDF` takes a `report` hook and runs as named stages —
`reading`, `structuring`, `cover`, `saving` — then `BookPreparer` adds
`typesetting`. Progress is weighted by **measured** stage durations (rolling
average, smoothing 0.35, in UserDefaults), not stage count: a six-way equal bar
would lie, since extracting a 227K-word book dwarfs the cover gate. Ticket 28
inherits both the signal and the measurements.

**The charted `WordFeatureStore` warm stage is deliberately absent.** Ticket 25
landed while this was being built, so `Bionic.emphasis` now pulls per-word
features during the bionic build itself; a preceding warm pass would walk every
token to fill a cache the next stage fills anyway — a stage that exists only to
pad the bar.

Chapter 1's layout, chapter 2's build and front matter run **concurrently**
(they share no inputs), so honouring the readiness bar costs the slowest, not
the sum.

### Redundant flattens, killed

- `ChapterSource` no longer materializes every section's text on every chapter
  open. `.text` fed exactly one live reader — `ChapterBuilder`'s legacy fallback
  for pre-blocks imports — while the resume modal and retention gate only ever
  wanted a *count*. Now `legacyText` is populated only when `blocks` is empty and
  `ContentBlock.approxWordCount` counts in place. (The doc comment claiming
  `ContextAssembler` needed it was stale; it reads SwiftData directly.)
- `ChapterWorkSet.init` no longer joins every chapter of the book on the main
  actor just to word-count it for the eligibility gate — including, on the
  common relaunch scan, chapters whose wiki was already complete. Only a chapter
  that needs generating pays for the string its prompt will use.

Both counts are marginally *more* accurate than before (the old ones counted
"\n\n" separators as words), which only sharpens the resume percentage.

### Cache lifetime, decided

Accepted as in-memory: import→read is one session in practice. The relaunch case
is covered instead by `warmHero`, which warms the continue-reading book while
the reader looks at the shelf — no persistence needed, only the head start.
Silent by design; a bar for work nobody asked for is noise.

### Cancellation

Every stage is `Task.checkCancellation`-guarded, deletion cancels via
`BookPreparer.cancel(bookID:)` before the models go away, and the progress signal
carries a `.failed(String)` phase for ticket 28 to render. Warm work is pure
cache filling, so abandoning it is always safe.

### Verified

- Both platforms build (macOS; iPad via the recorded `-sdk iphonesimulator`
  workaround).
- **The app launches against the real store and the migration lands**:
  `ZREADINGPOSITION.ZFONTSIZE` added, 1 book / 237 sections intact. The store
  was backed up first.
- A long detour is worth recording: mid-session the app appeared to die at
  launch with `entity=BookSection, attribute=text — missing attribute values on
  mandatory destination attribute`, which looked exactly like the new attribute
  breaking migration. It was **not**: `ls -dt` over `DerivedData/Freeloader-*`
  was selecting the *other concurrent session's* build directory, not the one
  `xcodebuild` writes to for this tree. Every "failure" was a stale foreign
  binary. Lesson recorded in memory — resolve `BUILT_PRODUCTS_DIR` from
  `-showBuildSettings`, never guess by mtime, especially with two sessions live.

**Not verified — the human's acceptance test:** that chapter 1 paints fully and
immediately with no fade-in after a real import, and that crossing into chapter 2
does the same. Also unmeasured: how much wall-clock the warm stages *add* to
import. The ticket asks for that honestly and it needs a real import to answer;
`StageWeights` now records exactly those durations, so the first import measures
itself.
