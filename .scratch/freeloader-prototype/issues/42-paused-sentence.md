# Prototype: the paused sentence, and the way back into it

Type: prototype (HITL)
Status: **closed** 2026-07-27 — built; wash + tier-one jump verified live
Blocked by: — (13, 17, 18, 19 all closed)

## Question

The user (2026-07-26): *"When the space-bar (i.e. stop) is pressed while reading, add a
background in a lighter shade of the current 'selected'-color on the whole sentence. On
arrow-left, we jump to the beginning of the sentence. This helps because when stopping for a
bit, we probably want to restart reading at a point in the section that makes most sense, not
somewhere mid-sentence."*

The premise is the interesting part: **a paced cursor stops wherever the clock happens to
leave it**, which is almost never a place a human would choose to resume from. Coming back to
`...which is why the` and pressing play is a worse restart than coming back to the start of
that sentence. The wash makes the unit visible; the jump makes it reachable.

### The two things this ticket adds to a page that has neither

**1. There is no paused visual state anywhere in this app today.** `ColumnView` is never told
whether playback is running — `isPlaying` is not among its inputs (`ColumnView.swift:49-79`).
The amber cursor capsule is pixel-identical paused and playing: same colour, size, radius,
opacity (`ColumnView.swift:215-231`). The only paused/playing differences that exist anywhere
are the bottom-bar glyph (`ReadingView.swift:1175`) and the fact that motion stops.

Worse, `heldBoundary` — the "paused at a structural boundary" marker — is **never read by any
view**; all seven usages are control flow. Its own doc comment asserts a treatment that was
never implemented: *"A held cursor reads as paused-at-word."* This ticket is where that
sentence becomes true.

**2. Sentence ends are already computed, but there is no notion of a sentence *start*.**
`PacingBoundary.sentenceEnd` is a real case on every word's `WordPacing`
(`PacingEngine.swift:34-41`), derived by a pure classifier that correctly reads the
punctuation run past closing quotes and brackets (`PacingEngine.swift:301-308`). But:

- **It is the lowest-precedence boundary** (`PacingEngine.swift:312-321`): a sentence that
  also ends a paragraph, section or chapter is classified as the coarser thing, so
  `boundary == .sentenceEnd` finds *interior* sentence ends only. `WordPacing` does not keep
  the raw `PunctuationClass` — it is discarded with `WordPacingContext`.
- **The classifier is pure and re-runnable** on `LayoutWord.plain` at any time, and tokens
  carry their punctuation verbatim (a bare space split, `ChapterBuilder.swift:63`; no
  trimming anywhere — `BookSearch` needed its own `trimmedOfPunctuation` accessor precisely
  because tokens are dirty). So the sentence containing word *i* is derivable on demand.
- **No function maps a word index to its sentence's first word.** That primitive does not
  exist and is what this ticket builds.
- **There are already two disagreeing terminator sets in the codebase**, and this ticket must
  pick one rather than add a third: `PacingClassifier` uses `.!?…`
  (`PacingEngine.swift:301-308`), while `ChapterBuilder`'s emphasis segmentation uses
  `.!?:;` (`EmphasisTunables.sentenceTerminators`, `ColumnLayout.swift:171-173`) — colons and
  semicolons included, because it is choosing a highlight winner per clause-ish run, not
  finding a restart point. For "where would a human start reading again", `:` and `;` are
  wrong. Note also that ticket 26's emphasis pass segments sentences per paragraph and
  **throws the segmentation away** (`ChapterBuilder.swift:285-326`) — only per-word
  `boldCount`/`salience` survive.

### Settled with the user (grilling, 2026-07-26)

1. **The wash appears on any paused cursor, not only on Space.** One rule: playback not
   running + cursor on a body word ⇒ its sentence is washed. That covers Space, the pause
   button, a scroll-grab release, a boundary HOLD, click-to-scrub, a search landing and a
   checkpoint landing. "Paused" becomes a state the *page* shows rather than a fact only the
   bottom bar knows. Suppressed while a selection or a modal is up, so two washes never stack.
   (Rejected: Space-only, which would leave two routes to the same state looking different;
   and any-pause-except-HOLDs.)
