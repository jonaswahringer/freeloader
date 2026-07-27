# Prototype: hold to skim — a throttle over the pacing loop

Type: prototype (HITL)
Status: open
Blocked by: —

## Question

The user (2026-07-27): *"let's add a 'skim' feature, that allows to temporarily speed up 2x"*.

Charting grilling settled what skim **is** before this ticket starts, so the open work is
where it attaches, not what it means:

- **A throttle, not a peek.** The reader is mid-read, the prose goes slack — a long worked
  example, a recap of something they already got — they hold a key, the cursor tears through
  it, they release and read on *from wherever they landed*. No saved anchor, no snap-back.
  (The scout-ahead reading — preview what's coming, then restore position — was considered
  and rejected: that is the checkpoint stack's job, ticket 19.)
- **Bounded by structure.** Skim compresses *durations*; it does not remove *brakes*. Word
  intervals and fixed dwells both halve; HOLDs still catch you. The mental model the reader
  gets is "hold to blast to the end of this section."
- **Purely a speed knob.** Skimmed words are read words. No per-section "skimmed" flag, no
  softened retention grading, no suppressed check-in — see the retention note below.
- **Held, not toggled.** A letter key, held down; releasing drops back. A toggle was rejected
  because "temporarily" is the whole feature and a mode you can forget you're in isn't that.

### What the codebase already gives this for free

`wpm` is read **fresh on every iteration** of `playbackLoop` (`ReadingView.swift:828`), and
the loop's `.task(id:)` is keyed on `isPlaying`, not on `wpm` (`ReadingView.swift:580`). So a
speed change lands on the next word with no task restart. Emphasis is computed at *build*
time (`ChapterBuilder.swift:23-130`) and the layout cache key is
`(chapterID, fontSize, columnWidth, dark, mode)` (`ColumnLayout.swift:694-706`) — speed
appears in neither, so **skim costs zero relayout**. That is the seam; stay on it.

### The four decisions this ticket has to make

**1. Where the multiplier lands, and what it must not touch.**
`PacingTunables.interval(weight:wpm:)` is `(60 / max(wpm, 40)) * weight`
(`ColumnLayout.swift:374`). An effective-speed value feeding line `828` is the obvious
insertion point — but `wpm` itself must **not** move, because `.onChange(of: wpm)` writes
straight through to `book?.readingPosition?.wordsPerMinute` (`ReadingView.swift:559`) and
`persistPosition()` does the same (`:1045`). A skim that flows through `wpm` would leave the
reader's saved speed doubled after they let go, and `PacingTunables.range` would clamp it
besides. Skim is session-only and per-*moment*, not a preference.

**2. Dwells.** `word.pacing.dwellSeconds` is added to the step alongside the interval
(`ReadingView.swift:829`) and is deliberately **not** WPM-scaled — heading beats
(`headingDwell = 1.1`, level-scaled, `ColumnLayout.swift:345,366`), box entry beats
(`:351-355`), code entry (`codeEntryDwell = 0.7`, `:357`). Charting decided skim halves these
too, and the reason is measured: at a nominal 475 wpm plain prose ran 408 wpm while a stretch
with a numbered list and two headings ran **236** — the structured passages are exactly the
ones worth skimming, and a words-only 2x would barely speed them up. Decide whether dwells
take the same multiplier or a gentler one (a 1.1s heading beat at 0.55s may still read as a
beat; at 0.28s it will not).

**3. HOLDs stay.** `holdAtSectionEnd` / `holdAtChapterEnd` / `holdAtCodeBlock`
(`ColumnLayout.swift:314-338`) are handled at `ReadingView.swift:838` and are untouched by
speed. Skim ends when you hit one. Open sub-question: on landing at a HOLD with the key still
down, does skim *stay armed* (so nudging on resumes at 2x) or disarm (so the reader must
re-press)? Recommend disarm — the HOLD is a considered stop and arriving fast at one is the
moment to look up.

**4. The key, and the input path.** Every plain key is taken: Space is play/pause
(`ReadingView.swift:1277`), all four arrows are bound (`:1262, :1266, :1282, :1288`).
`.keyboardShortcut` reports no key-**up**, so hold semantics need `onKeyPress` (or an
`NSEvent` local monitor), which this file uses nowhere today. Pick a provisional key here and
build the plumbing; **ticket 46 makes the final naming call** alongside the visual treatment,
so don't over-invest in the letter. Three things the plumbing must survive:
- `plainKeysActive` (`ReadingView.swift:1195` = `modalsClosed && !searchFieldFocused`) — skim
  must stand down while the search field or any modal has focus, exactly as Space does.
- **Key repeat.** A held letter key auto-repeats; the handler needs to treat repeats as "still
  down", not as re-presses, and must not miss the key-up.
- **A dropped key-up.** If the window loses focus mid-hold (common here — concurrent sessions
  share the desktop and the running app), skim must not stick on. Recommend disarming on
  resign-key as a matter of course.

Also decide: does holding the key while **paused** do anything? Recommend no — skim is a
throttle on a running engine, and starting playback from a held key conflates two intents.

### What this ticket does not decide

Retention is settled and needs no work: the check-in fires at a skimmed section's end exactly
as it does at a read one's (`boundaryReached(_:)`, `ReadingView.swift:862`). Skimming is
reading; the modal is already skippable in one click and a skip leaves no trace. Suppressing
or softening it was rejected as making skim a way to dodge the app's own pillar.

The auto-scroll spring at doubled line-crossing rate is real but separable — **ticket 47**.

## Acceptance

Not a green build. Hold the key through a genuinely boring stretch of a real book on macOS and
say whether it felt like a throttle or like a glitch — and confirm afterwards that
`ZREADINGPOSITION.ZWORDSPERMINUTE` is unchanged (snapshot all three store files; `?immutable=1`
lies — see the build-environment memory).
