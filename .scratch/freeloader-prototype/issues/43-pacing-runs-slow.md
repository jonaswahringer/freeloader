# Task: the reader arrives under nominal WPM

Type: task (AFK)
Status: **closed** 2026-07-27 — the mechanical half fixed and measured; the weighting half is a decision, and it stays fog
Blocked by: —

## Question

Graduated from the map's fog ("Pacing calibration — effective speed runs ~10% under nominal
WPM; decide whether to normalize weights per chapter"). The fog conflated two causes, and only
one of them is a defect:

1. **Mechanical drift** — the loop losing time it never meant to spend. A defect.
2. **Weighting** — mean per-word weight above 1.0, so "475 WPM" is nominal *per unit weight*
   rather than words per minute. A design choice, and normalising it per chapter is a
   question about what the number on the bottom bar promises.

This ticket takes (1) and leaves (2).

## Answer

**Pace against an absolute deadline, not a relative sleep** (commit `46afcfd`).

`playbackLoop` slept `Task.sleep(for: interval)` each tick. That sleeps *at least* the
requested duration, so every tick paid its own scheduling slack **plus** `advance()` and the
SwiftUI invalidation behind it — and at 4–10 ticks a second the error has nowhere to go but
into the reader's effective speed.

Measured with an **empty** loop at 475 wpm, 150 ticks, doing no work at all:

```
intended  18.947s
relative  19.813s  (+4.6%)
deadline  18.949s  (+0.0%)
```

So ~4.6 points of the ~10 were mechanical *before counting any of the app's per-tick work*,
which sits on top of that number.

The fix advances a deadline by the interval each tick, so a slow tick is absorbed by the next
rather than added to it. The clamp is the other half and matters as much: when the loop falls
more than one whole step behind — a modal, a chapter layout landing, the app descheduled — the
debt is **dropped** rather than repaid, because repaying it would sprint the cursor through
text the reader never saw. *Pacing may run late; it may never run fast.*

### Why there is no clean before/after number from the app itself

Effective words-per-minute is dominated by what is *in* the passage, not by the loop. Measured
live on the real book at a nominal 475:

- plain prose, 137 words / 20.1s → **408 wpm**
- a stretch containing a numbered list item and two headings, 79 words / 20.1s → **236 wpm**

Headings carry a wall-clock `dwellSeconds` (ticket 17's structural breath, deliberately
WPM-independent) and boundary words carry extra weight, so two passages of the same length
legitimately differ by 40%. An A/B across *different* passages therefore measures the prose,
not the change — which is why the isolated benchmark above is the evidence, since it measures
exactly the mechanism that changed and nothing else.

A third run confirmed something unrelated and useful: playback stopped at a section end,
raised the ticket-09 check-in with ticket 40's "Quiz me" beside "Not now", all organically
during ordinary reading.

### What stays fog

Whether to **normalise weights per chapter** so the bottom bar's number means words-per-minute
rather than beats-per-minute. That is a promise question, not a bug: today's number is honest
about pace *effort* and dishonest about *throughput*, and which one a reader wants is exactly
the kind of thing the walkthrough answers.
