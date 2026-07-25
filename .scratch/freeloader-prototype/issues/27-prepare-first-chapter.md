# Task: prepare chapter 1 (and warm chapter 2) before the reading view opens

Type: **task** (AFK)
Status: open, claimed (agent session 2026-07-25 23:30)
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
