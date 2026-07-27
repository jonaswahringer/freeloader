# Prototype: the voluntary quiz after the check-in

Type: prototype (HITL)
Status: **closed** 2026-07-27 — built; generation, scoring and persistence verified live
Blocked by: — (09 closed)

## Question

The user (2026-07-26): *"Add a voluntary quiz after the 'Retention' question, that is
generated when the action is made; we allow re-generation of different question sets (3
questions each, with multi-select) up to 4 times."*

Today the retention check-in is the whole of the testing pillar: one open question, one
graded answer, one kind paragraph back (ticket 09). It asks for **free recall**, which is
the right hard thing — and it is also the thing a distracted reader is most likely to
skip. A skip currently leaves *no trace at all* (`RetentionController.swift:15-18`,
`:129-132`): nothing stored, nothing learned, the section simply asks again next time.

The quiz is the second gear: recognition instead of recall, three questions instead of a
blank field, voluntary either way.

### Settled with the user (grilling, 2026-07-26)

1. **Graded locally; generation ships the answer key.** One `sonnet` call per set returns the
   3 questions, their options, which options are correct, and a one-line explanation each.
   The app scores the picks itself. Instant feedback, partial credit on a multi-select is
   plain arithmetic, a regeneration costs exactly one call, and there is no second thing that
   can time out. The key living in the app is fine — nothing here is an exam. (Rejected: a
   second grading round-trip mirroring retention, which doubles latency per attempt; and a
   local score plus a Claude wrap-up remark.)
2. **Multi-select means a question may have more than one correct option**, and the reader
   picks all they think apply.
3. **Four regenerations after the first set — five sets maximum — and the budget is
   persisted per section, forever.** So "I have seen four sets on this section" survives
   relaunch, and a re-take opened later draws on the remaining count. This is simultaneously
   the honest cost guard on `sonnet` calls. (Rejected: per-sitting, where the cap does no
   work across a re-read; and a per-book session budget.)
4. **Two entry points, not one: after a graded answer AND on skip.** "Quiz me" appears in the
   retention **feedback** phase beside "Keep Reading", *and* beside "Not now" in the
   **composing** phase. The reason for the second one is the reader who freezes at an open
   question — recognition is a door that free recall closes, and a skip today produces
   literally nothing. **The stated risk, which the taste pass has to answer:** the easy path
   now sits one click from the hard path at the same beat, so the quiz may cannibalise
   retention entirely. If the walkthrough shows the reader always taking the quiz and never
   writing an answer, the skip-phase entry is the thing to pull, not the quiz.

### What the codebase already decides for you

Facts, not open questions:

- **The trigger and the pause already exist.** Retention presents on the `boundaryReached`
  seam (`ReadingView.swift:805-808`) and **owns the pause**: `heldBoundary` stays set
  underneath and the modal must never mutate `heldBoundary`, `cursor` or scroll
  (stated invariant, `ReadingView.swift:1930-1933`). A quiz living inside the same modal
  inherits this for free; a quiz presented as a *second* overlay after the first closes does
  not, and would be a second interruption at one beat.
- **`RetentionController.Phase` is already a four-phase state machine** (composing / grading
  / feedback / failed) switched with `.smooth(0.25)` (`RetentionModal.swift:38-91`). The quiz
  is more phases on that machine, not a new modal — unless decision 3 below says otherwise.
- **The structured-output recipe is established.** `ClaudeService.ask(..., lane: .judgement,
  jsonSchema:, maxTurns:)` with `--json-schema` and `decodeStructured`
  (`RetentionController.swift:195-203`). Lane `.judgement` is `sonnet` / effort `high` /
  priority `.interactive` (`ClaudeRouting.swift:40,52,62`) and does **not** persist a session
  (`:69`) — right for generation, which needs no thread.
- **Grounding is a solved convention.** `ContextAssembler.assemble` with a `role:` override
  (`ContextAssembler.swift:50-58`) plus a ±350-word excerpt centred on the section midpoint
  (`ReadingView.swift:1986`) and the wiki files listed as `Read`-able inventory. Retention is
  deliberately **not** gated on `BookWiki.isChapterComplete` (`ReadingView.swift:1978-1981`)
  — the grader judges against whatever grounding exists. A generator should decide the same
  way or state why not.
- **`plainKeysActive` must cover the quiz** (`ReadingView.swift:1121-1135`) or Space and the
  arrow keys will fight the reader's picks. `retention == nil` is one of the four terms in
  `modalsClosed`.
