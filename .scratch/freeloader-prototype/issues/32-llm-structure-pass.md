# Prototype: the LLM structure pass — type the blocks the font metadata can't see

Type: prototype (HITL)
Status: **claimed** 2026-07-26 — in progress
Blocked by: —

## Question

Ticket 20 built structure end-to-end and it works — where the *signal* exists. On the
user's real library the signal mostly doesn't, and ticket 20 measured that and shipped
anyway, naming the LLM structure pass as the upgrade path. This ticket builds it.

### The evidence (measured 2026-07-26 against the live store, not reasoned)

The user hit it in the reading view: topic **4 Good-Enough Software** opens with a King
Lear epigraph that renders as ordinary body prose, with the attribution glued to the
joke that follows. The stored blocks say exactly why:

```json
{"kind":"paragraph","items":[{"text":"Striving to better, oft we mar what's well."}]}
{"kind":"paragraph","items":[{"text":"King Lear 1.4 There's an old(ish) joke about a U.S. company…"}]}
```

Block-kind census over the whole library (`ZBOOKSECTION.ZBLOCKS`, 228 sections):

| paragraph | box | code | numberedList | bulletList | quote |
|---|---|---|---|---|---|
| 1417 | 200 | 189 | 115 | 7 | **0** |

**Zero quotes.** The italic-serif / softened-ink / amber-left-rule quote treatment ticket
20 designed and built has never once been on screen. Its detector keys on italic font
traits, and ticket 20's own answer records that PDFKit's font substitution erases italic
metadata across all 352 pages of this book (`quote=0`, confirmed by font probe).

The epigraph pattern is systematic — 26 sections open with a short standalone paragraph,
and the attribution lands inconsistently:

- `4 Good-Enough Software` — "Striving to better…" → **"King Lear 1.4 There's an old(ish) joke…"** (glued)
- `44 It's All Writing` — "The palest ink…" → **"Chinese Proverb Typically, developers don't give…"** (glued)
- `26 Decoupling and the Law of Demeter` — "Good fences make good neighbors." → "Robert Frost, "Mending Wall"" (split, by luck)

This is verbatim the ticket-06 epigraph-merge bug that **ticket 20's Question claimed
quote detection would fix** ("also fixes the recorded ticket-06 limitation where
epigraphs merge into the first paragraph"). It didn't, because the fix keyed on a signal
this book doesn't emit.

Ticket 20 recorded two more misfires from the same root cause, both still live:

- **Boxes over-fire on footnotes** in DDIA — footnotes sit in the same smaller-font band
  as callouts and PDFKit gives no border geometry to tell them apart (`box=267`).
- **The TOC types as `numberedList`** — structurally list-shaped, semantically front matter.
- **`code=1` in DDIA**, implausible for a systems book — ticket 20 flagged it and didn't chase it.

### What to decide and build

**Scope was set with the user (2026-07-26): the whole detection-quality bar, not just
epigraphs.** The mechanism is the offline import-time LLM pass ticket 20 deferred and the
map's fog already names, running on ticket 07's ContextAssembler machinery through ticket
30's lanes. **Re-import to see the fix is acceptable** — the user chose it over an
in-place `ZBLOCKS` repair migration; no back-fill path is owed.

Open decisions:

1. **What does the model actually see, and how much of it.** 228 sections is a lot of
   calls. Per-chapter batch? Only blocks the heuristics flag as uncertain? The map has a
   strong precedent here — ticket 26 decided *local and deterministic as the base, LLM as
   an upgrade that must never be a prerequisite*. The cheap answer may be to keep every
   confident heuristic and spend the pass only on the ambiguous middle (short paragraphs,
   small-font runs, list-shaped front matter). Decide this first; it sets cost and latency.
2. **Which lane.** Ticket 30's whole point is that lanes are separated by *task shape*,
   not subject — and block typing is a mechanical n-way pick over short text, which is
   what `classification` (haiku@low, background) already is. Reusing it tests ticket 30's
   own principle; a new `structure` lane needs a reason beyond "different feature".
3. **Import time.** This lands work *inside* the import path that ticket 27 turned into
   measured stages (`BookPreparer`, `StageWeights`) and that **[ticket 28](28-preparation-experience.md)
   is currently designing the wait screen for.** An LLM pass could take import from
   seconds to minutes and changes what the wait *is*. Either land ahead of 28 so it has
   real stage timings, or hand 28 a named stage and a weight. Coordinate — don't let 28
   ship a bar calibrated on an import that no longer exists.
4. **Degradation.** Claude unavailable / rate-limited / a junk generation must leave a
   book importable with today's heuristic typing, not a failed import. (The wiki already
   has one observed schema-valid-junk generation on record — fog.)
5. **Quality bar and how it's judged.** Ticket 20's bar was "wrong-but-plausible type,
   never wrong content" and it passed while being useless for quotes. This ticket needs a
   bar that would have caught that — a census with expected counts per book is a start:
   *The Pragmatic Programmer* should end with a non-zero `quote` count and its TOC out of
   `numberedList`.
6. **Attribution as a first-class thing.** "King Lear 1.4" is not the quote and not the
   body — does `ContentBlock` grow an attribution field, does the attribution become its
   own item, or does the renderer just get a trailing-item convention? Ticket 20's `label`
   (box headers) is the nearest precedent.

Acceptance is the human opening topic 4 in a re-imported Pragmatic Programmer and seeing
a Shakespeare epigraph set as a quote with its citation — the thing that started this.

Related: 20 (built the renderer this finally feeds), 06 (original epigraph-merge bug),
07 (ContextAssembler), 30 (lanes), 27/28 (import stages and the wait). Chapter/section
detection shares this machinery and stays in fog — see the map.
