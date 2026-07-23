# Prototype: highlight headings and pause on structural boundaries

Type: prototype (HITL)
Status: open
Blocked by: 13

## User evidence (2026-07-23)

At the user's configured 600 WPM, the cursor blows straight through section/chapter ends: "I wanted to think about what I just read and the cursor just continues … which is pretty irritating." So boundary behavior is not just a heading-entry breath — finishing a section/chapter needs an **auto-stop, or a much longer wait**, so there's room to digest before the next section begins.

## Question

The pacing cursor currently sweeps word-by-word through body text (weighted WPM from ticket 05). Headings — chapter/section titles surfaced by the import heuristics (ticket 06) and rendered inline once the reading surface becomes a continuous column (ticket 13) — should be treated as first-class stops, not skimmed like ordinary words:

- When the cursor reaches a heading, **highlight the whole heading** (not just a bionic prefix) so the reader registers the structural boundary.
- **Pause on it for a beat** — a configurable dwell of a second or a few seconds — before advancing into the body below. The pause should read as a natural "here's a new section" breath, not a stall.

Decisions to resolve in the prototype:

- Highlight treatment: does the heading get the amber cursor-highlight language extended across its full width, or a distinct emphasis (e.g. a brief glow / full-ink) so it reads differently from a normal word sweep?
- Dwell duration: fixed vs. scaled by heading level (chapter title longer than a sub-section) vs. scaled by heading length. Expose it as a tunable alongside PacingTunables so the user can taste-test — coordinate with the configurable timing engine in ticket 18 (a heading is just one "difficulty class" the pacing engine can weight).
- Auto-play behavior: while playing, does the cursor auto-resume after the dwell, or hold at the heading until the user nudges play? *(Original recommendation was auto-resume so unattended reading still flows — the user evidence above pushes the other way at coarse boundaries. Current lean: **end of section/chapter → auto-stop (hold until play is nudged) or a long configurable wait, defaulting to hold**; mid-flow sub-headings → short dwell + auto-resume. Both per-class behaviors tunable.)*
- End-of-boundary vs heading-entry: the digestion pause belongs to *finishing* a section/chapter (last word of the section), the breath belongs to *entering* the next one (its heading). In a stitched scroll these are adjacent moments — decide whether one combined stop serves both or each gets its own beat.
- Retention prompts (ticket 09) fire at the same section/chapter boundaries and pause playback inherently — coordinate so the reader doesn't get a dwell + a stop + a modal stacked on the same boundary.
- Interaction with checkpoints (ticket 19): a heading is a natural checkpoint boundary, so landing on / pausing at one is a good place to drop a checkpoint marker.

Depends on ticket 13 because heading traversal and the cursor's word/frame model are being redefined by the infinite-scroll rework.
