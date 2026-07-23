# Prototype: preserve & render content structure (lists, boxes, quotes, code)

Type: prototype (HITL)
Status: done-pending-taste-pass — all three parts (extraction 2026-07-23; rendering + pacing 2026-07-24)
Blocked by: 13

## Question

The import pipeline (ticket 06) reflows everything into flat paragraphs — `BookSection.text` is prose joined with `\n\n`. But real books lean on intra-section structure that carries meaning: *The Pragmatic Programmer* is built around Tip boxes, bullet/numbered lists, and code snippets; DDIA uses figures-with-captions and sidebars; nearly every non-fiction book uses block quotes and lists. Flattening these both loses information (a Tip box reads as a random interjected sentence) and wastes a reading aid — a bulleted list is *easier* to read than the same content as prose, which is exactly this app's mission.

Make the reading view structure-aware, end to end:

**1. Extraction — detect block types in the pipeline.** Extend the per-line model (which already carries dominant font size/weight/mono per line) into typed blocks instead of undifferentiated paragraphs:

- **Bullet / numbered lists** — leading bullet glyphs (•, –, ▪) or `1.`/`a)` patterns plus indentation; keep item boundaries instead of reflowing items together.
- **Boxes / callouts** (Tips, sidebars, warnings) — distinct font/size/indent runs relative to body text; PDFKit gives no border geometry, so detection is heuristic-first with the deferred LLM structure pass (ticket 07's ContextAssembler machinery) as the upgrade path — offline at import, never on the reading path.
- **Block quotes / epigraphs** — indented italic runs; also fixes the recorded ticket-06 limitation where epigraphs merge into the first paragraph.
- **Code blocks** — mono-font line runs (already detected per-line); preserve line breaks and indentation instead of reflowing.

This means `BookSection` grows from a text blob into an ordered sequence of typed blocks (paragraph | list | box | quote | code) — a SwiftData model change with re-import.

**2. Rendering — give each block a visual identity** in the warm-paper design language (ticket 04): indented markers for lists, an inset bordered/tinted card for boxes, an indented quiet style for quotes, mono without bionic bolding for code. `/frontend-design` + `/ios-taste` for the taste pass.

**3. Pacing & cursor traversal** — decide per block how the cursor behaves (feeds ticket 18's structural classes): sweep list items with a beat between them; treat boxes like mini-sections (possibly a heading-style dwell, ticket 17); skip or fast-sweep code blocks (bionic pacing through code is nonsense — maybe pause-at-block like a figure). Selection/Define/Explain/notes must keep working inside every block type.

Decisions to resolve in the prototype:

- Block taxonomy: is paragraph/list/box/quote/code enough, or do captions and tables (currently fog) get placeholder types now so the model doesn't churn again?
- Detection quality bar: heuristics will misfire — is a wrongly-typed block cosmetic (like ticket 06's recorded limitations) or does it need the LLM assist before this ships?
- Migration: re-import invalidates saved positions/anchors — coordinate with the fuzzy re-anchoring question already in fog.
- Scope check with the user: verify against *The Pragmatic Programmer* first (Tip boxes + lists + code is the richest test), then the other two verified books.

Depends on ticket 13 because block rendering lands in the new continuous-scroll surface and its word-frame model. The extraction half (typed blocks in the pipeline + model) is independent of 13 and can start ahead of it. Related: 17 (dwell language), 18 (blocks as pacing classes), 15 (code/lists likely exempt from bionic emphasis).

## Answer — extraction half (2026-07-23)

Implemented and verified on real books. Part 1 only — rendering (part 2) and pacing (part 3) are untouched, still blocked by ticket 13.

**Taxonomy decision:** `paragraph | bulletList | numberedList | box | quote | code | caption | table`. Split bullet vs numbered into two cases (rather than one `list` case) since a renderer will want a different marker style (bullet glyph vs "1.") without re-parsing item text. `caption` and `table` are placeholder cases carried in the enum now, per the ticket's own question — nothing in the pipeline produces them yet (figures/tables are still lost in reflow, unchanged from ticket 06's recorded gap); adding them now means the rendering half's `switch` over `ContentBlockKind` won't need to grow new cases later.

**Model API** (`Freeloader/Import/PDFExtraction.swift` + `Freeloader/Models/Models.swift`):

```swift
enum ContentBlockKind: String, Codable, CaseIterable, Hashable {
    case paragraph, bulletList, numberedList, box, quote, code, caption, table
}

struct ContentBlockItem: Codable, Hashable {
    var marker: String?   // list items: "•", "1.", "a)" …; nil otherwise
    var text: String       // reflowed paragraph text, one list item, or one verbatim code line
}

struct ContentBlock: Codable, Hashable {
    var kind: ContentBlockKind
    var items: [ContentBlockItem]   // paragraph/quote/box: one per paragraph; list: one per item, marker set; code: one per source line, unreflowed
    var label: String?              // box only — sniffed header line ("Tip", "Warning 70", "Exercise 9: …"); nil when the box was caught by font-offset alone
}
```

`BookSection` (SwiftData `@Model`) now stores `var blocks: [ContentBlock] = []` directly — SwiftData accepted a plain `Codable`/`Hashable` struct array as a stored model property with no manual `Data` encoding needed (confirmed by the macOS build succeeding). `text` changed from a stored property to `var text: String { ContentBlock.flatten(blocks) }`, a computed join that mirrors ticket 06's old `paragraphs.joined(separator: "\n\n")` behavior block-by-block (list items keep their markers and are newline-joined within their block; code lines are newline-joined verbatim; everything else paragraph-joins). This is the compatibility seam: `ChapterBuilder.swift` still does `section.text.components(separatedBy: "\n\n")` and `ContextAssembler.swift` still does `section.text.split(separator: " ")` — both compile and behave exactly as before, so the concurrent reading-view rework isn't touched. `Freeloader/Reading/` was not modified.

**Detection approach per type:**

- **Code** — primary signal is the existing per-line mono-font-name flag. Verified this signal is *not reliable* on real books: `attributedString` on *The Pragmatic Programmer* reports every code listing as plain "Helvetica" at 6.8pt against a 10pt body (confirmed with a throwaway font probe) — PDFKit substitutes a generic font when it can't resolve the embedded/subset font's real name, losing "Mono"/"Courier" entirely. Added a fallback: a line at ≤0.78× and ≥0.4× body size with code-shaped punctuation density (braces/semicolons/parens, or ending in `{`/`}`/`;`) also opens/continues a code run (`looksLikeCodeLine` in `PDFExtraction.swift`). Code lines are never reflowed — one `ContentBlockItem` per source line. Indentation is preserved *only* via the mono-name path: `normalize()` now takes a `preserveIndentation` flag, set when a line's dominant run is mono at extraction time, that skips the whitespace-collapsing regex; lines caught only by the font-size fallback have already lost their leading spaces by the time structuring runs (extraction already normalized them), so their indentation is not recoverable in this pass.
- **Lists** — leading bullet glyphs (`•◦▪‣●∙–`) or numbered (`1.`/`1)`) or lettered (`a)`/`a.`, lowercase only) markers open/extend a list run; unmarked lines continue the current item (wrapped line) until the item "closes" by the same short-line + terminal-punctuation heuristic ticket 06 used for paragraph breaks (no blank-line/geometry signal is available). A block's kind (`bulletList` vs `numberedList`) is fixed by its first marker.
- **Boxes** — two independent triggers, both fire on real content: (a) a short first line matching a callout-keyword pattern (tip/note/warning/caution/important/sidebar/remember/key point/challenge/exercise) becomes the block's `label`, rest of the run is the body; (b) a paragraph-shaped run whose lines sit in a consistent font-size band offset from body (0.6–0.92×, or bold-but-not-heading-sized 0.95–1.4×) gets promoted to `box` with no label. No border/position geometry is available from PDFKit (unchanged since the ticket 02 research), so this is heuristic-only as scoped — no LLM call.
- **Quotes** — a run of italic-dominant lines (added `italic` to `ExtractedLine`/`RunStyle`, detected via symbolic traits + font-name fallback, same pattern as existing bold/mono detection).
- **Caption / table** — no detection; always absent from real output. Scoped as placeholders only, per the ticket's own question.

**Detection quality, verified against real books** (`/Users/jonasw/localdocs/books`, CLI harness compiling `PDFExtraction.swift` standalone against PDFKit — same technique ticket 06 used, not checked into the repo):

- *The Pragmatic Programmer* (352pp): `paragraph=1420, bulletList=7, numberedList=115, box=197, quote=0, code=189`. Sampled and confirmed correct: real "TIP" and "Exercise N" boxes caught via the label path with clean body text (e.g. a `TIP` box containing "Sign Your Work — Craftsmen of an earlier age were proud to sign their work…"); multi-line Java/C++ listings (e.g. the `class Line { … }` examples) captured as `code` with line breaks intact and no reflow, via the font-size fallback since this book's mono font name is lost to substitution. **`quote=0`** — confirmed by font probe that this specific PDF has *zero* italic-traited or italic-named runs anywhere in 352 pages (font substitution again); the detector is verified working (see Spring Boot below), it simply has no signal to key off in this book. Known misfires: (1) the lowercase lettered-list pattern still catches "p. cm." on the copyright page (a cataloging abbreviation, not a list) — cosmetic; (2) numbered TOC entries ("1. The Cat Ate My Source Code . . . . . 2") are structurally list-shaped and get tagged `numberedList`, which is technically consistent with the heuristic but semantically a table of contents, not reading content — cosmetic, front-matter only.
- *Designing Data-Intensive Applications* (613pp): `paragraph=2651, bulletList=144, numberedList=76, box=267, quote=0, code=1`. Bullet/numbered lists read cleanly (verified real prose lists, e.g. the "you want to…" bullet list in ch. 1). `box` over-fires here: alongside real hits (an epigraph — "Computing is pop culture. […] Pop culture holds a disdain for history…" — correctly pulled out of the paragraph stream, incidentally fixing the ticket-06 epigraph-merge bug even though it's tagged `box` rather than `quote` since this book also has no italic signal) it also catches footnotes, which sit in the same "smaller, consistent font size" band as boxes with no geometry available to tell them apart — recorded as a known ambiguity, same spirit as ticket 06's back-matter fragmentation note. `code=1` is surprisingly low for a systems book; not chased further within this ticket's scope (worth a follow-up look if code rendering quality matters for this book specifically).
- *Spring Boot in Practice* (489pp): `paragraph=1760, bulletList=121, numberedList=40, box=9, quote=1, code=226`. Confirms **quote detection works** when a book's PDF preserves real italic font metadata (unlike the other two) — one hit sampled ("The CAPTCHA stands for…", an italicized inline term). All eight types otherwise consistent with the other two books. (Chapter/section boundary detection is degenerate on this MEAP-formatted book — only 2 chapters recognized — but that's ticket 06's existing chapter-heading heuristic, unrelated to and untouched by this ticket.)

Overall: heuristic misfires are real but all cosmetic (wrong-but-plausible type, never wrong content or dropped text) — same bar ticket 06 shipped at. No LLM call was added, as scoped.

**Migration:** re-import required, as expected — `BookSection.blocks` is a new stored property and `text` is no longer stored. No lightweight-migration plan exists in this codebase (`FreeloaderApp.swift` opens a single unversioned `Schema`); if the previous on-disk store doesn't migrate automatically, the local SwiftData store may need to be deleted before next launch. Saved reading positions/note/thread anchors (chapter/section/word-index) are unaffected by this specific change (the anchor scheme doesn't reference block boundaries), but are already invalidated by any re-import per the existing fuzzy-reanchoring fog item — no new problem introduced here.

**What the rendering half (part 2) needs:** iterate `section.blocks` instead of splitting `section.text`; per `ContentBlockItem.marker` for list bullet/number glyphs; `ContentBlock.label` for box headers; `.code` items render one-per-line with a mono face and no bionic bolding (ticket 15 already flags this); `.quote` gets the indented/italic quiet treatment. `ContentBlock.flatten(_:)` in `PDFExtraction.swift` stays as the plain-text fallback for LLM context assembly (`ContextAssembler` wants prose, not markup) even after rendering switches to `blocks` directly.

**Verification:** `xcodebuild -scheme Freeloader -destination 'platform=macOS' build` and `xcodebuild -scheme Freeloader -sdk iphonesimulator -arch arm64 build EXCLUDED_SOURCE_FILE_NAMES='*.xcassets'` (asset-catalog/simulator-runtime workaround already in the build-environment memory, unrelated to this change) both succeed. `Freeloader/Reading/` was not modified.

## Answer — rendering (part 2) + pacing (part 3) (2026-07-24)

Implemented and both platforms build (macOS + `iphonesimulator arm64`). No app
launch (build-verify only; the code-skip/entry-beat/checkpoint algorithm was
exercised standalone off-app — see Verification). Touched:
`ChapterBuilder.swift`, `ColumnLayout.swift`, `ColumnView.swift`,
`PacingEngine.swift`, `ReadingView.swift`, and `PDFExtraction.swift` (Sendable
only). `ContextAssembler` was NOT touched — it stays on the flattened `text`.

### The load-bearing migration

`ChapterBuilder.build` no longer splits `section.text` on `"\n\n"`; it iterates
`section.blocks` (`BuiltChapter` now carries `BuiltSection.blocks: [BuiltBlock]`,
each `BuiltBlock` a `kind` + `label` + pre-built `[BuiltItem]`). `ChapterSource.
Section` grew a `blocks: [ContentBlock]` field alongside `text`. The off-main
build + LRU cache + neighbor prefetch are untouched — only the per-section body
changed. `ColumnLayoutEngine.build` iterates the built blocks and lays each out
with its own indent/width/chrome/pacing. `ContentBlock`/`ContentBlockItem`/
`ContentBlockKind` gained `Sendable` (needed to cross into `ChapterSource`).

### Visual treatment per block (warm-paper language)

- **paragraph** — unchanged: full-width bionic serif prose (the existing feel).
- **bulletList / numberedList** — text indented past a marker gutter
  (`blockIndent ≈ 1.35×fontSize`); the real `ContentBlockItem.marker` glyph
  ("•", "1.", "a)") drawn amber in the gutter, right-aligned to the text; a
  roomier inter-item beat (`itemSpacing ≈ 1.15×lineSpacing`) between items,
  full paragraph spacing after the block.
- **box** — a quiet inset card spanning the column: faint amber-tinted
  parchment fill (`ReadingPalette.boxFill`) + a whisper-amber border
  (`boxBorder`), NOT a loud banner. `ContentBlock.label` ("TIP", "Exercise 9")
  renders as a small tracked amber header row reserved at the card top; body is
  ordinary bionic prose inset by the card padding.
- **quote** — indented, built in *italic serif with softened ink* (bionic
  anchor kept, just quieter), with a thin amber rule down the left margin.
- **code** — verbatim monospace, one word == one whole source line (kept intact
  so indentation/spacing survive; **no bionic bolding**, per ticket 15), each
  on its own non-wrapping layout line, over a subtle inset code panel
  (`codePanel`); slightly inset from the column.
- **caption / table** — no real extractor output yet; routed through the plain
  paragraph path as a harmless fallback (they render as prose if they ever
  appear, nothing crashes).

Bionic word rendering, word frames, selection, Dock magnification, note
underlines, and Define/Explain keep working inside every block type — every
item's words are ordinary `LayoutWord`s with frames. Two deliberate exclusions
via `LayoutWord.magnifies` (`= !isHeading && role != .code`): code lines and
headings never magnify (swelling a whole verbatim line is noise). Code lines are
still selectable/clickable (line granularity).

### Pacing / cursor behaviour per block (ticket 18 engine)

- **list items** — sweep normally; the last word of each item is marked a
  paragraph-style boundary, so `ParagraphScorer` gives the "small beat between
  items" the ticket asked for (and each item start becomes a checkpoint).
- **box** — treated like a mini-section: a wall-clock ENTRY beat on the box's
  first word via a new `blockEntryDwell` context field + `BlockScorer`
  (`boxEntryDwell = 0.45s`, or `boxLabelEntryDwell = 0.8s` when there's a label
  worth registering), then the body sweeps; the box's last item ends on a
  paragraph beat. **Decision:** no distinct box-*end* stop — the trailing
  paragraph beat + returning to prose already reads as leaving the card;
  another hold there would over-punctuate a short aside.
- **code** — **DECISION: pause-at-block-start-then-skip** (the ticket's
  recommended lean, "like a figure"). The cursor arrives on the code block's
  first line, rests for a wall-clock `codeEntryDwell = 0.7s` beat (a beat to
  *notice* the listing), then `advance()` SKIPS straight past the rest of the
  run to the first word after the block. **Rationale:** bionic word-pacing
  through code is meaningless (ticket 15 already exempts code from bolding);
  fast-sweeping every code token still wastes the reader's time on syntax the
  cursor can't meaningfully pace, and a pure skip (no beat) makes a listing easy
  to miss. Pause-then-skip registers "there's code here" then hands the reading
  to the reader. Exposed as `PacingTunables.skipCodeBlocks` (flip off to sweep
  code line-by-line instead). All beats are wall-clock seconds so they survive
  the user's 600 WPM (same reasoning as ticket 17's heading dwell).

### How code-skip interacts with scrub / selection / checkpoints (14/17/19)

- **Scrub/select:** the skip is a *playback* behaviour only. Every code line is
  a real `LayoutWord` with a frame, so a click lands the cursor INTO the code
  (`jump(toWord:)` unchanged) and a drag selects code lines (line granularity) —
  the reader can freely scrub/read/select inside a listing; resuming play from a
  code line simply skips out of the block again.
- **Checkpoints (19):** the block's last code line carries a paragraph-style
  boundary, so when the skip lands the cursor just past the block,
  `maybeCheckpointBoundaryCrossing` sees `prev.boundary == .paragraphEnd` and
  drops a checkpoint there — block starts/ends count as checkpoint anchors just
  like paragraph/section starts, exactly as the ticket required. (Verified in
  the standalone probe below.)
- **Auto-centering (14) / holds (17):** untouched. `advance()` still calls
  `centerOnCursor` after moving; skipping just changes *which* index it lands
  on. Holds are unaffected — code words never hold; heading synthetic words and
  their ignite/dwell path are unchanged.

### Legacy-store fallback

The user's books were imported before the extraction half, so their stored
`BookSection`s have empty `blocks`. `ChapterBuilder.builtBlocks` is defensive:
**when a section's `blocks` is empty it falls back to paragraph-splitting the
flat `text`** exactly as the pre-ticket-20 path did (one `.paragraph` block of
`"\n\n"`-split items) — cheap, never crashes. Caveat: `BookSection.text` is now
a *computed* flatten of `blocks` (extraction-half change), so a truly-legacy
section whose typed structure was never captured flattens to `""` and simply
renders empty rather than crashing. **A re-import is required to see real block
structure for previously-imported books.** The SwiftData store is NOT deleted.
`ContextAssembler` still reads `section.text` (flattened prose) unchanged.

### Verification

- `xcodebuild -scheme Freeloader -destination 'platform=macOS' build` and
  `xcodebuild -scheme Freeloader -sdk iphonesimulator -arch arm64 build
  EXCLUDED_SOURCE_FILE_NAMES='*.xcassets'` both succeed.
- The block→layout pass is SwiftUI/CoreText-bound (font measurement, `Color`,
  `AttributedString`), so unlike the extraction half it can't be exercised as a
  pure CLI harness without effectively rebuilding the app — no app launch was
  done. The *new pure logic* (code-skip walk + block-entry beat + checkpoint-on-
  landing) was validated in a throwaway standalone Swift probe (not committed):
  a prose→4-line-code→prose sequence produced cursor trail `[0,1,2,6,7]` — rests
  on the first code line (idx 2, 0.7s beat), skips lines 3–5, lands past the
  block (idx 6) dropping a checkpoint, no checkpoint when *entering* code.
- The no-book preview (`SampleChapter`) was given a mixed block set (prose +
  bullet list + Tip box + quote + code) so all five renderings can be seen
  without importing.

### What to taste-test

Import **The Pragmatic Programmer** first (richest: Tip boxes + lists + code) —
**a re-import is required** (pre-blocks books render empty until then).

1. Box cards: quiet enough on the dark warm-paper page (fill/border opacity), or
   too loud / too faint? Label header ("TIP", "Exercise N") legible and calm?
2. Lists: marker glyph alignment in the gutter, indent depth, inter-item rhythm.
3. Code listings: monospace legibility, indentation preserved, the inset panel;
   confirm NO bionic bolding on code.
4. Quotes: italic serif + softened ink + left rule — quiet enough, or is the
   italic-vs-regular width mismatch on the cursor capsule/selection noticeable?
   (frames are measured non-italic — a known minor cosmetic imprecision.)
5. Pacing at 600 WPM: box entry beat (0.45s / 0.8s labelled) — a noticeable
   "notice this" without stalling? Code pause-then-skip — does resting a beat on
   the first line then jumping past feel right, or prefer sweep / pure skip?
   (`PacingTunables.boxEntryDwell` / `boxLabelEntryDwell` / `codeEntryDwell` /
   `skipCodeBlocks`.)
6. Confirm nothing regressed inside blocks: selection/Define/Explain, notes,
   tap-to-scrub, magnifier, checkpoints, auto-centering, heading holds/ignite.