2. **Left Arrow becomes tiered: while paused mid-sentence, the first press snaps to the
   sentence start; subsequent presses walk the checkpoint stack as today.** This is a
   deliberate reversal of a prior decision, and it needs to be honoured carefully: **ticket 19
   explicitly rejected tiering for Back**, on the ground that tiering asks the reader to track
   which tier the next press lands on — *"a mental model the zero-chrome page shouldn't
   require."* The counter-argument this ticket rests on is that the wash **removes** the
   ambiguity ticket 19 was worried about: the sentence highlight is a visible preview of
   exactly where the first press will land, so the tier is on screen rather than in the
   reader's head. If the taste pass finds it isn't, the fallback is the alternative that was
   rejected here — make the pause *checkpoint* land at the sentence start, so Left Arrow
   keeps one meaning and gets the same result. (Also rejected: a separate binding for
   sentence-start, undiscoverable in an app with no menu bar.)

### What the codebase already decides for you

- **`cursor` is one `Int`** and everything derives from it (`ReadingView.swift:219-221`).
  There are nine write sites; this adds one.
- **`landCheckpoint` is the template for the jump** (`ReadingView.swift:1842-1850`): clamp,
  `withAnimation(ReadingMotion.cursor)` (`smooth(0.26)`), `nudgedAwayFromHeading`,
  `scrollToCursor`, `persistPosition`. Its caller `performCheckpointJump` (`:1872-1885`) adds
  `isPlaying = false`, `heldBoundary = nil` and the amber pulse.
- **`nudgedAwayFromHeading` is mandatory** (`ReadingView.swift:1773-1782`) — the cursor must
  never rest on a synthetic heading word.
- **Left Arrow is currently `.disabled(!checkpoints.canGoBack)`** with `opacity` 0.3
  (`ReadingView.swift:1163-1167`). A tiered first press has to work when the stack is
  *empty*, so that disabled state and its dimmed chrome both need rethinking — today, at the
  start of a session, Left Arrow does nothing at all.
- **Every key is a `.keyboardShortcut` on a real or hidden Button**, gated on
  `plainKeysActive` (`ReadingView.swift:1121-1135`); there is no `onKeyPress` or `NSEvent`
  monitor anywhere, and no menu bar.
- **The wash layer pattern and its draw order are fixed** (`ColumnView.swift:171-262`):
  decorations → note underlines → search wash → selection wash → cursor capsule → title
  blocks → glyphs. Per-line rounded rects come from `lineRects(of:)`, which already skips
  headings (`:411`). Tickets 21/22 are why this must be a wash layer and not a glyph repaint —
  `ColumnLineView`'s `==` deliberately ignores selection and notes for exactly this reason
  (`ColumnView.swift:495`).
- **The colour to lighten is `ReadingPalette.selectionHighlight`** (`ReadingView.swift:82-88`),
  amber hue 0.1056, opacity 0.3 dark / 0.6 light — already documented as *"quieter than the
  cursor so the two read as different intentions in the same amber language."*
- **Amber is now taken four times**: cursor (`:76-80`), selection (`:82-88`), note underline
  (`:92-96`), heading ignite (`ColumnView.swift:691-711`). Ticket 33's search wash broke hue
  deliberately (`SearchPalette.matchWash` is cool) *because* of this. A fifth amber layer is
  the central risk in this ticket.
- **Code words are whole source lines** held as one "word" (`ColumnLayout.swift:986-1001`), so
  a trailing `;` or `)` on a code line reads as sentence punctuation unless the walk is gated
  on `role != .code`. Heading words carry `plain: ""` (`SelectionText.swift:16-17`).