- **The concurrency gate is 2 lanes** and `isAvailable` gates every LLM affordance, so on
  iPad the quiz must not offer itself at all — the same rule that already stops retention
  from asking a question it could not grade (`ReadingView.swift:1963`).
- **Retention's storage is minimal on purpose**: `RetentionResult` keeps `createdAt`,
  `chapterIndex`, `sectionIndex`, the verbatim `answer`, `verdict`, `feedback`
  (`Models.swift:191-221`), stored **only** on a successful grade. It does not store the
  question (a static template, `RetentionController.gradingQuestion`), the `isChapterEnd`
  flag, or the wiki-readiness snapshot — so grounding provenance is already lost today.
- **Nothing in the app has ever displayed a past retention result.** `grep retentionResults`
  hits two lines: the cascade and the once-per-section gate (`ReadingView.swift:1970`).

### Open decisions

1. **The generation prompt, and what makes a question worth asking.** Three questions over a
   ~700-word excerpt, from a model that can also read the chapter's wiki. The failure mode
   is not wrong answers, it is *trivial* ones — "what was the chapter about?" with one
   plausible option. A rubric in the role prompt (test the idea, not the wording; distractors
   must be plausible; at least one question with two correct options) is the lever, and it is
   the part of this ticket most likely to need two attempts. Also: what stops set 4 from
   re-asking set 1's questions? Sending the previous sets back in the prompt is the obvious
   answer and costs prompt size.
2. **What the reader sees while scoring, and per-question vs at-the-end feedback.** Local
   scoring is instantaneous, so there is no honest thinking pulse. Reveal each question as
   it is answered, or submit all three and reveal together? Revealing per question lets the
   first answer teach the second; revealing at the end keeps it one act.
3. **Where the quiz lives — more phases, or its own card.** Three questions with options do
   not fit the retention card's 460pt width and 2–6 line field
   (`RetentionModal.swift:38-91`, `:112-126`) without becoming a scroll. A taller card, a
   phase that swaps the card's size, or a separate quiz surface that takes over the same
   overlay slot. Whichever it is, it must not break the held-boundary invariant.
4. **How partial credit reads.** "2 of 3 options" on a multi-select is arithmetic, but the
   *tone* is the whole product here — ticket 09's verdict labels are "Nailed it" / "Mostly
   there" / "Worth a look back", and `.revisit` deliberately renders in faded ink rather than
   red (`RetentionModal.swift:218-262`). A score out of 3, or the same three-verdict
   language? A percentage would be the wrong voice.
5. **What `QuizAttempt` stores.** Per decision 3 of ticket 41's model split, this is a new
   `@Model` cascading off `Book`. It has to carry enough for the sidebar to redisplay the
   whole thing later — questions, options, the key, the reader's picks, the score, the set
   ordinal — and enough for the budget to be authoritative. Whether the set is stored as
   structured relationships or one JSON blob is a real choice: `ContentBlock` is precedent
   for a Codable payload inside a model, and it survived ticket 20's migration.
6. **Whether an abandoned quiz counts.** The reader generates set 2, reads one question and
   closes the modal. Did that spend one of five? Retention's rule is that only completed work
   is stored; a budget that only decrements on completion is gameable, one that decrements on
   generation is honest about the call that was actually made. (The call was made — lean
   honest.)
7. **The 80-word gate, inherited or not.** Retention will not ask below
   `RetentionTunables.minSectionWords = 80`, so the quiz never gets offered there either,
   because both entry points are inside the retention modal. That is a consequence, not a
   decision — but it means the sections retention shuts out have no testing at all. Note it;
   do not fix it here.
8. **Re-takes.** A section retention has already graded never prompts again
   (`promptOncePerSection`), so the only route back to a quiz is ticket 41's sidebar entry.
   That makes the sidebar the re-take surface — decide whether a re-take can also spend
   budget, and what an already-answered set looks like on re-open (the picks, greyed?).

Acceptance is the human at a real section end: skipping the written answer, taking a quiz
instead, getting three questions that are actually about the section, regenerating once to
see a genuinely different set, and being able to say whether they would ever write the
free-recall answer again.

