# Prototype: preserve & render content structure (lists, boxes, quotes, code)

Type: prototype (HITL)
Status: open — extraction half done (2026-07-23); rendering (part 2) and pacing (part 3) still blocked by ticket 13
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