- **Backward jumping already works** two ways — `jump(toWord:)` click-to-scrub
  (`ReadingView.swift:864-881`, which notably does *not* pause) and `landCheckpoint`.

### Open decisions

1. **A fifth amber, or a different channel.** "A lighter shade of the selected colour" is the
   ask, and the risk is a page where cursor, sentence, selection and notes are four amber
   washes at four opacities. Options: lighten `selectionHighlight` and rely on the two never
   co-existing (decision 1 already suppresses the sentence wash under a selection); or give
   the paused sentence a different treatment entirely — a hairline under the sentence, a
   paper-tint rather than an amber tint. Whichever it is, the cursor capsule sits *above* the
   wash in the draw order and must stay legible on top of it.
2. **Where the sentence stops.** Clamp at paragraph start, or walk back through a paragraph
   boundary? A sentence cannot span a paragraph in practice, and a wash that leaks across a
   paragraph gap would look broken. Section and chapter starts likewise. Also: a heading is a
   hard stop, and the paragraph-final word case is where the shadowed `.sentenceEnd` bites —
   walking back from the *first* word of a paragraph must not find the previous paragraph's
   terminator.
3. **Whether the wash is computed or stored.** Re-running the pure classifier backwards from
   the cursor is O(sentence) and happens on pause, not per frame — almost certainly cheap
   enough. The alternative is a `sentenceStart` field baked into `LayoutWord` or a per-chapter
   sentence-range table computed in `ChapterLayoutEngine`. Measure before choosing: tickets
   21/22/33 all found the cheap obvious thing was fast enough, and ticket 33's index built in
   17ms over 99k words.
4. **Whether the jump also un-pauses.** Ticket 19's landings are always paused
   (`performCheckpointJump`), and that is right for Back. But "jump to the start of the
   sentence" is a restart gesture — the reader means to read it again. Land paused (consistent,
   needs a second Space) or land playing (one gesture, but a key that starts playback is a new
   thing)?
5. **What the first press does when the cursor is already at a sentence start.** Fall straight
   through to the checkpoint stack, or absorb the press? Falling through is right, and it means
   the tier is not "first press" but "first press *when there is a sentence to back into*" —
   which is also what makes the wash a truthful preview.
6. **Whether the wash survives the jump.** After landing at the sentence start, the reader is
   still paused, still in the same sentence — so the wash stays, unchanged. Confirm that reads
   as "nothing happened" rather than as feedback.
7. **Feedback on the tiered press.** Back currently flashes a quiet amber pulse
   (`flashCheckpointPulse`). Does a sentence-start press get the same pulse, a different one,
   or none — given the cursor visibly moves inside an already-washed region?
8. **Reduce Motion.** `reduceMotion` already nils the cursor animation at every jump site; the
   wash appearing should probably fade rather than pop, and must respect it.
9. **HOLD interaction.** At a section-end HOLD the cursor rests on the last word of the
   section, so the wash would light the final sentence — arguably exactly right, and it lands
   underneath the retention modal (ticket 09) or ticket 40's quiz. Decision 1 says suppress
   under a modal; confirm that the wash then appears when the modal closes without resuming.

Acceptance is the human: reading, hitting Space mid-sentence, seeing which sentence they are
in without having to find the cursor, pressing Left Arrow once to get back to its start, and
pressing Space to read it again — and separately, pressing Left Arrow twice from the same spot
and still landing on a real checkpoint.

