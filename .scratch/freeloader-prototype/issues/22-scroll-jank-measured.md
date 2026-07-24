# Task: measure and fix the remaining scroll jank

Type: task (AFK, with one HITL measurement window)
Status: done — measured before and after (2026-07-25)
Blocked by: 21

## User evidence (2026-07-25 taste pass, post-ticket-21 build)

Ticket 21 confined scroll invalidation (band crossing → ColumnView only, per-line
Equatable diffing) but was **never measured** — the fix was reasoned from a static
audit, and its own watch list flagged that. The taste pass on the reinstalled build
(`/Applications/Freeloader.app`, built 2026-07-24 23:57, i.e. post-30e6fe0) says the
column still isn't native-smooth:

- **Periodic hitches** — regular pauses at roughly even intervals. Consistent with
  band crossings still costing more than a frame (entering-line materialization,
  `ScrollWindowModel.bandQuantum` = 256pt).
- **Slow drag also fails to track** — a slow, deliberate two-finger drag doesn't
  follow the fingers. This is the important new signal: between band crossings
  ticket 21's architecture says *zero* SwiftUI invalidation happens, so a
  slow-drag stutter cannot be an invalidation problem. Something costs on
  **every frame** or the rendering itself is too heavy.
- **Worse in dense chapters** — chapters carrying ticket-20 chrome (boxes, code
  panels, list-marker runs) are noticeably rougher than plain prose.

Unchanged from 21: chapter switches are fine (ticket 12), this is free scroll.

## Question

Find the *measured* cause of the remaining jank and fix it.

**Measurement is the ticket's first deliverable, not an optional step** — ticket 21's
static-analysis-only approach shipped a real regression and an unverified fix.
`xcrun xctrace record --attach <pid>` is confirmed working against the running app
on this Mac (Time Profiler + Animation Hitches templates), so the acceptance data
ticket 21 asked for is obtainable: attach, have the user fling a dense chapter,
export, read the main-thread samples.

Hypotheses to discriminate with the trace, in likely-impact order:

1. **Per-frame cost that isn't invalidation** (explains slow-drag). Candidates: the
   two `onScrollGeometryChange` transforms running per frame; AppKit responsive-
   scrolling disabled by the enormous single content layer (`ChapterLayout.totalHeight`
   can be tens of thousands of points); hit-testing the full-column
   `contentShape(Rectangle())` under two attached gestures.
2. **Rasterization volume** (explains slow-drag *and* dense chapters). The window is
   ~2450pt ≈ 60 lines ≈ 400–500 `Text` nodes, each with its own `.scaleEffect` +
   `.position`, plus ticket-20 decoration layers. Newly exposed content must be
   drawn as it scrolls in, and Text sizing/drawing is CoreText work.
   Candidate fix — **hybrid Canvas**: draw non-cursor lines through a per-line
   `Canvas`/`GraphicsContext` at the frames `ChapterLayout` already computes (so
   geometry is bit-identical), and keep the *cursor's own line* as real positioned
   `Text`s so Dock magnification and push-apart stay crisp and unrasterized. This
   answers ticket 21's stated reason for rejecting Canvas ("would rasterize-blur
   magnified text and force a hit-testing rebuild"): magnification only ever
   happens on one line, and hit-testing already runs off the spatial index in
   `nearestWord`/`selectionHit`, not the view tree.
3. **Band-crossing burst** (explains the periodic hitches specifically). If entering-
   line materialization is the spike, `bandQuantum` / `windowBuffer` tuning or
   off-phase prefetch applies — but only after 1 and 2 are ruled in or out.
4. **Decoration layer cost** (explains dense chapters). `visibleDecorations` filters
   *all* chapter decorations per body eval, and box cards carry a `fill` +
   `strokeBorder` overlay each.

## Acceptance

- A trace is recorded, exported, and the hitch cause named **from the samples**, not
  from reading the code. Attach what the trace showed to the answer.
- Sustained trackpad fling through a dense real chapter (The Pragmatic Programmer)
  at 25pt: no visible hitches; no >16ms main-thread spikes in the trace.
- Slow drag tracks the fingers.
- A re-measurement after the fix, same method — the before/after numbers go in the
  answer.
- Cursor-at-rest features unchanged: Dock magnification + push-apart, click-to-scrub,
  drag selection, note underlines, heading ignite, ticket-20 block chrome.
- iPad simulator one-finger pan: same bar.
- If a Canvas path ships, document the hit-testing and magnification tradeoffs.

## Skills

`/prototype`, `/ios-animations`. Instruments first this time.

---

## Resolution (2026-07-25)

**Every hypothesis in this ticket was wrong, and so was ticket 21's model of the
problem.** The cause was found in the first trace, in framework code neither ticket
had considered: SwiftUI's accessibility machinery.

### Method

