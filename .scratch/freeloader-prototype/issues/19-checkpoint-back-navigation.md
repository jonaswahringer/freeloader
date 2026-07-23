# Prototype: checkpoint system for low-friction back-navigation

Type: prototype (HITL)
Status: done-pending-taste-pass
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

---

## Resolution (2026-07-24)

New file `Freeloader/Reading/Checkpoints.swift` holds the checkpoint stack
itself (`Checkpoint`, `CheckpointTunables`, `CheckpointStack`) — a plain,
Sendable-free, previewable value type with no SwiftUI dependency.
`Freeloader/Reading/ReadingView.swift` is the only other file touched: a new
`@State` block, the `boundaryReached(_:)` seam (ticket 17 documented it as
exactly this ticket's hook), `advance()`/`togglePlay()`/`jump(toWord:)`/
`jump(to note:)`/`acceptResume(_:)`/`.onChange(of: chapterIndex)`/`present(_:)`
for the drop/land call sites, and a new `// MARK: - Checkpoints` extension for
the jump/landing glue. Both platforms build (macOS + iphonesimulator arm64,
`EXCLUDED_SOURCE_FILE_NAMES='*.xcassets'`). No app launch (build-verify only).

### Granularity / tiering — FLAT stack, not tiered

A single flat, bounded, recency-ordered stack of checkpoints across all three
boundary kinds (paragraph / section / chapter starts), capacity 5. **Not**
tiered Back (press 1 → paragraph, press 3 → section, etc.). Rationale: tiering
asks the reader to track which tier the next press lands on — a mental model
the zero-chrome page shouldn't require. A flat recency stack needs none ("Back
walks up the trail you actually left") and self-balances for free: read
straight through one section and the last few slots are naturally paragraph
starts (right for "re-read the last few paragraphs"); cross a section/chapter
boundary and that anchor claims a slot the instant it's crossed, so a few
Backs later a real chapter switch legitimately surfaces — no separate tiering
logic needed to get that behavior. The ticket's own Behavior section already
leaned this way ("keep a small bounded history stack," line 14); tiering was
the alternative in the Decisions section, and flat won.

**Dedupe** (`CheckpointTunables.minWordGap = 24`, same-chapter only): a new
drop within 24 words of the current top of the stack is skipped/collapsed —
keeps a screenful of short paragraphs, or a small scrub, from filling all 5
slots with near-duplicate anchors. The same threshold gates whether a scrub
(`jump(toWord:)`) counts as "leaving" a spot worth remembering.

**Known tradeoff, documented not fixed:** a long unattended read can evict an
old section/chapter anchor out of the 5-slot window before the reader gets to
it, if enough paragraph starts are crossed first. Accepted for a prototype; a
weighted-retention stack (never evict a section/chapter-tier entry for a
paragraph-tier one) is the natural follow-up if the taste pass wants coarser
anchors to survive longer walks.

### Drop triggers implemented

- **Structural boundaries as the cursor crosses them, during playback**:
  `advance()` → `maybeCheckpointBoundaryCrossing(at:in:)`. Detects "the word
  just left behind closed a paragraph/section/chapter, or WAS a heading" —
  covers paragraph starts, section starts, and chapter starts (including the
  word right after a chapter-opening or section sub-heading) with one check,
  reusing `LayoutWord.pacing.boundary` (`.paragraphEnd`/`.sectionEnd`/
  `.chapterEnd`) and `.isHeading`. **Never checkpoints ON a heading's
  synthetic word** — the check explicitly excludes it; the anchor lands on the
  first body word after, which is what a Back should return you to anyway.
- **A HOLD engaging** (section/chapter-end auto-stop, ticket 17): the
  `boundaryReached(_:)` seam ticket 17 reserved for this ticket now drops a
  checkpoint at the held word — "where I stopped" is always recoverable, per
  the ticket's own recommendation.
- **Pressing pause**: `togglePlay()`'s pause branch.
- **Grabbing the scroll during playback** (`releaseCenteringToReader()`) — a
  reader taking the wheel mid-playback is functionally pausing.
- **Scrubbing away** (`jump(toWord:)`, i.e. clicking a word): drops a
  checkpoint at the OLD cursor before jumping, but only if the scrub travels
  ≥ `minWordGap` words (a re-tap near the current spot isn't "leaving").
- **Jumping via the notes list or accepting the resume prompt**
  (`jump(to note:)`, `acceptResume(_:)`): same "leaving a spot" logic — Back
  can undo a note jump or a "Continue where you left off."
- **An organic chapter switch** (Next Chapter button, chapter menu):
  `.onChange(of: chapterIndex)` drops a checkpoint at the old
  `(chapterIndex, cursor)` before resetting — but only when the switch wasn't
  already driven by a pending note/resume/checkpoint jump (those manage their
  own "leaving" checkpoint already, or — for a checkpoint jump itself — would
  corrupt the back/forward stack the jump just built). Distinguished by
  checking `pendingJump`/`pendingResumeJump`/`pendingCheckpointJump` are all
  nil, reusing the existing pending-state pattern from tickets 10/16.
- Idle-timeout pause checkpoints: **not implemented** — pause/HOLD/scrub
  already cover "where I stopped" without needing a timer; deferred as the
  ticket allowed ("idle-timeout optional — your call").

### Jump feedback

LEFT ARROW (and a matching "Back" control, see below) calls `jumpBack()`,
which lands via `landCheckpoint(_:in:)` — the exact same shape as ticket 16's
`applyResume`: animated `scrollToCursor(_:animated:)`, cursor placed and
paused, nudged off any heading stop via the existing `nudgedAwayFromHeading`
(reused verbatim, not reimplemented — the ticket's own requirement). No modal,
no banner: consistent with tickets 16/17's "stillness IS the signal"
language. One small addition beyond the pure landing: a brief amber pulse
(`flashCheckpointPulse()`, 0.6s ease-out) on the Back control's icon the
instant a jump resolves — a subtle, optional "you just jumped" cue in the same
amber-is-focus language the page already speaks, not a toast/banner.

### Back / Forward affordance (chrome + keys)

LEFT ARROW jumps back; **RIGHT ARROW jumps forward** (optional per the
ticket — shipped because it was trivial once `CheckpointStack` tracks a
forward trail: `goBack`/`goForward` are symmetric, browser-history style —
a fresh `drop()` clears the forward stack, `goForward` pushes the current spot
back onto `back`). Both arrows follow the existing `plainKeysActive` gate
(inert while a modal/composer has the keyboard).

A matching pair of small icon buttons was added to the existing bottom-bar
control cluster (same `controlButton`-style chrome as the up/down scroll
chevrons already there) — `arrow.uturn.backward` before the scroll-back
chevron, `arrow.uturn.forward` after the scroll-ahead chevron. Dimmed to 0.3
opacity and disabled (not hidden — no layout jump) when the corresponding
stack side is empty. This directly answers the ticket's iPad concern (no
guaranteed hardware arrow key): **the touch affordance exists** — tapping the
button works identically to the keyboard shortcut on both platforms, so
nothing was deferred there.

### Persistence — SESSION-ONLY

The checkpoint stack lives in `ReadingView`'s `@State` and is discarded with
the view/session. SwiftData `ReadingPosition` (ticket 05/16) remains the only
durable value. Rationale: the ticket itself frames checkpoints as "the
finer-grained in-session history on top of" the persisted resume position
(line 24) — "where did I just come from in this sitting" stops being a
meaningful question once the book is closed and reopened, and ticket 16's
resume prompt already owns the cross-session "where was I" question. No
SwiftData model was added.

### Forward jump

Implemented (RIGHT ARROW + the Forward button) — see above. Recorded as a
deliberate yes: the ticket flagged it as optional/"if trivial," and once the
stack needed a `forward` side for `goBack`'s "push current spot" semantics
anyway, exposing it cost one more button and one more `KeyboardShortcut`.

### What to taste-test

1. Read continuously through a real chapter at your normal WPM, then press
   Left Arrow repeatedly (3-5 times): does each press land somewhere sensible
   — a paragraph back, then eventually a section/chapter anchor — or does it
   feel like it's hunting/skipping?
2. Let a section/chapter-end HOLD (ticket 17) engage, then scrub far away,
   then Back: does it recover the spot you were reading before you drifted?
3. Try the dedupe radius (`CheckpointTunables.minWordGap = 24`) — does 24
   words feel right, or does Back feel like it's not moving enough / moving
   too much between presses?
4. Tap the new Back/Forward icons in the bottom bar (not just the keyboard) —
   icon choice (`arrow.uturn.backward`/`.forward`) and the brief amber pulse:
   too subtle, too much, or just right against the up/down scroll chevrons
   already there?
5. Cross a chapter boundary via Next Chapter, read a bit, then Back — does it
   correctly walk back into the previous chapter (cross-chapter checkpoint
   jump) with the same animated-landing feel as same-chapter jumps?
6. The known tiering tradeoff above: deliberately read many short paragraphs
   in a row (no section breaks) and see whether losing the older
   section/chapter anchor out of the 5-slot window actually bothers you in
   practice — if so, the weighted-retention follow-up is the fix.
