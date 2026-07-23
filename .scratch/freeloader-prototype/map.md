# Wayfinder map: Freeloader prototype

Label: wayfinder:map

## Destination

A working prototype of **Freeloader** — a SwiftUI multiplatform (macOS-first, iPadOS-compatible) reading & learning app — proving all four pillars end-to-end on macOS: bionic paced reading of imported PDFs, Claude-powered wiki/define/explain, retention testing, and anchored notes.

## Notes

- **Execution override:** the destination is a working prototype, so this map *carries execution* — tickets build the thing, not just decide it.
- Domain: ADHD-friendly reading/learning tool ("An ADHD-Reader and Learning Tool for GEN-Z hyperactivists", see README).
- Skills to consult per ticket: `/prototype`, `/frontend-design`, `/ios-taste`, `/ios-animations` for UI tickets; `/grilling` + `/domain-modeling` when a decision resurfaces; `/research` for research tickets.
- Tracker: local markdown (this directory). Tickets in `issues/NN-<slug>.md`; `Blocked by:` lines are the dependency edges; frontier = open, unblocked, unclaimed, lowest number first.
- Dev environment: user's Mac, Xcode; Claude CLI available and authenticated via subscription.

## Decisions so far

- Destination is a **working prototype**, full-featured: core reading + PDF import + Define/Explain/LLM wiki + retention & notes (grilling, 2026-07-22).
- **Platform:** SwiftUI multiplatform, macOS-first; iPad layouts kept working along the way.
- **LLM backend:** Claude Code CLI headless (`claude -p`) on macOS via user's subscription; no API key, no server. iPad LLM deferred (fog).
- **Reading mode:** full bionic column (bold prefixes) with a highlight cursor sweeping word-by-word at the user's WPM on a continuous infinite-scroll surface with teleprompter auto-centering (tickets 13/14); pacing guides, doesn't force. *(Uniform prefix-bolding will be replaced per ticket 15's research — frequency-weighted bold length — in a future prototype ticket.)*
- **PDF import:** text-based PDFs via PDFKit, reflowed into our renderer; chapter/section detection heuristic + LLM assist. No OCR.
- **Wiki:** internal context only — background analysis writes per-chapter summaries/glossary/key ideas as markdown files feeding Define/Explain and retention grading. No wiki UI.
- **Define/Explain UX:** modal over the reading view; expandable follow-up thread inside the modal; threads saved to history; back/close returns to exact reading position.
- **Retention:** prompt at section/chapter boundaries when the cursor crosses them; skippable; Claude grades against the wiki.
- **Notes:** anchored to selected passages ('Note' beside Define/Explain), save-to-notes from threads, per-book notes list with jump-back.
- **Storage:** SwiftData for books/positions/threads/notes; wiki as markdown files per book. Local only.
- [Scaffold the Freeloader Xcode project](issues/01-scaffold-xcode-project.md) — done: multiplatform target (bundle id `com.wahringer.freeloader`, macOS 15+/iPadOS 18+, unsandboxed for CLI spawning), SwiftData stub models, builds & launches on macOS and iPad simulator.
- [Research: PDF text extraction & structure detection](issues/02-pdf-extraction-research.md) — PDFKit extraction is fast & ordered; no outline metadata in real books, so structure = font-size heuristics + one LLM pass over printed TOC; strip repeating headers/footers, repair hyphenation; scanned PDFs gated out. Pipeline in [assets/pdf-extraction-research.md](assets/pdf-extraction-research.md).
- [Prototype: bionic reading view (static)](issues/04-bionic-reading-view-prototype.md) — approved: dark-by-default warm-paper page (amber seed 38°), serif bionic rendering (bold prefix full ink / tail 62%), extra-wide word gaps (kern 0.28×size), 25pt default with animated resize, amber cursor-highlight language. View code in `Freeloader/Reading/ReadingView.swift`.
- [Research: invoking the Claude CLI headless from a macOS app](issues/03-claude-cli-integration-research.md) — verified: `claude -p --output-format json` works on subscription auth from GUI-spawned processes (Keychain-based; must locate binary explicitly); threads via `--resume` session ids (cwd-scoped); constrain with `dontAsk` + `--allowedTools Read`, `--max-turns ≥ 8`. ClaudeService design in [assets/claude-cli-research.md](assets/claude-cli-research.md).

- [PDF import pipeline & minimal library](issues/06-pdf-import-pipeline.md) — done: PDFKit pipeline (gate → furniture strip → reflow → heading heuristics) into Book/Chapter/BookSection, minimal library with file importer, reading view wired to real chapters. Verified on 3 real books (99K–227K words, 3–7s); LLM structure pass deferred to ticket 07; heuristics-only limitations recorded in the ticket.
- [Task: reading-view performance](issues/12-reading-view-performance.md) — done: bionic text builds off-main in a ChapterBuilder actor (LRU cache + adjacent-chapter prefetch); chapter switches instant, animated font-size re-layout removed (commit cc1edcf).
- [Prototype: WPM cursor & page-turn animations](issues/05-wpm-cursor-and-page-animations.md) — done: fully paginated reading (Paginator actor, CoreText-measured word frames), amber pacing cursor with weighted WPM timing, Dock-style magnification (scale-only + push-apart so words never overlap), play/pause, auto page-turns, click-to-scrub, position persistence. All feel parameters tunable (MagnifierTunables/PacingTunables/ReadingMotion); awaiting user taste pass (commits 1ac197c, 01c9fce).
- [ClaudeService & background wiki generation](issues/07-claudeservice-and-wiki-generation.md) — done: headless `claude -p` transport with --resume threading and structured output; wiki at `AppSupport/Freeloader/Wiki/<wikiID>/` (manifest + per-chapter summary/glossary/key-ideas md); ContextAssembler is the context-assembly convention all LLM features use; live-verified on this machine incl. first spawn from the .app bundle (commit b70022d).
- [Prototype: Define/Explain modal & threads](issues/08-define-explain-modal-threads.md) — done: word-frame drag selection → Define/Explain pill → parchment modal with follow-up thread (--resume sessions), threads in SwiftData with per-book history popover, cursor/page untouched on close (commit 235ba5e).
- [Notes: anchored passages & save-from-thread](issues/10-notes-feature.md) — done: Note action + compose card, restart-safe anchors (chapter/section/word), faint amber underlines, save-to-notes on thread answers, per-book notes popover with cross-chapter jump-back (commit fe5d4dd).
- [Prototype: infinite scroll instead of page turns](issues/13-infinite-scroll-reading.md) — done pending taste pass: chapter-as-one-column scroll with inline next-chapter seam (chapter scoping keeps every anchor/cache intact); `ChapterLayoutEngine` actor lays the whole chapter out once (viewport-independent), `ColumnView` windows rendering to viewport ± ~700pt with 256pt scroll bands; position stays `chapterIndex + wordIndex` (schema unchanged, scroll offset never persisted). Cursor/magnifier/scrub/selection/notes migrated; interim keep-in-view nudge until ticket 14; left/right arrows retired (left freed for ticket 19). Watch: scroll restore on chapter open, iPad drag-vs-pan arbitration (commit 842fbe4).
- [Prototype: auto-scroll keeping the cursor centered](issues/14-auto-scroll-centered-cursor.md) — done pending taste pass: per-line glide with a velocity-preserving smooth spring (blends into continuous teleprompter drift at 600 WPM, calm settles at low WPM); chapter top/end ramps fall out of clamping the scroll target, no state machine; manual scroll grab releases centering and pauses, play re-captures; Reduce Motion → instant per-line jumps; `AutoScrollTunables` (focus fraction, glide spring, minStep). Watch: `.interacting` scroll-phase detection untested on real trackpad/iPad pan (commit 3f238ce).
- [Research: smarter bionic emphasis](issues/15-smarter-bionic-emphasis.md) — done: recommend frequency-weighted bold length (bundled SUBTLEX-derived Zipf table) as the core mechanism — word frequency is the best-replicated predictor of fixation cost; function-word discount folds into the frequency curve with a small bold floor (no separate toggle); syllable-aware boundary snapping via the system hyphenation API as a cheap additive legibility win; sentence-level salience deferred past v1. Defines the shared per-word `WordFeatures` store (zipf, function-word flag, syllables, length) that ticket 18's pacing engine consumes too. Full comparison in [assets/bionic-emphasis-research.md](assets/bionic-emphasis-research.md).
- [Final walkthrough](issues/11-prototype-walkthrough.md) — **prepared, awaiting the user**: both platforms build & launch verified, live wiki generation observed, full loop code-audited; morning guide at [assets/walkthrough-2026-07-23.md](assets/walkthrough-2026-07-23.md). Not resolved: retention (ticket 09) is the last unbuilt pillar, so the destination isn't reached yet.

## Open reading-experience tickets (added 2026-07-23)

Reading-flow refinements after the first walkthrough; all sit on the infinite-scroll rework (ticket 13) that redefines the cursor/position model, so they're blocked on it.

- [Prototype: highlight headings and pause on structural boundaries](issues/17-heading-pause-highlight.md) — open, blocked by 13. Cursor treats headings as first-class stops: highlight the whole heading and dwell a configurable second-or-few before flowing into the body. Broadened 2026-07-23 on user evidence (600 WPM blows through boundaries with no room to think): end of section/chapter auto-stops (or waits much longer, tunable — default hold) before the next section begins. Boundary classes are ones the pacing engine (18) weights — including a "hold" behavior; a heading is also a natural checkpoint (19); coordinate with retention prompts (09) firing at the same boundaries.
- [Prototype: dynamically configurable per-word pacing engine](issues/18-configurable-pacing-engine.md) — done pending taste pass: composable scorer list (`PacingContribution { addedWeight, multiplier, hold }`; sum → product → clamp, holds OR'd) chosen over a dot-product precisely so structural classes can express HOLD; default profile reproduces ticket 05's curve exactly (Difficulty/Structural scorers ship off). Shared `WordFeatureStore` per ticket 15 (Zipf from an embedded ~6k Norvig-derived table — recorded gap vs full 30–50k resource; hyphenation-API syllables; ~200-word function-word set), computed off-main. HOLD wired end-to-end: `PacingBoundary` on every word (`.heading` reserved), playback pauses on a holding word, next play advances past. Grouping implemented timing-only (frames intact for magnifier/scrub) but disabled pending taste (commit 80bffa6).
- [Prototype: preserve & render content structure](issues/20-content-structure-layout.md) — **extraction half done** (commit 62e8664, merged 310f741); rendering + per-block pacing now unblocked by 13's landing, in the wave-2 queue. `BookSection.blocks: [ContentBlock]` (paragraph/bulletList/numberedList/box/quote/code + caption/table placeholders), `text` now computed by flattening so existing consumers are untouched; verified on all 3 real books — key finding: PDFKit font substitution loses mono/italic names on some books (Pragmatic Programmer), so code detection has a size+punctuation fallback and quote detection only fires where italic metadata survives. Misfires cosmetic (DDIA footnotes tagged box); re-import required (new stored property, unversioned schema — dev store may need deleting).
- [Prototype: checkpoint system for low-friction back-navigation](issues/19-checkpoint-back-navigation.md) — open, blocked by 13. Auto-drop checkpoints at paragraph/section/chapter boundaries and pause points; left-arrow/Back jumps to the last checkpoint and repeated presses walk back 3–5, killing the friction of clicking a specific word to resume. Related to resume (16) and headings-as-anchors (17).

## Not yet specified

- iPad LLM strategy — sharpened by ticket 07: `ClaudeService.ask(question, context:, resume:)` + `AssembledContext` is exactly the surface an Anthropic-API-backed iPad transport would implement; still undecided whether API-with-pasted-key or on-device.
- Wiki robustness & UX — plausibility guard against schema-valid junk generations (one observed), a "notes ready" moment instead of the progress ring vanishing silently, force-regenerate from the UI, and the still-unbuilt LLM structure pass for chapter detection (Pragmatic Programmer: 11 coarse chapters, only 5 wiki-eligible).
- Discussion/notes surfaces at scale — token streaming in the modal (`--output-format stream-json`), popover vs sidebar for history & notes lists, fuzzy re-anchoring of notes on re-import (anchoredText is stored for this), overlapping-note underline rendering.
- Pacing calibration — effective speed runs ~10% under nominal WPM; decide whether to normalize weights per chapter.
- App Sandbox / distribution story — spawning the `claude` CLI likely conflicts with the App Sandbox; fine unsandboxed for a dev prototype, but signing/notarization/App Store needs a real answer later.
- iCloud sync of positions/notes/threads across devices.
- Handling figures, tables, and images lost in reflow (possible original-PDF side view); multi-column PDFs (reading order interleaves) likewise unhandled.
- Library/onboarding polish beyond a minimal book list.

## Out of scope

- **Browsable wiki UI** — ruled a future nice-to-have during grilling; wiki stays internal machinery in this effort.
- **OCR for scanned/image PDFs** — text-based PDFs only.
- **Backend service / BYO API key paths** — Claude CLI only for this prototype.