Skills: `/frontend-design`, `/ios-taste`, `/ios-animations` (per the map's Notes).

Related: 19 (the checkpoint stack, the arrow keys, and the anti-tiering argument this reverses),
17 (the boundary HOLDs and the heading ignite treatment), 18 (`PacingBoundary`, the scorer
engine, `sentenceBonus`), 26 (the other sentence segmentation, and why its terminator set
differs), 21/22 (why this must be a wash layer), 08 (the selection wash being lightened), 33
(the precedent for breaking amber when a fourth intent needed a colour).

---

## Answer

Built and observed live on The Pragmatic Programmer (commits `528eb15`, `5157263`).

**The wash.** `ReadingPalette.pausedSentenceWash` — the faintest amber fill on the page, a
wash layer in `ColumnView` beneath notes, search, selection and the cursor capsule. It is
the fifth amber (open decision 1), and the reason a fifth is affordable is that it never
co-exists with the fourth: `pausedSentence` returns nil under a selection and under any
modal. A different channel (hairline, paper tint) was not needed once the fill went this
quiet — measured against the screenshots, the cursor capsule stays completely legible on
top of it, which was the stated risk.

**The rule is the state, not the key** (decision 1 as settled): playback not running +
cursor on a body word. Space, the pause button, a scroll-grab release, a boundary HOLD,
click-to-scrub, a search landing and a checkpoint landing all wash, because they are all
the same state. Observed: the wash was already up on the epigraph the moment the book
opened at its restored position, with nobody having pressed anything.

**The sentence primitive** is `ChapterLayout.sentenceRange(containing:)` — computed, not
stored (decision 3), because it only ever runs when playback *stops*. It walks
`pacing.boundary`, **not punctuation**, and that resolved the trap the ticket flagged in
open decision 2: the boundary class is already assigned by precedence, so `!= .none` stops
at a paragraph break even where the coarser class shadows the sentence class. A punctuation
re-scan gets exactly that case wrong — walking back from a paragraph's first word finds the
*previous* paragraph's full stop and washes across the gap. Neither of the two disagreeing
terminator sets was reused, and no third was added. `role != .body` excludes code lines
(whose trailing `;` is not punctuation) and ticket 39's citation words; headings have no
sentence. Capped at 120 words each way — an unterminated run (a flattened table) yields no
wash rather than a 200-word one.

**Left Arrow is tiered** (decision 2), and `canStepBack` now covers both tiers, so Back is
no longer dead-and-dimmed at the start of a session — which is when a reader is most likely
to try it. Tier one drops no checkpoint and fires no pulse (decision 7: the cursor sliding
inside an already-washed region is the feedback), lands **paused** (decision 4: consistent
with every other landing, and the reader's next press is Space), clears `heldBoundary`, and
falls straight through when the cursor is already at the start (decision 5) — which is what
makes the wash a truthful preview rather than a rule to remember.

### Verified live, and what wasn't

Driven by synthetic input against the real book, with screenshots as evidence:

- the wash covers exactly the epigraph sentence `Striving to better, oft we mar what's
  well.` and stops at its terminator; the amber cursor on `better,` reads clearly above it;
- one Left Arrow moved the cursor to `Striving` — tier one, confirmed *not* a checkpoint
  jump, because the Forward control stayed dimmed throughout (a checkpoint jump populates
  the forward trail);
- at the sentence start, Back correctly went dim: no sentence to back into, no checkpoints;
- the wash persists with the search panel open (paused, page lit) and vanishes when the
  cursor moves onto a heading.

**Not observed: pausing mid-sentence during live playback**, and tier two immediately after
tier one. Not because they failed — a second agent session was driving the same running app
throughout (its search field held focus, and `plainKeysActive` correctly refuses Space
while it does), so the play/pause sequence could not be driven cleanly. Same code path as
every other pause; still, the human's acceptance run is where it gets confirmed.

Open decisions 6, 8 and 9 are built as reasoned (wash survives the jump unchanged; fade
respects Reduce Motion via `ColumnView`'s only animation; a modal suppresses and the wash
returns on close) and are taste-pass observations, not code questions.

### Ticket-id collision, for the record

The concurrent session is committing its code-block HOLD work as "ticket 39", which is
already this map's *search result row* ticket. Per the map's rule the first-filed ticket
keeps the number; the latecomer renumbers on close.

Status: **closed** 2026-07-27 — built, wash and tier one verified live; the mid-playback
pause is pending the human's run.
