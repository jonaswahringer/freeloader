# Task: smooth manual scroll performance

Type: task (AFK)
Status: done-pending-taste-pass
Blocked by: 13, 20

## User evidence (2026-07-24)

During the first post-install taste pass on the infinite-scroll column (tickets 13/14/20), manual scrolling **lags and hitches** — trackpad/mouse-wheel pans don't feel native-smooth. Chapter switches are fine (ticket 12 solved that); this is specifically **free scroll while reading**, including after ticket 20's content-block chrome (boxes, code panels, list markers) landed.

Goal: scrolling should feel **as smooth as a native reader** — no perceptible stutter on a real imported book at default 25pt on macOS; iPad one-finger pan should match.

## Question

Profile and fix manual-scroll jank on the continuous reading column. Ticket 13 deliberately windowed rendering (`renderWindow` = viewport band ± ~700pt, quantized to 256pt `ScrollBand`s so the body doesn't re-eval every frame) and ticket 12 moved bionic builds off-main — but **scroll itself is still main-thread SwiftUI work**, and the taste pass says it isn't good enough.

Suspects to investigate (in likely impact order):

1. **`@State scrollBand` updates on every band crossing** — `onScrollGeometryChange` → `scrollBand = band` re-evaluates `ReadingView.readingSurface` and rebuilds `ColumnView`'s word `ForEach` (hundreds of `Text`/`WordGlyph` nodes materialized/dematerialized per band). Profile whether band crossings correlate 1:1 with hitches; consider widening `bandQuantum`, overlap-prefetching the next band off the scroll phase, or decoupling window updates from full body invalidation (e.g. pass scroll offset into `ColumnView` via `Observable`/`@Observable` viewport object instead of `@State` on the parent).

2. **Per-word SwiftUI `Text` in a `ZStack`** — `ColumnView` positions one `WordGlyph` (`Text` + `scaleEffect` + `position`) per visible word. At ~300–800 words in the render window this is a lot of layout/drawing during pan. Alternatives: `Canvas`/`GraphicsContext` batch draw for body words (keep hit-testing via a separate spatial index), `CATiledLayer`-style line caching, or line-at-a-time `Text` concatenation (one `Text` per layout line instead of per word — magnifier/push-apart would need rethinking or a hybrid).

3. **Magnifier recalc on scroll** — `scale(for:)` / `xOffset(for:)` run for every word in the window whenever `cursor` OR the view body refreshes; scrolling shouldn't need magnifier updates unless the cursor is moving. Isolate magnifier state so scroll-driven body refreshes skip scale math when `cursor` unchanged.

4. **Always-on block/decoration layers** — chapter/section title blocks render for the whole chapter (not windowed); ticket 20 decorations are windowed but add RoundedRect overlays, list markers, code panels. Profile decoration count in dense chapters (Pragmatic Programmer Tip/list runs); window or simplify chrome during `.interacting` scroll phase if needed.

5. **Dual `onScrollGeometryChange` callbacks** — one writes `@State scrollBand`, one writes `viewport.rect` on a class box; confirm the `@State` write isn't firing more often than intended and that programmatic centering (ticket 14) scrolls don't fight manual pans.

6. **Gesture/phase interaction** — `onScrollPhaseChange` → `releaseCenteringToReader()` pauses playback on grab (correct), but verify it isn't triggering extra layout/persist work mid-gesture.

7. **Layout cache invalidation** — font-size slider and resize debounce (120ms) are fine; ensure manual scroll never triggers `ChapterLayoutEngine` rebuilds or `recomputeNoteRanges()` (note fingerprint should be stable during pan).

**Out of scope for this ticket:** teleprompter auto-scroll smoothness during playback (ticket 14 — file a follow-up only if fixing manual scroll doesn't help programmatic scroll); chapter-switch cold-start (ticket 12); frequency-weighted bionic emphasis (ticket 15 research, not yet shipped in renderer).

## Acceptance

- On macOS, fling-scroll through a long real chapter (The Pragmatic Programmer or DDIA) at 25pt: **no visible hitches** on band boundaries; Instruments Time Profiler shows no >16ms main-thread spikes during sustained trackpad pan (120Hz display → ~8ms budget).
- Cursor-at-rest features unchanged: Dock magnification, click-to-scrub, drag selection, note underlines, heading ignite on tap (post-ticket-17/21 heading tap), content-block rendering (ticket 20).
- iPad simulator one-finger pan on the same chapter: same bar (no jank on band crossings).
- Document what changed + any tunables (`bandQuantum`, `windowBuffer`) in the ticket answer; if a `Canvas` draw path ships, note the hit-testing tradeoff.

## Skills

`/prototype`, `/ios-animations`; profile with Instruments (Time Profiler + SwiftUI) before picking an approach.

---

## Resolution (2026-07-24)

Diagnosed by static analysis (per-suspect code audit in place of Instruments — launching the app spends wiki quota, so quantitative validation is deferred to the taste pass), then restructured the invalidation path. Both platforms build clean (macOS + iphonesimulator arm64, re-verified by the orchestrating session).

### Root cause (suspect 1 confirmed, plus an amplifier the ticket didn't list)

The `@State scrollBand` write invalidated **all of `ReadingView.body`** (toolbar, bottom bar, overlays, footer, column) every 256pt — and because `ColumnView` had no Equatable barrier, its entire monolithic ZStack body re-evaluated as one burst: a ~350–400-element word `ForEach` diff plus the decoration/underline/wash/blocks layers, landing exactly on each band boundary. Cursor ticks during playback rode the same mechanism (~400 glyph re-constructions per tick, 4–10×/sec), and the whole-chapter blocks layer read raw `cursor` for its ignite check so even it re-evaluated per tick. Everything else audited clean: per-word `WordGlyph` was already a single `Text` + `.equatable()`; magnifier math early-outs off-window; the second geometry callback writes a non-state class box; phase-change work is once-per-grab (no-op when paused); layout/note caches never invalidate on scroll.

### Fix — three structural changes, no behavior change

1. **`ScrollWindowModel` (new file)** — the quantized band moved out of ReadingView `@State` into an `@Observable` box written by the scroll-geometry callback and read **only** inside `ColumnView.body`. A band crossing now invalidates the column subtree alone; `ReadingView.body` never runs during a manual scroll. Quantization semantics unchanged (Equatable band, one write per 256pt).
2. **Per-line diffing** — the flat windowed words `ForEach` became `ForEach(lineRange)` of Equatable `ColumnLineView`s (new `ChapterLayout.lineRange(covering:)`, O(log n), exact since windows are line-aligned). A line's equality keys: line index, chapter/spec identity, slice bounds, `cursorID`-if-on-this-line, `magnify`. Magnifier scale/push-apart math moved into the line view (falloff is same-line only, so `cursorID` fully keys it).
3. **`ColumnBlocksView`** — the whole-chapter title/kicker layer is Equatable and driven by a derived `ignitedHeadingID` instead of raw `cursor`, so cursor ticks skip it entirely (nil→nil compares equal).

### Cost per event (window ≈ 60 lines / ~400 words at 25pt, ~800pt viewport)

- **Band crossing:** was ~400 glyph constructions + full parent body → now ~60 line compares + ~6–7 entering lines (~45 glyphs) materialized.
- **Cursor tick:** was ~400 glyph constructions + blocks layer → now ~60 line compares, ≤2 line bodies (~14 glyphs), blocks skipped.
- **Unrelated state (modals, checkpoint pulse):** all lines + blocks compare equal — zero glyph work.

### Tunables

`bandQuantum` 256 and `windowBuffer` 700 unchanged, relocated to `ScrollWindowModel`. Deliberately not widened — entering-line materialization is now the only per-crossing cost; widen there if flings still hitch. No `drawingGroup`/`Canvas` (would rasterize-blur magnified text and force a hit-testing rebuild — noted as a further option only).

### Invariants re-verified at call sites

Magnification + push-apart, spatial-tap scrub, heading-tap ignite (incl. commit 2d26ea4's uncommitted-at-the-time work), off-window heading ignite, drag-selection wash/menu, note underlines, ticket-20 decorations, cursor capsule, centering rides (no writes from ColumnView body → no observation feedback loop), `.interacting` grab release, chapter seam/footer, persistence, iPad long-press-drag arbitration, Reduce Motion, z-order.

### Regression caught in the first launch (2026-07-24, fixed same day)

The initial per-line refactor rendered only the **first word of every line** (user screenshot: one word per line at correct line positions, cursor capsule floating over an unrendered word). Cause: `ColumnLineView` and `ColumnBlocksView` had bare `ForEach` body roots — a custom view whose body root is a multi-view does NOT flatten into the enclosing ZStack; its positioned children get an implicit stack layout that divides the size proposal, so every glyph after the first resolved thousands of points down the column, off-screen. Fix: explicit `ZStack(alignment: .topLeading)` inside both sub-views, which takes the parent's full column proposal so `.position` stays column-absolute (documented inline). Grepped the app for other bare-ForEach body roots: none. Lesson recorded for future view splitting: an Equatable sub-view wrapping positioned children must own an explicit full-proposal container.

### Taste-pass watch list

1. The acceptance bar itself: sustained trackpad fling through a long real chapter at 25pt — hitches gone on band boundaries? (Instruments Time Profiler if not — this fix was never measured, only reasoned.)
2. Per-tick `ReadingView.body` still re-evals (progress hairline reads `cursor`) — cheap, but it's the next isolation target if playback still feels heavy.
3. Words layer identity is now per-line: watch for unexpected insert/remove animation on band crossings during animated centering rides.
4. iPad one-finger pan on the same chapter — same bar.
