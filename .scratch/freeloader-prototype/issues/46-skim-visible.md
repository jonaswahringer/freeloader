# Prototype: what tells the reader they are skimming

Type: prototype (HITL)
Status: open
Blocked by: 45

## Question

Skim is invisible by construction. Ticket 45 changes one number in the pacing loop and
deliberately touches neither emphasis nor layout — so at the moment the key goes down, the
only evidence anything happened is that the amber cursor moves faster. On a dense page, at a
speed the reader half-expects, "faster" and "the app hiccuped" look the same. Worse on
release: the reader has to infer from motion alone that they are back to normal.

This ticket decides what the page does while skim is engaged, and it also makes the **final
call on the key** — 45 picks a provisional letter to build against, and naming is a taste
question that belongs next to the visual, not next to the plumbing.

### What the page has to work with

There is now precedent for a playback-dependent visual state: ticket 42 put a sentence wash
behind the paused cursor, which is the first time `ColumnView` was told anything about the
engine's state at all (before that, `isPlaying` was not among its inputs,
`ColumnView.swift:49-79`). So the wiring for "the column knows what mode we're in" exists and
skim can follow it rather than invent one.

The cursor capsule itself is at `ColumnView.swift:215-231`. The bottom bar's WPM button and
popover are at `ReadingView.swift:1294-1330`.

### The candidates, and what each costs

- **The cursor changes** — a stretched capsule, a sharper amber, a trailing smear. Closest to
  the reader's actual focus; they are already looking at it. Risk: the cursor is this app's
  signature and ticket 04's stepping-stone rhythm depends on it reading consistently.
- **The bottom bar number changes** — the WPM readout shows the doubled figure, or a "2×"
  chip appears. Honest and cheap. Risk: it is at the bottom of the window and nobody skimming
  is looking there. (Note the number is beats-per-minute, not words-per-minute — ticket 43's
  surviving fog — so doubling it doubles a figure that already over-promises.)
- **The page changes** — dimming the tail ink, flattening emphasis, a subtle wash over the
  skimmed run. Strongest signal, and the one real trap: dropping to `ReadingMode.plain` would
  change glyph widths and force a **full relayout** (`ColumnLayout.swift:694-706`), which is
  exactly the cost ticket 45 was designed to avoid. Any page-level treatment must be a pure
  overlay or opacity change, never a metrics change.
- **Nothing** — argue the motion *is* the feedback, and a held key is self-evident because
  your finger is on it. Cheapest, and defensible for a hold-to-engage control in a way it
  never would be for a toggle.

Whatever wins has to survive **Reduce Motion** (already respected at `ReadingView.swift:749`)
and the release edge — the transition *out* of skim probably needs more care than the one in,
since that is when the reader re-engages with the words.

### Discoverability

Skim will be the third invisible shortcut in an app with no `.commands` block at all. That is
already on the map as fog ("A real macOS menu bar"), narrowed by ticket 34, and this ticket
should *not* try to solve it — but it should say plainly whether skim makes that fog worse
enough to graduate, or whether a line in the pace popover is enough.

## Acceptance

Two driven reads of the same passage, captured — one at 1x, one held at 2x — and the answer
to a single question: from the screenshot alone, can you tell which is which?
