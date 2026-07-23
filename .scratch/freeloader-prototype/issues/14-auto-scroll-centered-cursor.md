# Prototype: auto-scroll keeping the cursor centered

Type: prototype (HITL)
Status: done-pending-taste-pass
Blocked by: 13

## Question

With infinite scroll in place (ticket 13), make the view auto-scroll while pacing plays so the amber cursor stays vertically centered in the viewport — the text moves past a fixed reading focus, teleprompter-style — except:

- **Initial start:** at the top of a chapter, the text starts at its natural top position; the cursor walks down until it reaches center, and only then does centering lock in.
- **Definitive end (chapter):** near the chapter's end, the view stops scrolling at the natural bottom; the cursor walks down the remaining lines to the last word.

Decisions to resolve in the prototype:

- Scroll motion feel: continuous glide per word vs. per-line steps — which reads better at typical WPM without inducing motion sickness? (Consult /ios-animations; respect Reduce Motion.)
- Interaction handoff: what happens when the user manually scrolls during playback — pause pacing, or let the cursor keep going and re-capture the scroll on resume?
- Does centering interact with the Dock magnification and click-to-scrub from ticket 05?

## Decisions (resolved 2026-07-24)

**Centering is one clamped target, not a state machine.** The scroll offset that
puts the cursor's line at the reading focus is `cursor.midY − viewportHeight ×
focus`, **clamped to `0 … (totalHeight − viewportHeight)`**. The clamp *is* both
ticket exceptions, for free: near the chapter top the raw target is negative and
pins to 0 — the text sits at its natural top and the cursor walks down until it
reaches the focus, only then does the column start moving; near the end the raw
target exceeds the last scrollable offset and pins there — the view rests at its
natural bottom and the cursor walks down the remaining lines to the last word.
No separate "lock-in" flag was needed. `focus` defaults to 0.5 (true center,
teleprompter); it's a tunable so the taste pass can bias it upward to keep more
unread text below the focus. Implemented as `centeredTargetY(_:)` /
`centerOnCursor(_:force:animated:)` in `ReadingView.swift`; the old ticket-13
`nudgeCursorIntoView` (cursor drifts to 82% then snaps back) is deleted.

**Motion model: continuous per-LINE glide with a velocity-preserving spring —
NOT per-word.** Every word on a line shares a midY, so the centering target only
changes when the cursor crosses to a new line (~every 40pt). A per-word tick
whose target hasn't moved past `minStep` (1pt) is skipped, collapsing ~10
word-ticks/sec into one scroll per line. Each line step animates with a
`.smooth` spring (`AutoScrollTunables.glide`, 0.5s). The key craft point
(ios-animations `spring-velocity-preservation`): a spring retargeted *before it
settles* carries its velocity forward, so at 600 WPM — where lines turn over
roughly once a second and the glides overlap — the steps blend into one
continuous teleprompter drift instead of a stop-start pulse. At low WPM the
steps are spaced out and read as calm discrete settles. This is why per-line +
spring was chosen over both per-word glides (no cheaper — target is identical
within a line) and instant per-line jumps (jarring at speed). Crucially the
reader's eye tracks the amber cursor, which now never leaves the focus (±½ line),
so even the residual step motion is peripheral and low-nausea — the ticket-13
nudge felt sick precisely because the *cursor itself* travelled half a screen
before the snap; centering removes that entirely.

**Manual-scroll handoff: grabbing the scroll during playback releases centering
AND pauses; play/Space re-captures.** Detected with `.onScrollPhaseChange` —
`.interacting` is the reader actively dragging, while our own programmatic rides
report `.animating`, so centering never trips on its own scroll (no source-of-
truth flag juggling). Rationale: this app's ethos is "pacing guides, never
forces / calm-focused." Touching the scroll is an unambiguous "I'm taking over"
— pausing hands full control back with zero fight, and it's trivially learnable
(touch → stops; Space → resumes at the cursor). Letting the cursor keep pacing
off-screen while the reader looks elsewhere was rejected as disorienting (you
lose the cursor) and re-capture-on-resume is already covered by play re-centering.
No extra "return to cursor" chrome was added — play *is* the re-capture (calm,
zero chrome).

**Coexistence verified (code-audited):**
- *Dock magnification*: the magnifier is a pure `scaleEffect` on the cursor word
  and its same-line neighbours in `ColumnView`; it reads no scroll state and
  centering issues no layout change, so they're fully orthogonal — the swollen
  cursor word simply rides at the focus.
- *Click-to-scrub*: `jump(toWord:)` now re-centers (forced, animated) **only when
  `isCentering`** — so scrubbing mid-playback re-centers on the new word without
  fighting, while clicking a word when paused/reading-free leaves the reader's
  scroll untouched (no yank). Hit-testing is unchanged.

## Tunables added (`AutoScrollTunables` in ColumnLayout.swift)

- `focus: CGFloat = 0.5` — vertical reading focus as a fraction of viewport
  height (0.5 = center; smaller pushes the focus up).
- `glide = Animation.smooth(duration: 0.5)` — the per-line spring step.
- `minStep: CGFloat = 1.0` — min target delta (pt) that re-issues a glide;
  collapses per-word ticks into one scroll per line.

(Sits alongside `MagnifierTunables` / `PacingTunables` / `ReadingMotion`.)

## Reduce Motion

Handled in `centerOnCursor`: when `accessibilityReduceMotion` is on, the spring
is dropped and each per-line step is an instant `scrollTo` jump. Each jump is
only one line tall and the cursor stays pinned at the focus, so there's no large
disorienting travel — the per-line stepping itself already satisfies the
ticket's "per-line steps" fallback option. (Cursor-hop and magnifier already
honour Reduce Motion from ticket 13.)

## What to taste-test

1. **Top ramp-in:** open a chapter at its top and press play — the text should
   stay put while the amber cursor walks *down* to the middle, and only then
   should the column begin drifting up. It should not jump-scroll on word 1.
2. **Steady state at speed:** crank to 600 WPM and just watch the middle of a
   chapter. The cursor should sit locked at center while text drifts past; judge
   whether the per-line spring reads as continuous (intended) or as a visible
   stop-start pulse — if pulsing, lengthen `AutoScrollTunables.glide` or lower
   `focus`. Check it doesn't induce motion sickness over ~30s.
3. **End ramp-out:** let pacing run to the last line — the view should come to
   rest at the natural bottom ("The End"/Next Chapter visible) while the cursor
   finishes walking down to the last word (no over-scroll past the bottom).
4. **Manual-scroll handoff:** mid-playback, flick the trackpad — pacing should
   pause immediately and leave you wherever you scrolled (no snap-back fight).
   Press Space — it should re-capture, glide the cursor back to center, resume.
5. **Scrub while playing:** during playback click a distant word — the cursor
   jumps there and the view re-centers on it smoothly. Then pause and click a
   word — the cursor moves but the scroll should NOT yank.
6. **Reduce Motion:** enable it (System Settings › Accessibility › Display) and
   play — centering should still track (instant per-line jumps), cursor still at
   the focus, just without the glide.
7. **Long book (Pragmatic Programmer):** play through a dense chapter at high WPM
   — centering should stay smooth with no blank flashes (windowing keeps up) and
   no fight with the magnifier on the swollen cursor word.
