# Prototype: tell the reader when the wiki is still building

Type: **prototype** (HITL)
Status: open, unclaimed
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
