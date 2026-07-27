# Task: "Check me" takes too long to generate

Type: task (AFK)
Status: **closed** 2026-07-27 — the mandatory tool round trip removed; the effort/quota trades measured and declined
Blocked by: —

## Question

User report: the quick check-in's **Check me** — ticket 09's retention grade — takes too long
between the press and the verdict. Find out where the time goes and fix it.

## Answer

**The prompt was making Claude fetch, over a tool round trip, notes small enough to inline**
(`ContextAssembler.assemble`).

Ticket 07's context convention listed every wiki file and instructed *"Read the ones relevant
to the question — at minimum the current chapter's"*. That word **minimum** is the defect: it
made a tool call mandatory on every single grade. Measured against the real store, the same
grading call:

| shape | wall | turns | verdicts (n=4) |
|---|---|---|---|
| **as shipped** — sonnet@high, files listed + Read | 13.0 / 15.8 / 19.3 / 17.4s (med **16.6s**) | **6** | close ×3, nailed |
| chapter trio **inlined**, same model & effort | 10.2 / 10.7 / 7.5 / 9.8s (med **10.0s**) | 2 | close ×4 |

Four extra round trips, ~40% of the wait, to fetch **~1,100 words** — a chapter's
summary+glossary+key-ideas trio runs 11–330 words per facet on the largest real book. The
convention was written for a corpus that turned out to be tiny.

Inlining is **stronger** grounding, not a shortcut: the notes are guaranteed present rather
than optionally fetched. At `sonnet@medium` the model was observed **skipping the Read
entirely** (2 turns) and grading ungrounded — the mandatory-Read instruction was not actually
mandatory, so the old shape was buying latency without reliably buying grounding. Other
chapters stay on disk and Readable, because a question can legitimately reach past the current
chapter; Reading is now the exception rather than the common path.

### Three cheaper-looking levers, all measured and all declined

**Tier-swapping is not the lever — haiku is *slower* here.** `haiku@low` with the notes inlined
measured **18.3s**, worse than the shipped `sonnet@high`. Consistent with the metrics log,
where the `classification` lane (haiku@low, a ten-way icon pick) has a median of **38.9s**.
Ticket 30's "latency-first ⇒ haiku" assumption does not survive contact with this workload.

**Effort drop: real, but it buys speed with the grader's judgement.** Inlined at
`sonnet@low` the wait falls to a median **5.6s** — but on one answer that misses a third of the
section, `high` returned "close" 4/4 while `low` and `medium` both returned "nailed" 3/4.
`medium` is strictly dominated (same leniency as `low`, ~2s slower), so the cliff is between
`high` and everything below it, not a gradient. Declined by default: ticket 30 calls this lane
*"the one output with authority over the reader"*, and a grader that congratulates you on a
wrong answer has stopped being worth reading. Left as fog — it is a taste call the walkthrough
can make now that the free 40% is banked.

**Two-phase prewarm: the idea was sound and the arithmetic killed it.** The reader spends
20–60s *composing* an answer while the app does nothing, so the expensive comprehension can be
moved into that dead window: fire a session-persisted call at modal open that works out the
section's key idea and what a good answer must contain, then `--resume` it at *Check me*
carrying only the reader's words. Built and measured (`.scratch/tools/grade-prewarm.sh`) —
reader-felt wait drops to a median **7.5s**. It still loses:

- **~2.5s better than plain inlining, for double the quota.** Every check-in becomes two
  `sonnet@high` calls. A trivial `claude -p` round trip on this machine costs **3.4s** of fixed
  CLI overhead (still reading ~15K cached preamble tokens despite `--system-prompt`), and the
  two-phase shape pays that floor **twice** — which is most of why phase 2 can't get under ~5s.
- **A skipped check-in burns a whole call.** Skips store nothing (ticket 40's premise) and are
  common; the prep call would fire before the app knows whether the reader will answer. Firing
  it on first keystroke instead would fix that, and still leaves the quota doubling.
- The prep note also **drifted the verdicts** (2 nailed / 4 vs 0 / 4 inlined), so it is not
  even latency-for-quota at constant judgement.

Worth recording rather than re-deriving: the fixed per-call floor means *any* scheme that adds
a round trip to save model time starts 3.4s in the hole.

**Fast mode is not reachable.** The result JSON advertises `"fast_mode_state":"off"`, but CLI
2.1.212 exposes no `--speed`/`--fast` flag, and fast mode is Opus-4.8/4.7-only while ticket 30
deliberately excludes opus from the whitelist. Dead end, checked so nobody checks it again.

### Blast radius

The change is in `ContextAssembler`, which every LLM feature routes through, so Define/Explain,
the quiz and the subject pass all get the same shape. That is intended — the companion lane has
a reader staring at a spinner too — but it means the win is unmeasured outside grading, and the
companion lane has only 2 samples in the whole metrics log.

**Verified by typecheck only.** The measurements come from driving the real `claude` binary
against the real wiki store with the exact prompts the app builds, not from the running app —
so the numbers are trustworthy and the *wiring* is not yet observed live. The next real
check-in is the acceptance test.
