# Task: smooth manual scroll performance

Type: task (AFK)
Status: open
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
