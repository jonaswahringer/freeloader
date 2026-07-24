# Retention tests at section boundaries

Type: task (AFK)
Status: done-pending-taste-pass
Blocked by: 05, 07

## Question

Implement the retention loop: detect the WPM cursor crossing a section/chapter boundary, present a skippable modal asking the user to explain the passage's key idea in their own words, send the answer to Claude for grading against the wiki (encouraging, ADHD-friendly feedback), and store results per section so re-tests and progress are possible. Tone and prompt wording matter — keep them kind.

---

## Resolution (2026-07-24)

Built on ticket 17's `boundaryReached(_:)` seam, exactly as that ticket documented: the check-in modal is presented the instant a section/chapter-end HOLD engages and **owns the pause** — `heldBoundary` stays set underneath, so every exit leaves the reader one nudge (or one "Keep Reading" tap) from resuming past the boundary. One beat, never dwell + hold + modal stacked. New files: `Freeloader/Retention/RetentionController.swift` (tunables, verdicts, state machine, grading call) and `RetentionModal.swift` (four-phase parchment card); edits to `ReadingView.swift` (trigger policy + overlay + `plainKeysActive` guard), `Models.swift`, `FreeloaderApp.swift`, `ContextAssembler.swift`. Both platforms build (macOS + iphonesimulator arm64, re-verified by the orchestrating session). No app launch (build-verify only — no live grading round-trip observed yet).

### Trigger policy (all must pass, else the plain hold surfaces untouched)

1. Boundary is `.sectionEnd` or `.chapterEnd` (heading holds never prompt).
2. A real book is open (never the sample chapter).
3. `ClaudeService.shared.isAvailable` — iPad / missing CLI never even asks the question it couldn't grade.
4. Finished section ≥ `RetentionTunables.minSectionWords` (default 80) — two-paragraph bridges don't carry a key idea.
5. No stored result for this (chapter, section) while `RetentionTunables.promptOncePerSection` (default true) — one graded answer per section, ever; flip it off for spaced-repetition re-asks.

### Flow

Parchment card in the established modal language (overlay, scrim, amber kicker "QUICK CHECK-IN", serif body, autofocused multiline `TextField`): **composing** ("What stuck with you from this section?" — chapter ends get "End of the chapter —" acknowledgment) → **grading** (answer echoed in serif quotes over a three-dot pulse; "Checking with the book's notes…" when a wiki exists, "Reading it back…" otherwise) → **feedback** (verdict kicker + Claude's 2–4 kind sentences + "Keep Reading" primary) or **failed** ("Couldn't reach Claude — your answer is safe", Try Again preserves the answer). Skip paths everywhere (Not now / Esc / scrim tap / empty submit / Stay here): close, stay paused-held. "Keep Reading": close + play, riding the held-boundary step-past (which also skips the next heading) into the new section. Space/arrows suppressed while open via `plainKeysActive`.

### Grading (the first structured-output interactive call)

One-shot `ClaudeService.ask` (no session thread), `model: "sonnet"`, `--json-schema` constraining to `{verdict: nailed|close|revisit, feedback: string}`, decoded via `decodeStructured` (WikiGenerator's recipe). Context via `ContextAssembler.assemble` with a new optional `role:` parameter (default `companionRole` — Define/Explain untouched) carrying `RetentionController.graderRole`: friendly retention check, never a test to fail; open by naming what the reader got right; honest about gaps but kind. Excerpt centered on the section's **midpoint** (±350 words covers up to ~700 words of the finished section); wiki files ride along as Read-able inventory. **Deliberately not gated on `BookWiki.isChapterComplete`** — the context block states what grounding exists and the grader judges against whatever it has, so wiki-less chapters still get a (softer-grounded) check-in.

### Storage

`RetentionResult` @Model (createdAt, chapterIndex, sectionIndex, answer verbatim, verdict raw string, feedback) with cascade inverse `Book.retentionResults`; registered in the app Schema. **Only graded submissions are stored** — skips, cancels, and failures leave no trace, so a skipped section asks again next time. Verdict strings are closed by the schema enum (defensive fallback to "close" — the kindest default). Per-section results make re-tests and a future progress surface possible; no progress UI built (not asked for).

### What to taste-test

1. Frequency: read a section-dense chapter — does the check-in feel like a warm tap on the shoulder or a toll booth? (`minSectionWords`, `promptOncePerSection`.)
2. Tone: submit a good, a fuzzy, and a wrong answer — verdict labels ("Nailed it" / "Mostly there" / "Worth a look back") and feedback kind enough? "Worth a look back" kicker renders in faded ink, not amber — gentle or disabled-looking?
3. The first LIVE grading round-trip (build-verified only): latency at sonnet, and whether grading quality holds on a wiki-less chapter.
4. Chapter-end copy ("End of the chapter — what stuck with you?") at an actual chapter finale.
5. Esc/scrim skip then pressing play — confirm the single-beat resume past boundary + heading.
