# Research: a better PDF interpretation step

Type: research (AFK)
Status: **closed** 2026-07-26 — recommendation made, not yet built
Blocked by: —

## Question

The user (2026-07-26): *"Improve the PDF interpretation/conversion step. Look for other,
preferably platform-agnostic, options that can handle metadata & formatting (sections,
boxes, font-styles) properly."*

Four measured failures of the PDFKit pipeline motivate it: (1) italic and monospace font
names are invisible, which is why quote detection scored **0** until ticket 32 bolted an
LLM onto it; (2) no outline metadata, so structure is guessed from font size; (3) figures,
tables and multi-column reading order are lost; (4) headings occasionally glue to the
following paragraph (ticket 37).

## Answer

**Stay on PDFKit. Read the fonts via `CGPDFScanner`.** Full survey and licence analysis in
[assets/pdf-extraction-options-2026-07-26.md](../assets/pdf-extraction-options-2026-07-26.md);
the measurements that decided it in
[assets/pdfkit-font-loss-measured.md](../assets/pdfkit-font-loss-measured.md).

### The premise was wrong, and that settled the survey before it started

Ticket 20 recorded that PDFKit *"loses"* mono/italic names, and four tickets of heuristics
were built around that loss. **The information was never gone.** On the real book,
`PDFPage.attributedString` reports **2** faces (`Helvetica`, `Helvetica-Bold` — neither of
which is the body face) while the pages' own `/Resources /Font` dictionaries declare **17**,
including 5 italic and 3 `LucidaTypewriter` monospace faces, all subset-embedded. Italic
visible to PDFKit: **0 of 5**. Mono: **0 of 3**.

Substitution happens at **API time, not parse time** — confirmed visually by rendering page
40, where *"Don't let it stop there."* draws in genuine `Bookman-LightItalic` while
`attributedString` calls that exact run `Helvetica`. No PDFKit path exposes it, because
`NSFont`/`UIFont` can only name *installed* fonts.

So the question stopped being "which library replaces PDFKit" and became "stop asking PDFKit
for something it does not return".

### Cost, measured twice, independently

A whole-book content-stream scan: **0.063s** (352 pages) and **0.096s** (280 pages) against
an import budget of 3–7s. Two orders of magnitude of headroom. Text still comes from PDFKit
verbatim, so text order, hyphenation repair and furniture stripping **cannot regress** —
which is what makes this a contained change (~300 lines, no dependency) rather than a
rewrite. It is also the only option on the table that runs on iPadOS.

### Three traps, each caught by measuring rather than reasoning

1. **`CGPDFStringCopyTextString` ignores `/ToUnicode`.** On a Type0/Identity-H book the
   text decoded to shifted glyph codes and the font join scored **0%**; a minimal CMap
   parser took it to 99%. This is the largest piece of the work, and it is not optional.
2. **Face *names* are not a reliable italic test.** A second book reported 0.0% italic while
   its second-largest face was `URWBookmanL-LighItal` with 1,105 runs — `contains("italic")`
   misses the abbreviation. A name rule would under-report italics with *the same failure
   signature ticket 20 misdiagnosed*: a detector scoring zero on a book full of the thing.
   Read `/FontDescriptor`'s `/ItalicAngle` and `/Flags` bit 7 instead, name as fallback.
3. **`StemV >= 120 ⇒ bold` marked 82.6% of a book bold**, and `/Flags`' `FixedPitch` bit is
   unreliable for monospace (`LucidaTypewriter` does not set it). The signals fail in
   different places; a real detector needs descriptor flags *and* name.

### What this does not fix, stated plainly

**Failure (3) is untouched.** Figures, tables and multi-column order need layout analysis,
and nothing surveyed does that within the constraints. Failure (2) and (4) are helped —
keying headings on a face change (`Bookman-Demi` against a `Bookman-Light` body) is a better
boundary signal than a size ratio — but that specific claim is reasoned, not yet tested
against ticket 37's case.

### Everything else, and why it lost

- **All hosted APIs rejected on constraints** — every one needs an API key and uploads the
  user's book. The on-prem escapes (Azure disconnected containers ≈ $8,640/yr, Mathpix
  on-prem, LlamaParse BYOC) are x64 Linux servers, not linkable code, and do not exist on
  iPad.
- **Licence-excluded for a closed-source app:** MuPDF (AGPL), Poppler (GPL), PyMuPDF,
  Chunkr. **Marker/Surya** is worse than a licence problem — its OpenRAIL-M share-alike
  clause reaches the *model's output*, i.e. it would purport to license extracted book text.
- **Docling** is the one licence-clean ML option but runs ~1.26s/page (≈7 min/book) and is
  Python + PyTorch: unshippable, and nothing on iPad. `docling.rs` is MIT and Python-free
  but a month old, 5/14 conformance, no C FFI, no iOS build.
- **PDFium** is genuinely viable (BSD-3-Clause, `FPDFText_GetFontInfo`, real iOS arm64
  prebuilts) and is the **fallback if the native path breaks on a book class the tests
  missed** — but it buys the same information at the cost of a binary dependency.

### Honest gaps

Four books, three of them Pragmatic Bookshelf / trade non-fiction; an 88% join result on a
TeX book suggests academic PDFs are the weak case, and no scanned book or two-column paper
was tested. The geometry join was costed (`characterBounds(at:)`, 1.3–7.6s/book, so opt-in
only) but not implemented, so the claim that it would fix column order is reasoned only.
PDFium's tagged-PDF `fpdf_structtree.h` surface was not evaluated and could bear on failure
(2) for PDFs that do carry a structure tree.
