# Prototype: infinite scroll instead of page turns

Type: prototype (HITL)
Status: done-pending-taste-pass
Blocked by: 05

## Question

Replace the paginated reading model (Paginator + auto page-turns from ticket 05) with a continuous "infinite scroll" column: the chapter (or book) flows as one scrollable text surface, and the pacing cursor advances through it without discrete page boundaries.

Decisions to resolve in the prototype:

- What is the scroll unit — chapter-as-one-column, or the whole book stitched with chapter headers inline?
- What happens to the CoreText-measured word frames the cursor/magnifier/selection all rely on — can the existing per-page frame model become a per-viewport or per-paragraph frame model without regressing Dock magnification, click-to-scrub, drag selection, and note underlines?
- Performance: chapters run to hundreds of thousands of words (ticket 12 fixed chapter-switch lag via off-main builds) — lazy layout/windowing is likely mandatory; keep the ChapterBuilder cache strategy compatible.
- Page-turn animation and page-position persistence go away — what replaces "position" (scroll offset? word index?) in SwiftData persistence?

Auto-scroll behavior (keeping the cursor centered) is ticket 14, blocked on this one — here, get the scrolling surface itself right and user-approved.

## Decisions (resolved 2026-07-23)

**Scroll unit: chapter-as-one-column, chapters stitched by an inline seam.**
Each chapter is one continuous scrollable column; at the bottom of the column an inline "Next Chapter" affordance (and a quiet "The End" on the last one) carries the reader across the seam. Why not whole-book stitching: (a) every downstream anchor — ReadingPosition, note anchors, thread anchors, ContextAssembler, the wiki — is chapter-scoped, so chapter must remain the coordinate space anyway; (b) ChapterBuilder's LRU + adjacent-chapter prefetch (ticket 12) stays intact verbatim, and a chapter switch is still a cache hit; (c) a whole-book column of a 227K-word book would force cross-chapter layout invalidation on every font change. The seam costs one click; ticket 14's auto-scroll can later auto-advance across it if the taste pass wants that.

**Frame model: whole-chapter layout, windowed rendering.**
The CoreText measurement pass survives unchanged (same fonts, same width memoization, same bold-prefix measuring via `Bionic.boldPrefixEnd`), but it now lays the chapter out ONCE as a single tall column — every word gets an absolute frame in chapter-column coordinates plus a global line index (`ChapterLayout` in `Freeloader/Reading/ColumnLayout.swift`, built off-main by the `ChapterLayoutEngine` actor, LRU-cached like the old Paginator). Rendering is windowed: `ColumnView` owns the full-height coordinate space but materializes only the words in the viewport band ± ~700pt (`lines` is a binary-searchable index from y-band → word range). So the frame model is per-chapter for geometry, per-viewport for cost. Nothing that consumed frames changed its logic: magnifier falloff/push-apart now keys on the global line index instead of same-page y, selection/note underline line-rects and click-to-scrub hit-testing scan the render window instead of a page. Layout no longer depends on viewport height at all — window height resizes don't re-layout (an improvement over pagination).

**Performance: layout O(words) off-main, render O(visible words).**
A 200K-word chapter is one ~1Mpt-tall column; SwiftUI scrolls it natively because only a few hundred `Text`s exist at a time. The scroll → render-window state is quantized to 256pt bands so scrolling re-evaluates the view body every band, not every frame; the precise viewport rect is tracked in a non-state class box read by the playback loop. ChapterBuilder (bionic strings) is untouched; `ChapterLayoutEngine` replaces `Paginator` with the same actor/LRU/detached-build shape. Same-chapter re-layouts (font slider, live width resize) get a 120ms debounce so detached layout passes don't pile up.

**Position model: word index within chapter — the SwiftData schema needed no change.**
`ReadingPosition.chapterIndex + wordIndex` (with `sectionIndex` kept denormalized for ContextAssembler) was already the persisted unit under pagination, and it is exactly the layout-independent unit infinite scroll needs — it survives any window size or font size. Page derivation simply disappeared; scroll offset is view state and is never persisted. The scroll side is derived geometry, exposed as a clean API for tickets 14/16/19:

