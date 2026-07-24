# Idea: push scrolling past "good enough"

Type: **idea** — loosely specified. Becomes a task (AFK) when someone picks it up
and sharpens it; there is no defect here, only headroom.
Status: open, unclaimed
Blocked by: 22 (done)

> **The baseline in this ticket will be stale.** Every number below was measured on
> 2026-07-25 immediately after ticket 22, on that build, that Mac, that chapter.
> Reading work, pacing work, or an OS update can move it in either direction.
> **Re-measure first** (method in ticket 22's answer: `xctrace record --template
> 'Time Profiler' --attach <pid>`, human drives a 20s scroll, aggregate by stack) —
> and if the fresh trace disagrees with what's here, trust the trace and rewrite
> this ticket.

## Where it stands

Ticket 22 took a 20s scroll from 57% main-thread duty cycle to 16%, and the user
calls it smooth. Nothing is known to be wrong. This ticket is about whether the
remaining 16% is worth spending, and it should be *closed as not-worth-it* if a
fresh trace says so.

Composition of what's left (2026-07-25 trace, dense Pragmatic Programmer chapter,
25pt, macOS):

- **77% of remaining samples are `CA::` / AttributeGraph commit work** — ordinary
  render/commit, peak 2s bucket 37%, no saturation. This is the floor unless the
  node count drops.
- **9.6% still under `NSScroller trackKnob:`** — the hidden-but-draggable scrollbar
  (see the map's fog). Deciding that affordance away may remove this path entirely.
- **4.9% accessibility residue** — down from 81%, probably not worth chasing.
- Our own view code is ~0.5%.

## Candidate directions (unranked, none validated)

- **Fewer nodes**: the hybrid Canvas idea ticket 22 never needed — draw non-cursor
  lines through one `Canvas` per line at the frames `ChapterLayout` already
  computes, keeping the cursor's own line as real `Text`s so magnification stays
  crisp. Attacks the `CA::` floor directly; costs the ability to animate individual
  glyphs.
- **Window tuning**: `ScrollWindowModel.bandQuantum` (256) and `windowBuffer` (700)
  have never been measured against each other — 21 set them by reasoning.
- **`visibleDecorations`** filters all chapter decorations per body eval; fine at
  today's counts, O(n) if a book ever ships thousands.
- **The iPad side is unmeasured.** Everything above is macOS.

## Bar for picking this up

A before/after trace, or it didn't happen. Two tickets on this map tried reasoning
about SwiftUI performance without one; both were wrong.
