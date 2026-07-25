# Prototype: tell the reader when the wiki is still building

Type: **prototype** (HITL)
Status: **closed** — done pending taste pass (2026-07-26)
Blocked by: (none)

## Question

Surfaced by the user while resolving [ticket 30](30-claude-model-routing.md):
wiki generation starts at import and the reader is allowed to read immediately —
but if they invoke Define/Explain (or hit a retention check-in) while the book's
wiki is incomplete, the answer is grounded in whatever chapters happen to be
done, and nothing tells them so.

The user's ask, verbatim in spirit: "a tooltip/warning-modal or something to
inform that the wiki is not fully built, and responses might be worse than
expected."

Decide and build the affordance:

- **Where** it appears — on the Define/Explain pill, inside the answer modal,
  on the retention check-in, or all three. The library already shows build
  progress (the amber ring, ticket 07); this is about the *reading* surface.
- **What register** — a whisper (caption line in the modal: "notes for this
  book are still being written — answers may be thinner") fits the app's
  failures-whisper language better than a blocking modal.
- **When it stops** — per-book, once the wiki completes; and whether the
  current chapter being done is enough to silence it even if later chapters
  aren't (Define/Explain grounds mostly in the current chapter's notes).
- Plumbing exists: `WikiGenerator.progress(for:)` already exposes
  completed/total per book on the main actor.

Related fog: "Wiki robustness & UX" (plausibility guard, force-regenerate) —
this ticket deliberately takes only the awareness affordance, not wiki health.

## Resolution (2026-07-26)

One caption line, `WikiReadinessCaption` in `Freeloader/Claude/WikiReadiness.swift`,
shown in exactly two places. Six decisions, in the order they were taken:

1. **Book-level, not chapter-level.** The tempting answer was to whisper only when
   the *current* chapter's notes are missing — `BookWiki.isChapterComplete` already
   exists, and `ContextAssembler` tells Claude to read "at minimum the current
   chapter's". The user overruled it with the better reason: **later chapters give
   context on earlier ones**, so an answer about chapter 2 genuinely is thinner while
   chapter 9 is unwritten. The condition is `completed < total` for the whole book.
   Cost accepted: it's true for minutes after every import, so register carries the
   weight.
2. **Modals only** — Define/Explain panel header, retention verdict. Rejected: the
   `SelectionMenu` pill (a selection-transient the reader hits constantly, and Note
   has nothing to do with the wiki) and an ambient page marker (permanent furniture
   answering an unasked question, and it would compete with ticket 28's preparation
   signal for the same slot). The reader can't act on the knowledge before asking —
   the answer is seconds away either way.
3. **Quantified and frozen.** "12 of 31 chapters" is the only part that says *how
   much* to discount the answer (30/31 → trust it; 2/31 → excerpt-only), and chapters
   are an honest unit (ticket 24's precedent against fake-precision percentages).
   Frozen at panel-open / grade-request because the caption describes **this answer's
   grounding**, not the world a minute later — and `WikiGenerator.progress` is
   `@Observable`, so an unfrozen count would tick upward beside prose the reader is
   reading.
4. **No suppression, ever.** Not once-per-book-per-session, not persisted. The caption
   is a property of each answer, not a notification; hiding it on the fifth Define
   would make that answer look better-grounded than it is. If five repeats annoy, the
   line is too loud — fix the type, not the frequency.
5. **Two registers.** `.generating` → "still being written", which implies *ask again
   later and it improves*. `.failed` → "some couldn't be written; a restart will
   retry", because that implication is a lie once the build has stalled. One string
   can't be honest about both. `.unavailable` says **nothing**: Claude being
   unreachable fails the ask outright and both modals' own failure views speak — a
   note about notes under a bigger failure is noise.
6. **Retention: with the verdict, not the question.** Compose-time is where the reader
   should be recalling, and a caveat there is just an excuse to skip; the verdict is
   where an undeserved "revisit" lands. Snapshot is taken in
   `RetentionController.grade` (a retry re-snapshots — it's genuinely a second
   grading). Copy differs from the answer case: "Graded against incomplete notes".

Explicitly **not** done: no retry/force-regenerate affordance (wiki health, still fog),
and check-ins are *not* suppressed while the wiki is incomplete — ticket 09 already
decided grading isn't gated on wiki completeness, and changing that is behaviour, not
awareness.

Files: new `Freeloader/Claude/WikiReadiness.swift` (snapshot + caption);
`DiscussionModal` (header slot, above the hairline, so a follow-up thread doesn't
repeat it per answer); `RetentionController` (+`wikiReadiness`) and `RetentionModal`
(under the feedback text).

**Verification: build-verified only** (`xcodebuild -destination platform=macOS`,
BUILD SUCCEEDED — the tree also carried ticket 25's uncommitted work and is green).
Not observed live: the app was already running from `/Applications` and a second
instance would have shared one SwiftData store, and staging the condition means
resuming wiki generation on a real book (quota). The real store *does* hold three
incomplete wikis (`661922C6` at 1 chapter, two empty), so the next launch will
exercise this on its own — first taste pass is the acceptance test.