Skills: `/frontend-design`, `/ios-taste` (per the map's Notes).

Related: 09 (the modal, the gates, the grading recipe, the held-boundary invariant), 07
(`ClaudeService`, the wiki grounding), 41 (which shows the result afterwards, and is blocked
on `QuizAttempt` existing), 17 (the boundary HOLD this all hangs from).
Collision watch: `Models.swift`, `RetentionModal.swift` and `ReadingView.swift` are all
shared with ticket 41 — do not run these two in parallel.

---

## Answer

Built and observed live on The Pragmatic Programmer (commits `27f48a3` — the model, swept
into a concurrent session's commit — and `889908d`).

### What was decided, against the open questions

1. **The generation prompt.** `QuizController.quizMasterRole` spends almost all of itself on
   what makes a *distractor* worth reading, because the failure mode here was never a wrong
   answer, it was a trivial one: test the idea and never the wording; every distractor must
   be plausible to someone who read the section quickly and half-followed it (a common
   misreading, an adjacent idea, a claim the section argues against); at least one question
   per set must have **two** correct options so elimination stops working; the explanation
   says *why*, not what. Repeats are prevented by sending back the **stems only** of every
   set already generated for the section — whole sets would grow the prompt by a set each
   time for no extra signal.
2. **Reveal all at once, one act.** Per-question reveal would let the first answer teach the
   second and would make the card jump under the cursor mid-set.
3. **More card, not another card.** The quiz takes over the retention modal and widens it
   460 → 560. This is the held-boundary invariant, not a layout taste: retention is presented
   on the `boundaryReached` seam and owns the pause with `heldBoundary` set underneath, so a
   quiz inside it inherits that for free, and `plainKeysActive` already stands down because
   `retention != nil`. A second overlay after the first closed would be a second interruption
   at one beat and would have to re-derive the pause itself.
4. **Ticket 09's three verdicts, never a number.** ≥ all credit "Nailed it", ≥ half "Mostly
   there", else "Worth a look back". No percentage, no "2 of 3" — the reading surface has
   never shown anyone a score, and taking the easy door must not come back in a colder voice.
   A wrong pick is marked in faded ink, never red, matching `.revisit`'s refusal to
   colour-code shame. Partial credit is `(hits − wrong picks) / correct`, floored at zero, so
   selecting everything scores 0 rather than 100%.
5. **One `@Model`, one JSON blob** (`ContentBlock` is the precedent): questions, options, key
   and explanations in `payload`, the reader's picks and score alongside. Enough for ticket
   41 to redisplay the whole attempt.
6. **The budget decrements on GENERATION** — the honest reading, since that is when the call
   was made. The `QuizAttempt` row *is* the budget: `QuizTunables.maxSetsPerSection = 5`
   counts rows for a (chapter, section), so the cap survives relaunch and a re-read months
   later, and it cannot drift from what was actually spent. A reader who generates a set and
   closes the card has spent one of five.
7. **The 80-word gate is inherited**, as the ticket predicted: both entry points are inside
   the retention modal, so sections below `minSectionWords` still get no testing of any kind.
   Noted, not fixed here.
8. **Re-takes stay with ticket 41** — `promptOncePerSection` means a boundary never asks
   twice, so the sidebar remains the only route back in.

### Verified live

The whole path ran against the real book, and a real human took the quiz mid-verification
(the picks in the store are not the agent's):

- **The schema migrated cleanly.** `ZQUIZATTEMPT` exists; 1 book / 237 sections intact, no
  `VersionedSchema` needed — same result ticket 30's optional attribute got.
- **Both entry points render**: "Quiz me" sits beside "Not now" at the blank field and beside
  "Stay here" after a grade, quiet in both places so the written answer stays primary.
- **The generated set is good**, which was the part most likely to need two attempts and did
  not: *"The text says the frog's situation is different from the Broken Window Theory
  discussed earlier. What is that difference?"* with four distractors that all require having
  understood the section, and one question carrying **two** correct options exactly as the
  rubric demands.
- **The scoring is right, checked against the store rather than the screen**: picks
  `[[0],[1],[0]]` against keys `[0]`, `[0,1]`, `[0]` stored a score of `0.8333` — precisely
  `(1 + 0.5 + 1)/3`, the half being one of two correct options found on the multi-select —
  and the card read **MOSTLY THERE**, the `.close` verdict for that band.
- **`SET 1 OF 5`** rides in the header, the explanations reveal under each question on
  scoring, and "Different questions" appears with budget left.

**Not verified: a second generation, and the five-set cap.** The click landed after a human
took the app back (a Define/Explain modal opened over it). The regeneration path is the same
function as the first call — the only untested parts are the stem-avoidance paragraph and the
ordinal increment.

### The risk this ticket names is now real and unmeasured

The easy path sits one click from the hard path at the same beat. Nothing here can tell us
whether the quiz cannibalises free recall — only the walkthrough can, and if it shows the
reader never writing an answer again, **the thing to pull is the composing-phase entry, not
the quiz.**

Status: **closed** 2026-07-27 — built and verified live except regeneration; the
cannibalisation question is the human's to answer.
