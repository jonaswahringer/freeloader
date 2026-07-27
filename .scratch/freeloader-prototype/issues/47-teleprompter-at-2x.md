# Task: the teleprompter at doubled speed

Type: task (AFK)
Status: open
Blocked by: 45

## Question

Skim doubles how often the cursor crosses a line, and the auto-scroll spring was tuned for the
rate it crossed them before.

`AutoScrollTunables.glide` is `.smooth(duration: 0.5)` with `focus = 0.5` and `minStep = 1.0`
(`ColumnLayout.swift:408-425`), and the design note above it (`:390-407`) is explicit that the
effect depends on **spring velocity preservation**: at high WPM the per-line steps arrive
before the previous one settles, the spring keeps retargeting, and what the reader sees is a
continuous drift rather than a staircase. That is a property of the ratio between line-crossing
period and 0.5s — and skim halves the numerator.

Two failure modes worth checking, in order of likelihood:

1. **It just works, or works better.** Doubling the rate pushes further into the regime the
   drift was designed for. Entirely plausible, and if so this ticket closes with a number and
   nothing else.
2. **Reduce Motion strobes.** With Reduce Motion on, `centerOnCursor` degrades to instant
   per-line jumps (`ReadingView.swift:749`), and `lastCenteredY`/`minStep` gating (`:745-746`)
   means no step is dropped — so the jumps simply come twice as fast. Twice as many hard cuts
   is the one outcome that is worse rather than merely different, and it lands on the readers
   most likely to have asked for calmer motion.

There is also a smaller question at the release edge: skim ends, line-crossing rate halves, and
the spring is mid-flight carrying velocity from the fast regime. Whether that reads as a
graceful settle or an overshoot past the cursor needs to be watched, not reasoned about.

**Do not reason about this one.** The map's own precedent is ticket 21 (reasoned) versus
ticket 22 (measured), and 22 is the one that produced a fix. Drive the app, capture it, count.

## What to produce

A number for the line-crossing period at 1x and at skim for the same passage, a call on
whether `glide` wants shortening while skim is engaged (and if so, to what), and a separate
explicit verdict for Reduce Motion — which may need its own answer, since the fix for a spring
is not available to a mode that has no spring.
