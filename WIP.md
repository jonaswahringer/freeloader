# Freeloader — WIP status

*Last updated 2026-07-24. SwiftUI multiplatform prototype (macOS 15+ first, iPadOS 18+ kept working), unsandboxed, bundle `com.wahringer.freeloader`. All four pillars — paced bionic reading, Claude wiki + Define/Explain, retention check-ins, anchored notes — are built. Wayfinder map: `.scratch/freeloader-prototype/map.md`.*

## Features

**Library & PDF import** — Minimal book list (SwiftData `@Query`), `.fileImporter` for text-based PDFs. PDFKit extraction → scanned/locked gate → header/footer strip + hyphenation repair → font-size heading heuristics → typed content blocks (`paragraph`, `bulletList`, `numberedList`, `box`, `quote`, `code`; `caption`/`table` are placeholders). Verified on real 99K–227K-word books in 3–7s. No OCR. The planned LLM chapter-structure pass is **not built** (heuristics only).

**Bionic paced reading** — Warm-paper dark-default page, serif bionic rendering (bold prefix, faded tail — still uniform length-based; ticket 15's frequency-weighted bolding is research-only). Infinite-scroll chapter column: `ChapterLayoutEngine` actor lays the whole chapter out once off-main; rendering is windowed to viewport ±700pt in 256pt bands, diffed per layout line (ticket 21). Amber pacing cursor sweeps word-by-word at weighted WPM via a composable scorer engine (`PacingEngine`; difficulty/grouping scorers ship off). Dock-style magnifier with push-apart. Teleprompter auto-centering with spring glide; scroll-grab releases and pauses, play re-captures. Click-to-scrub, position persistence.

**Structure-aware reading** — Headings are cursor-traversable stops with the amber "ignite" treatment (tap a title to ignite it too) and level-scaled wall-clock dwells; section/chapter ends HOLD until the reader nudges on. Content blocks render with dedicated chrome (box cards, quote rules, mono code panels — code is pause-then-skip in playback). Checkpoint stack (depth 5, session-only) for low-friction back/forward navigation via arrow keys. "Continue where you left off" resume modal.

**Define / Explain** — Drag-select words → pill menu → parchment modal with a Claude answer and follow-up thread (session-resumed); threads persist per book with a history popover. Reading position untouched on close.

**Notes** — Anchored to passages (chapter/section/word offsets, restart-safe), faint amber underlines, save-to-notes from thread answers, per-book list with cross-chapter jump-back. No LLM involved.

**Wiki (internal)** — Background per-chapter study notes (summary / glossary / key ideas markdown) generated on import + retroactive launch scan; feeds Define/Explain grounding and retention grading. No wiki UI by design.

**Retention check-ins** — At section/chapter-end HOLDs: skippable "Quick check-in" modal asks for the key idea in the reader's own words; Claude grades it (verdict `nailed`/`close`/`revisit` + 2–4 encouraging sentences); graded results persist per section, skips leave no trace. Gated on section length (≥80 words) and once-per-section by default.

**Storage** — SwiftData: `Book`, `Chapter`, `BookSection` (content blocks), `ReadingPosition`, `DiscussionThread`/`ThreadMessage`, `Note`, `RetentionResult` (all cascade off `Book`). Wiki lives on disk at `~/Library/Application Support/Freeloader/Wiki/<wikiID>/` (`manifest.json` + `chapters/NN-*.md`) and doubles as the Claude working directory. Local only — no iCloud.

**Platform split** — Reading, import, notes, checkpoints: both platforms. All LLM features are **macOS-only** (`ClaudeService` is `#if os(macOS)`); on iPad they degrade silently (wiki marked unavailable, Define/Explain and retention gated off). iPad LLM transport is an open design question on the map.

**Tunables** — `MagnifierTunables`, `PacingTunables`, `ReadingMotion`, `AutoScrollTunables` (`ColumnLayout.swift`), `ScrollWindowModel` statics (band quantum / window buffer), `CheckpointTunables`, `ResumeTunables`, `RetentionTunables`, `WikiTuning`.

**Test fixtures** — `TestPDFs/` holds four generated books (trade non-fiction, software manual, two-column journal preprint, and a labelled specimen sheet), covering headings at four tiers, footnotes, running heads with folios, code listings, tables, equations, vector diagrams and raster plates. They are produced by `Tools/PDFFixtures` (`swift run pdffixtures`) — deterministic, so a change in importer output is a change in the importer. See `TestPDFs/README.md`.

## Agent provider & models

One provider for everything: **Anthropic Claude, via the Claude Code CLI spawned headless** (`claude -p --output-format json --permission-mode dontAsk`), authenticated by the user's subscription Keychain login — no API key, no server. `ClaudeService` (singleton) finds the binary (UserDefaults `ClaudeBinaryPath` override, then Homebrew/local candidates), feeds prompts via stdin, enforces per-call timeouts with a watchdog kill, and caps concurrency at 2 lanes (one reserved for background wiki, one interactive). `ContextAssembler` is the shared grounding convention: cwd = the book's wiki dir, wiki files listed for the model to `Read`, ±350-word excerpt inline.

| Caller | Model | Fires | Output | Session | Turns/tools | Voice |
|---|---|---|---|---|---|---|
| Wiki generation (`WikiGenerator`) | `sonnet` | Background: on import + launch scan, serial, retry-once per chapter | Structured JSON (`{summary, glossary, keyIdeas}`) | one-shot | 8 turns, no tools, 600s | Precise, faithful study-notes writer |
| Define/Explain (`DiscussionController`) | `sonnet` | User action (selection pill, follow-ups) | Plain text | `--resume` threaded; stale-session re-send fallback | 12 turns, `Read`, 300s | `companionRole` — calm, concise reading companion |
| Retention grading (`RetentionController`) | `sonnet` | User submits at a boundary check-in | Structured JSON (`{verdict, feedback}`) | one-shot | 12 turns, `Read`, 300s | `graderRole` — encouraging, never scolds |
| Import structure detection | — | **Not implemented** (deferred; heuristics only) | — | — | — | — |

Cost/safety controls: `dontAsk` + read-only tools, turn caps, timeouts, the 2-lane gate, `isAvailable` checks before any feature offers an LLM action, and wiki prompts bounded to ~9K words. Every reply surfaces `total_cost_usd`/duration from the CLI JSON.

## Known gaps / next

Manual-scroll fix (ticket 21) is reasoned, not yet Instruments-measured — the current taste pass is its acceptance test. Remaining fog on the map: iPad LLM strategy, wiki robustness/UX (junk-generation guard, "notes ready" moment, force-regenerate, LLM structure pass), streaming in the discussion modal, pacing calibration (~10% under nominal WPM), App Sandbox vs CLI spawning for distribution, iCloud sync, figures/tables lost in reflow, library polish. Out of scope for this effort: wiki UI, OCR, API-key/server backends.
