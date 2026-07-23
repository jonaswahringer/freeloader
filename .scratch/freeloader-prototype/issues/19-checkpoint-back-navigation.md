# Prototype: checkpoint system for low-friction back-navigation

Type: prototype (HITL)
Status: open
Blocked by: 13

## Question

When the reader loses focus and wants to jump back, today's only recourse is to click a specific word to re-place the cursor (from ticket 05) — tedious, and jumping to the very beginning has too much friction. Introduce **checkpoints**: automatically-placed markers at natural re-reading anchors so a single Back action returns the reader to the last sensible spot, and repeated Backs walk further up.

Behavior:

- **Left-arrow / Back jumps to the last checkpoint**, not word-by-word and not to the top of the chapter.
- **Pressing Back repeatedly walks back through 3–5 checkpoints in a row** (keep a small bounded history stack), so the reader can rewind a paragraph, then a section, then a chapter without hunting.
- Checkpoints are dropped automatically at structural boundaries — **paragraph starts, section boundaries, chapter boundaries** — and at natural pause points (e.g. where the cursor dwells on a heading, ticket 17, or where the reader pauses/stops for a break).

Practical cases to serve: re-reading the current paragraph; returning to the start of a section/chapter after a break; recovering the thread after glancing away.

Decisions to resolve in the prototype:

- Granularity: are all boundaries (paragraph / section / chapter) checkpoints, or only coarser ones, to keep the back-stack meaningful over 3–5 presses? Consider tiered Back (first press → paragraph, held/repeated → section → chapter) vs. a flat stack of recent checkpoints.
- What counts as a "pause" checkpoint — does hitting pause, or idling, auto-drop one so "where I stopped" is always recoverable?
- Visual feedback on jump: animate the scroll to the checkpoint (consistent with the resume modal's animated landing, ticket 16) and place the cursor there paused.
- Persistence: is the checkpoint stack session-only, or persisted with position (SwiftData) so it survives closing the book? The single "resume" position is already persisted (ticket 16); checkpoints are the finer-grained in-session history on top of it.

Depends on ticket 13 because checkpoints are expressed in the new scroll/position model that infinite scroll defines; related to ticket 16 (resume) and ticket 17 (headings as checkpoint anchors).