- `ChapterLayout.frame(ofWord:) -> CGRect?` — word → column rect
- `ChapterLayout.wordIndex(nearestToY:) -> Int` — scroll offset → word (resume/checkpoint mapping)
- `ChapterLayout.wordRange(intersecting:) -> Range<Int>` — y-band → words (windowing, "what's on screen")
- `ChapterLayout.lines / totalHeight` — line-level structure
- `ReadingView.scrollToCursor(_:animated:)` — ride the viewport to the cursor (lands it ~30% from the top)

**Playback without page turns: a keep-in-view nudge (bridge to ticket 14).**
Play/pause and the weighted-WPM cursor work as before; when the advancing cursor crosses ~82% of the viewport height (or leaves it), the view glides the scroll so the cursor's line returns to the upper third. This is deliberately a nudge, not the continuous centering of ticket 14 — but it keeps paced reading usable today. `ReadingMotion.pageTurn` is gone; `ReadingMotion.autoScroll` (0.5s smooth) is the scroll-ride token.

**Design language preserved:** dark warm-paper page, serif bionic rendering (bold prefix, 62% tail ink), wide word gaps (kern 0.28×size), amber cursor + Dock magnification (MagnifierTunables untouched), 25pt default. Bottom bar trades page chevrons/count for scroll-back/scroll-ahead chevrons (up/down arrow keys, ~85% viewport steps) and a percent-through-chapter readout; the progress hairline stays.

## Interaction changes worth knowing

- Keyboard: Space = play/pause (unchanged); up/down arrows = scroll back/ahead. Left/right arrows are retired with the page metaphor (ticket 19 will claim left for checkpoint back-nav).
- Selection: on macOS a plain mouse drag starting on a word selects, as before (mouse drags never pan a macOS ScrollView). On iPad, a bare drag now scrolls; selection is a short press (0.25s) then drag — the page-turn swipe it used to collide with no longer exists.
- Double-click a word → one-word selection with the Define/Explain/Note menu (unchanged).
- Note jump-back / thread reopen / chapter restore all land the cursor by word index and ride the viewport to it.

## Deferred / at risk

- **Continuous centered auto-scroll** — ticket 14 (the keep-in-view nudge here is the placeholder).
- **Auto-advance across the chapter seam** during playback — the cursor rests on the chapter's last word and pacing stops, as before; the reader clicks Next Chapter. Ticket 14/17 territory if wanted.
- **Programmatic scroll restore on a brand-new ScrollView** (chapter switch → land on persisted word) issues `scrollTo` twice (immediately + next runloop) to cover ScrollView identity swaps. Build-verified only — if the taste pass sees a chapter open at the top instead of the saved spot, this is the first place to look.
- **iPad long-press-to-select inside the ScrollView** compiles and follows the standard gesture-sequencing pattern, but gesture arbitration against the scroll pan is untested on a device.
- Unrelated toolchain note: iphonesimulator verify builds currently need `EXCLUDED_SOURCE_FILE_NAMES='*.xcassets'` (actool vs. SDK 26.5 / installed 26.3 runtime mismatch since the icon landed — pre-existing, not from this ticket).

## What to taste-test

1. Open a real book mid-chapter: does it land on your saved word (not the chapter top)? Resize the window and drag the font slider — the view should keep your place without animation.
2. Press play and just watch for a while: the cursor sweeps, and each time it nears the bottom of the view the page should glide up in one calm motion (no per-word creep — that's ticket 14's job to improve).
3. Scroll far away from the cursor with the trackpad mid-playback, then leave it — the next nudge should bring you back to the cursor. Also scrub: click any word, double-click for Define/Explain.
4. Throw the longest book at it (Pragmatic Programmer / 227K words): flick-scroll hard through a chapter — it should stay smooth with no blank flashes of unrendered text (a brief flash at extreme fling speed is the windowing buffer being outrun; report it).
5. Select a passage (drag on macOS), note it, scroll away, use the notes list to jump back — underline + cursor should land correctly. Check the chapter seam: scroll to the bottom, "Next Chapter" button, and "The End" on the final chapter.
6. Feel check on the bottom bar: up/down chevrons + percent readout replacing "page N of M" — quiet enough?
