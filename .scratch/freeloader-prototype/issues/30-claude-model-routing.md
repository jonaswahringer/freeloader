# Model, effort & system prompt routing for Freeloader's Claude calls

Type: **grilling** (HITL) — the user has strong opinions here that differ from mine
Status: **closed** 2026-07-25 — resolved and implemented (execution per this map's override)
Blocked by: (none)

> Renumbered from 29 → 30 on close: a concurrent session filed
> [29-reading-modes-switcher](29-reading-modes-switcher.md) first and the map
> ruled the collision in its favour.

## Question

Every LLM call this app makes was given a model by reflex, one line at a time, as each
feature landed. Nobody ever decided the routing. There is no effort dial anywhere, no
pinned model IDs, and every call rides on top of Claude Code's *coding-agent* system
prompt because we append to it instead of replacing it.

Decide the routing policy — model, effort, and system prompt — per task, for a stack that
is Claude-CLI-on-subscription and a task mix that is not coding work.

The user's `/work-smart-not-hard` skill is the philosophy to inherit: right-size per task,
take the lower of two plausible settings, escalate on evidence not anticipation, never
exceed a curated whitelist. **Its tables do not transfer** — see "What doesn't carry over".

### What exists today

Six call sites, all `sonnet` except one, all effort-unset:

| Task | Site | Model today | Shape |
|---|---|---|---|
| Wiki generation | `WikiTuning.model` (`Claude/WikiGenerator.swift:40`), used at `:224-250` | `sonnet` | Background, **N calls per book** (11 chapters → 11 calls), ≤9000-word prompts, structured summary/glossary/key-ideas. The quota hog. |
| Define | `Discussion/DiscussionController.swift:106` | `sonnet` (default) | Interactive, modal open and waiting, 2–5 sentences |
| Explain | `Discussion/DiscussionController.swift:113` | `sonnet` (default) | Interactive, same |
| Thread follow-ups | same, via `--resume` | inherited | Latency-visible; model on a resumed session is an open question (below) |
| Retention grading | `Retention/RetentionController.swift:187-193` | `sonnet` explicit | One-shot judge, structured `{verdict, feedback}`, wiki-grounded |
| Cover subject | `Library/SubjectClassifier.swift:132` | `haiku` explicit | One-shot ten-way classification, once per book |

Defaults live in three places that can drift apart: `ClaudeRequest.model`
(`Claude/ClaudeService.swift:78`), `ClaudeService.ask(model:)` (`:148`), and `WikiTuning`.

Two related facts:

- `BookWiki.Manifest.model` (`Claude/BookWiki.swift:44`) **records the model a wiki was
  generated with** — so changing wiki routing raises a migration question: are existing
  wikis stale, or good enough?
- `ClaudeReply.costUSD` and `.durationMs` are already decoded (`ClaudeService.swift:58-59,
  267-269`) and **thrown away at every call site**. We have a free measurement hook and
  have never used it.

### The dials the CLI actually gives us

Verified against `claude --help` on this machine, 2026-07-25:

- `--model` — alias (`haiku`, `sonnet`, `opus`, `fable`) **or a pinned full name**
  (`claude-fable-5`). We pass aliases, which float with the CLI version — including the
  string we persist into the wiki manifest.
- `--effort <low|medium|high|xhigh|max>` — **exists, and we have never set it.** A whole
  axis of the work-smart-not-hard model is currently unused.
- `--system-prompt` replaces the default; `--append-system-prompt` (what we use,
  `ClaudeService.swift:167`) keeps the coding preamble underneath.
- `--fallback-model` — works with `--print`; resilience when the primary is overloaded.
- `--no-session-persistence` — the one-shot calls (subject, retention) write resumable
  sessions to disk that nothing ever resumes.
- `--safe-mode` / `--setting-sources` / `--disable-slash-commands` / `--tools` — bound what
  of the user's personal Claude Code config leaks into the app's calls.
- `--bare` is **unusable for us**: it forces `ANTHROPIC_API_KEY`/`apiKeyHelper` and never
  reads OAuth or the keychain, which is exactly the subscription auth ticket 03 built on.
- `--max-budget-usd` is API-key-only — no spend ceiling exists on the subscription path.

### What doesn't carry over from `/work-smart-not-hard`

The philosophy survives; the tables don't, on three axes:

1. **The whitelist.** That table routes across Cursor / OpenAI / xAI / Anthropic. Our stack
   is one binary and one subscription, so the whitelist collapses to Anthropic aliases plus
   the effort dial — but that also means the skill's *cost* column ($/1M tokens) is the
   wrong currency. On a subscription the real budget is **quota and wall-clock**, and the
   map already knows wiki generation spends it fastest.
2. **The lanes.** "Boring coding / spec'd implementation / backend refactor / frontend" maps
   onto nothing we do. Our lanes are something like: bulk extraction-and-summarisation
   (wiki), grounded short-form explanation (Define/Explain), judging a human's recall
   (retention), and cheap classification (subject) — and naming those lanes properly is
   half this ticket.
3. **Latency is a first-class term here, not a footnote.** A delegated coding task can take
   90s. A Define modal cannot: the reader has stopped reading and is watching a spinner.
   Wiki generation is the mirror image — nobody is watching, so it can be slow but must not
   be expensive.

### The system prompt problem

Every call currently does `--append-system-prompt <our role>`, so Claude Code's full
software-engineering preamble — tool documentation, coding conventions, environment info —
sits *above* `ContextAssembler.companionRole` (`Claude/ContextAssembler.swift:111-118`) on
every wiki, Define, and grading call. We are paying tokens for it and steering against it.

The cwd is the book's wiki directory under Application Support
(`ContextAssembler.swift:73`), which is outside any project, so no `CLAUDE.md` is picked up
from there — but user-scope settings, skills and hooks still apply, and none of them were
written with this app in mind.

So: what should the system prompt *be* when the task is "summarise chapter 7 of a book on
Postgres internals" rather than "edit this Swift file"? And how much of Claude Code do we
want underneath it — enough to keep `Read` working against the wiki files, and no more?

### What to decide

1. **The whitelist** for this app: which aliases, at which efforts, are allowed at all —
   and whether model IDs get pinned rather than floating on aliases.
2. **The lanes**: name the task types this app actually has, and the default (model, effort)
   for each. Six call sites, possibly fewer than six lanes.
3. **Where routing lives.** Today it's three scattered defaults. One table? A `ClaudeTask`
   enum the request is built from? Per-feature tunables like `WikiTuning`?
4. **System prompt**: replace or append; one role per lane or one shared preamble plus a
   role; and how much of the user's personal Claude Code config to shut out.
5. **Resumed threads** (`--resume`): does the follow-up model have to match the session's
   original, can a cheap first answer be escalated mid-thread, and what does the CLI
   actually do if you change `--model` on resume? This one may need a quick experiment
   rather than an opinion.
6. **Escalate on evidence — with what evidence?** `costUSD`/`durationMs` are free and
   discarded. The map's own precedent is strong here: ticket 22 was the first *measured*
   ticket and found the bottleneck was nowhere near where reasoning put it, and ticket 24's
   reasoned thresholds rejected 4 of 9 real covers before recalibration. Reasoned routing
   on this map has a poor track record. Decide whether this ticket locks routing by argument
   or by a cheap A/B over the three real books already imported.
7. **Migration**: existing wikis carry `manifest.model`. If wiki routing changes, do they
   regenerate, or does the manifest just record history?

### My prior — argue with it

Stated so the disagreement has something to bite on, not as a proposal:

- I would leave wiki generation on `sonnet` at low-to-medium effort and treat it as the one
  place quota actually matters, since it is O(chapters) per book.
- I would drop Define to `haiku` — 2–5 grounded sentences off an inlined excerpt — and keep
  Explain on `sonnet`, on the theory that Define is retrieval and Explain is synthesis.
- I would raise retention grading rather than lower it, because it is the only call whose
  output the reader is judged by, and a bad grade is more corrosive than a bad definition.
- I would replace the system prompt outright and keep only `Read`.

The user's read of `/work-smart-not-hard` differs and takes precedence; this list exists to
make the delta explicit in the first five minutes.

### Constraints

- Subscription auth only (ticket 03). No API key, no `--bare`, no `--max-budget-usd`.
- iPadOS has no Claude at all (`ClaudeService.availability` → `.unavailableOnPlatform`), so
  routing is a macOS-only concern and must not become a second reason iPad diverges.
- Structured output (`--json-schema`) is load-bearing for retention, subject and wiki. Any
  model/effort chosen must be verified to still produce valid structured output — the map
  has already seen one schema-valid junk generation (fog: "Wiki robustness & UX").
- Not this ticket: which model *we* use to develop Freeloader. That's about how we build,
  not what we build, and sits off this map.

## Resolution

Grilled 2026-07-25 (one round — the user then delegated the remaining calls),
implemented same day. The whole table lives in `Freeloader/Claude/ClaudeRouting.swift`;
`ClaudeRequest` now takes a `lane` and the three scattered defaults
(`ClaudeRequest.model`, `ask(model:)`, `WikiTuning.model`) are gone.

### The one decision the user made, and what it exposed

The user reframed the wiki lane: generation starts at import (already true),
the reader starts reading anyway, and Define/Explain must work mid-build. That
premise broke the ticket's "nobody is waiting on the wiki" assumption — and
surfaced a fact the ticket missed entirely: **one global `AsyncGate(capacity: 2)`
sits in front of every Claude call.** A Define tap could wait behind a wiki
chapter *and* a subject classification, both in flight at import time. Routing
therefore carries a fourth axis the ticket never listed: **gate priority**.

### 1. The whitelist

`haiku` and `sonnet` aliases only, at efforts low/medium/high. **`opus` is not
whitelisted** — no lane's stakes justify its quota draw on a subscription.
**Aliases deliberately float**, not pinned IDs: on a subscription binary we
don't control, pinning would fight the CLI's own upgrade cadence. The wiki
manifest now records a `routingTag` ("sonnet@medium") so floats are at least
visible in what a wiki was generated with.

### 2. The lanes (who is waiting × what a bad answer costs)

| Lane | Sites | Routing | Priority | Sessions |
|---|---|---|---|---|
| **wiki** | WikiGenerator | `sonnet@medium` | background | discarded |
| **companion** | Define, Explain, follow-ups | `haiku@low` | interactive | persisted (threads) |
| **judgement** | retention grading | `sonnet@high` | interactive | discarded |
| **classification** | cover subject | `haiku@low` | background | discarded |

- Define and Explain share a lane *by construction*: they share a `--resume`
  thread, so splitting them (the ticket's prior) makes the follow-up model
  ambiguous. The prior's Define→haiku instinct won instead at the lane level.
- Judgement is the only *raised* lane — raised via **effort, not model tier**,
  because it's the one output with authority over the reader.
- Wiki stays at `medium`, not `low`: the map's one schema-valid junk generation
  happened at default effort, so `low` is not yet a plausible setting.

### 3. Where routing lives

`ClaudeLane` enum in `ClaudeRouting.swift` — model, effort, priority, session
persistence, routingTag per lane. Call sites name a lane and nothing else.

### 4. System prompt: replace, and shut the door

- `--system-prompt` (replace) everywhere — Claude Code's coding preamble is
  gone from all six sites; each lane's existing role IS the system prompt.
- `--setting-sources project` — the user's personal skills/hooks/config no
  longer leak into app calls (`project` is empty under Application Support).
- `--no-session-persistence` on every non-companion lane — wiki/grading/subject
  sessions were unresumable dead weight on disk.
- `--exclude-dynamic-system-prompt-sections` investigated and dropped: ignored
  when `--system-prompt` is used.

### 5. Resumed threads

Solved by construction: companion is the only resuming lane and every call in a
thread passes the same lane flags, so the follow-up model always matches. Mid-
thread escalation is ruled out (would need per-thread routing state for a
speculative win).

### 6. Evidence (the discarded measurement hook, now kept)

New `ClaudeMetrics` actor appends `{ts, lane, routing, durationMs, costUSD,
error}` per call to `AppSupport/Freeloader/claude-metrics.jsonl` — the basis
for escalate-on-evidence. Live verification performed on this machine:

- flag matrix (replace-prompt + schema + effort + setting-sources +
  no-session-persistence, on both models): all accepted, structured output valid.
- `--effort` parses fine with haiku (the "effort may error on Haiku" worry was
  API-level lore; the CLI takes it).
- companion `haiku@low` end-to-end against a real book wiki: with a **vague**
  prompt it asked a clarifying question instead of Reading notes; with the
  faithful `ContextAssembler` shape (file inventory + inlined excerpt) it Read
  the notes across 4 turns and answered well (18s, $0.013). Lesson recorded:
  **the ContextAssembler prompt convention is load-bearing at low effort** —
  don't loosen it without re-testing haiku.

### 7. Migration

Existing wiki manifests record history; **no regeneration** — the wiki model
didn't change (sonnet), only its effort, and no quality complaint exists. New
manifests record the routing tag.

### Gate change (the surfaced fourth axis)

`AsyncGate` grew two priorities: interactive acquisitions may use both slots
and always outrank waiting background work; background lanes (wiki + subject)
are capped at **one slot between them**, so a reader's Define never waits
behind an import batch.

### Out of this ticket, filed elsewhere

- The user's ask for a "wiki still building" warning at Define/Explain time →
  new [ticket 31](31-wiki-incomplete-warning.md).
- Build note: full app build was not green at close — a concurrent session's
  in-flight ticket-27 work (`PreparationStage`). This change typechecks green
  against HEAD + these edits alone (verified via `swiftc -typecheck` on an
  overlaid snapshot).
