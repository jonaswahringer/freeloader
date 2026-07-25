# Model, effort & system prompt routing for Freeloader's Claude calls

Type: **grilling** (HITL) — the user has strong opinions here that differ from mine
Status: open, unclaimed
Blocked by: (none)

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

_(pending)_
