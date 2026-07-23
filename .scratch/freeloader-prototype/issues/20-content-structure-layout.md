# Prototype: preserve & render content structure (lists, boxes, quotes, code)

Type: prototype (HITL)
Status: open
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
