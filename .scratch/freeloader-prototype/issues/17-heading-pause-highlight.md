# Prototype: highlight headings and pause on structural boundaries

Type: prototype (HITL)
Status: done-pending-taste-pass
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

---

## Resolution (2026-07-24)

Built on ticket 18's HOLD machinery. Touched: `PacingEngine.swift`,
`ColumnLayout.swift`, `ColumnView.swift`, `ReadingView.swift`. Both platforms
build (macOS + iphonesimulator arm64). No app launch (build-verify only).

### A. Boundary digestion stops (the user's priority)

**Section AND chapter ends now HOLD by default** — `holdAtSectionEnd` and
`holdAtChapterEnd` flipped to `true` in `PacingTunables`. A HOLD (ticket 18's
mechanism) pauses playback ON the boundary word until the reader nudges
play/Space (or clicks onward); the next play resumes PAST the boundary. This is
the direct answer to the 600-WPM evidence: the cursor no longer blows through a
section/chapter end — it stops and waits, indefinitely, for the reader to
digest.

**Legible held state (quiet warm-paper idiom, no dialog):** the held cursor
simply rests ON the last word of the section (the existing amber capsule stays
lit on that word) — it reads as "paused, right here". The play control already
shows the play triangle when paused. No modal, no banner: the stillness + the
resting amber cursor IS the "stopped here on purpose" signal, consistent with
the zero-chrome page. (Nudging play/Space or clicking any word onward resumes;
`jump(toWord:)` clears `heldBoundary` so a scrub past the boundary works too.)
The "long wait instead of a hard stop" alternative is preserved: turn a hold
off and set its wall-clock `sectionEndDwell`/`chapterEndDwell` (now seconds) for
an auto-resuming timed pause.

### B. Headings as first-class cursor stops

**Headings are now cursor-traversable via synthetic heading words.** The layout
pass inserts one zero-width, non-rendered `LayoutWord` per title (chapter title +
each section title) at the title block's frame, with `pacing.boundary =
.heading` (ticket 18 reserved this case). The cursor stops on it, then
`advance()` flows naturally into the body word beneath. The synthetic word draws
no glyph (the title block draws the text), gets its own layout line (so it
windows + centers), and is excluded from selection, magnification, tap-to-scrub
and note anchoring (all guard on `LayoutWord.isHeading`; note/discussion
section-start scans skip headings so anchor offsets stay relative to the first
body word).

**Highlight treatment chosen: "ignite the title", NOT an extended capsule.**
When the cursor rests on a heading, the title text itself lights to the amber
brand color with a soft amber glow and an underline rule that sweeps in — the
word-sweep capsule is suppressed for headings. *Rationale:* extending the amber
capsule across a whole title would read like the ticket-08 selection wash (also
an amber rounded rect) — a heading must read as a *structural boundary*, not
"a very wide highlighted word". Titles are display type, so recoloring them to
brand-amber uses the established amber = reader's-focus language in a form
native to a heading (emphasis, not selection). Distinct beat, same palette.

**Dwell: WALL-CLOCK seconds, scaled by heading level.** A new
`WordPacing.dwellSeconds` (fed by `PacingContribution.addedDwellSeconds`,
summed in the engine fold) is a fixed pause the playback loop adds ON TOP of the
word's WPM-scaled interval. This is deliberately NOT weight-based: weight is
WPM-scaled and clamped ≤ `maxWeight` (≈0.36s at 600 WPM), so a weight dwell for
a heading would *vanish at exactly the speed the user reads*. `headingDwell`
(now seconds, default 1.1) is scaled by level via `headingLevelMultiplier`:
chapter title (level 0) ×1.7 ≈ 1.9s, section sub-heading (level 1) ×1.0 = 1.1s.
Level comes from the block kind (chapterTitle vs sectionTitle) — real data, not
a guess. Headings do NOT hold (`holdAtHeading = false`): mid-flow sub-headings
get the short dwell then auto-resume, so unattended reading still flows.

### Section-end → heading composition (one beat, not two)

Finishing section N HOLDS on N's last body word; section N+1's heading word is
the very next index. Resolved by SKIPPING the heading dwell on resume-from-hold:
`playbackLoop`, after stepping past a held boundary, checks if it landed on a
heading and if so `advance()`s once more straight into the body. The digestion
beat was already served by the hold and the reader just chose to continue, so
the heading doesn't re-stall — the section title still visibly ignites for the
instant the cursor crosses it, but there's no second pause. (A heading reached
by normal flow — not out of a hold, e.g. an untitled→titled section with no
hold, or the chapter-opening title — still gets its full level-scaled dwell.)

### Ticket-09 seam (retention prompts) — exact extension point

`ReadingView.boundaryReached(_ word:)`, called in `playbackLoop` the instant a
HOLD boundary is reached, BEFORE the plain hold surfaces (currently a no-op).
Ticket 09 presents its retention prompt there and lets it own the pause: leaving
`heldBoundary` set means dismissing the prompt resumes past the boundary exactly
like a nudged hold, so the reader gets ONE beat (the prompt) instead of a dwell
+ hold + modal stacked on the same boundary — which is precisely the stacking
the ticket warned against.

### Ticket-19 hook (checkpoints)

Same `boundaryReached(_:)` seam is the natural checkpoint-drop point: a
section/chapter end (and, if wanted, any heading stop) is a back-navigation
anchor. `word.sectionIndex` + the current `cursor`/`chapterIndex` are everything
a checkpoint needs; documented inline in `boundaryReached`.

### Defaults set (all in `PacingTunables`)

- `holdAtSectionEnd = true`, `holdAtChapterEnd = true`, `holdAtHeading = false`
- `headingDwell = 1.1` (SECONDS now, was beats); level ×1.7 / ×1.0 / ×0.85
- `sectionEndDwell = chapterEndDwell = 0.0` (SECONDS; the hold does the work —
  set these + turn the hold off for the "long timed wait" variant)

### What to taste-test

1. Read a real book at 600 WPM: does the section-end HOLD land where you want to
   think, and does resuming flow straight into the next section's title + body
   (no double-stall)? Adjust which boundaries hold.
2. The heading "ignite" — amber glow + swept underline: distinct enough from a
   normal word highlight? Too much / too little glow (`0.45` opacity, `14` blur)?
3. Heading dwell length at your WPM: chapter title ≈1.9s, section ≈1.1s — right
   for a "new section" breath, or too long/short? (`headingDwell` + the level
   multipliers; they're wall-clock so they don't change with WPM.)
4. Chapter-opening beat: pressing play at a chapter top dwells on the big
   chapter title first — nice opening, or skip the chapter title as a stop?
5. Confirm nothing regressed: selection/Define/Explain, notes, tap-to-scrub, and
   the magnifier all still ignore the synthetic heading words.