`xcrun xctrace record --template 'Time Profiler' --attach <pid>` against the running
installed app (confirmed working on this Mac — it needs no extra permission, unlike
`screencapture`), 20-second window, user driving a real dense chapter of The
Pragmatic Programmer at 25pt: ~10s of hard trackpad flings, then slow drags.
Exported with `xctrace export --xpath '…table[@schema="time-profile"]'` and
aggregated by stack (script pattern kept in the answer below — the export nests
frames under `tagged-backtrace`, and `ref=` attributes must be resolved against
earlier `id=` definitions or 60% of samples come back empty).

### Measured cause

| | before | after |
|---|---|---|
| main-thread CPU in a 20s scroll | **11,337 ms (57% duty cycle)** | **3,238 ms (16%)** |
| peak 2s bucket | **99.5% saturated** | 37.3% |
| samples whose stack contains `Accessibility` | **9,175 (80.9%)** | 159 (4.9%) |
| samples in our own view code (`ColumnView`/`ColumnLineView`/`WordGlyph`) | 15 (0.1%) | 16 (0.5%) |

The dominant stack, 464 samples deep on one signature and ~81% of all main-thread
CPU by prefix:

```
NSHostingView.layout()
  ViewGraphRootValueUpdater.render(interval:updateDisplayList:targetTimestamp:)
    ViewGraph.updateOutputs(at:)
      AccessibilityViewGraph.needsUpdate(graph:)
        AG::Graph::UpdateStack::update()
          PropertiesTransform.updateValue()
            AccessibilityViewModifierAccessor.updatedAttachment(modifier:for:nodes:atIndex:)
              AccessibilityGestureModifier.initialAttachment(for:)
                AccessibilityNode.visibility.getter  → AccessibilityAttachment copies
```

A `.gesture(…)` modifier makes SwiftUI attach accessibility activation info to every
node *beneath* it, and re-derive those attachments on each view-graph output update.
ColumnView's two gestures were attached to the content ZStack, so every update
walked and copy-merged attachments across the ~400 windowed `Text` glyphs plus the
decoration layers — leaf time was almost entirely `initializeWithCopy for
AccessibilityAttachment`, `type metadata accessor for AccessibilityAttachmentToken`,
`AccessibilityNullableOptionSet.merge(with:)` and the retain/release traffic around
them. **The main thread was pegged at 82–99% in every scrolling bucket**, which is
the hitch: nothing to do with band crossings, entering-line materialization, Text
rasterization, or ticket-20 chrome. Dense chapters felt worse simply because they
carry more nodes for the walk.

Ticket 21's invalidation work was not wasted — it is why our own view bodies are
0.1% of the profile — but it was never the bottleneck.

### Fix (`ColumnView.swift`)

Two structural changes, no behavior change:

1. **The gestures moved onto an empty input plane.** The drag/tap gestures now
   attach to a childless `Color.clear.contentShape(Rectangle())` filling the column,
   layered above the content and below the selection menu (so menu buttons still
   take their own taps). Same hit area, same column coordinate space, so
   `nearestWord`/`nearestHeading`/`selectionHit` are untouched — but the gesture
   modifier's attachment work is now O(1) instead of O(nodes).
2. **The content collapsed to one accessibility element** —
   `.accessibilityElement(children: .ignore)` + a chapter-title label on the content
   ZStack (explicit ZStack, not a Group, which would apply the modifiers per layer).

Both parts matter: the a11y share fell 81% → 4.9%, and what remains is ordinary
AttributeGraph/Core Animation commit work (`CA::` in 77% of the remaining samples,
peak bucket 37%) with no saturation. User verdict on the rebuilt app: "It works well
now." Both platforms build clean (macOS; iphonesimulator arm64 with the usual
`EXCLUDED_SOURCE_FILE_NAMES='*.xcassets'` icon workaround).

### Tradeoff accepted

VoiceOver now sees the reading column as a single labelled element instead of a few
hundred word fragments. The per-word tree was never usable for reading anyway, but
this does mean the column has **no real spoken-reading support** — recorded as fog on
the map, not silently dropped.

### Incidental finding (not fixed)

38% of the *before* samples sat under `-[NSScroller mouseDown:]` → `trackKnob:`,
i.e. the "slow drag" was dragging a scrollbar knob — even though the reading
ScrollView sets `.scrollIndicators(.hidden)`. The scroller is invisible but still
grabbable near the right edge, and it is still present in the after trace (9.6%).
Worth a decision during the walkthrough: hidden-but-draggable is a strange affordance
for a reading surface.

### Watch list for the taste pass

1. Selection drag, click-to-scrub, double-click-to-Define, and heading-tap ignite all
   run through the new input plane — verified by the user's own pass on the rebuilt
   app, but worth re-checking on iPad, where selection is the long-press-then-drag
   arbitration and the plane now sits above the content.
2. iPad one-finger pan on a dense chapter (the fix is platform-neutral, but the
   measurement was macOS only).
3. If jank ever returns, the method is cheap now: attach xctrace, 20s, aggregate by
   stack. Reasoning about SwiftUI performance without a trace has now failed once and
   succeeded zero times on this map.
