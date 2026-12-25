# Import pipeline: parsing and analysis

*Draft 1, 2026-11-17, at `86bc88f`. Built from the code and `.scratch/pdf-fidelity/`. Not yet checked in the running app.*

This doc covers how a PDF, a Markdown file or folder, or a static HTML site becomes a structured book, and what analysis runs on it afterwards. For progress cards and the book lifecycle, see [system-map.md §3](system-map.md#3-book-lifecycle).

## 1. The book model

Every importer produces the same value tree. One persistence step then stores it in SwiftData.

```mermaid
flowchart LR
    B[Book<br/>title, author] --> C[Chapter<br/>index, title]
    C --> S[Section<br/>index, title?]
    S --> K[Content block<br/>kind + items + label?]
    K --> I[Item<br/>text, marker?, columns?,<br/>code / strong / link ranges]
```

| Block kind | What it is | `label` holds |
|---|---|---|
| paragraph | One reflowed paragraph | — |
| bullet list / numbered list | One item per entry, marker kept | — |
| box | Callout or sidebar | Its header ("A Note on Sources") |
| quote | Epigraph or block quote | Attribution |
| code | One item per line, verbatim | — |
| caption | Figure, plate or table legend | Its number ("PLATE I.") |
| table | One item per row, cells in `columns` | — (Markdown and HTML only) |
| footnote | One item per note | — (marker is the superscript) |

**How content is addressed.** Blocks have no stable IDs. Notes, threads, check-in results and the reading position all point at *(chapter index, section index, word offset)*. So **anything that changes words after import moves those anchors.** That includes the structure refiner and any future re-import.

**Inline styling depends on the format.** Markdown keeps code, strong and link ranges. HTML keeps links only. PDF keeps none: bold, italic and mono are measured per line, used to choose a block kind, and then thrown away.

## 2. PDF: the stages

```mermaid
flowchart TD
    A[Open + gate<br/>reject locked, or < 200 chars/page] --> B[Font scan per page<br/>bold / italic / mono from font dicts]
    B --> C[Lines with boxes<br/>rejoin pieces of one printed line]
    C --> D[Book-level pass<br/>body size · footnote band · superscripts · 2-column order]
    D --> E[Furniture<br/>margin band · repeated text · ornaments]
    E --> F[Headings<br/>size + weight vs body]
    F --> G[Chapter tier<br/>explicit 'Chapter N' · else size tier with 2–60 headings]
    G --> H[Blockify<br/>code · list · quote · box · caption · footnote]
    H --> I[Reflow paragraphs<br/>hyphen repair via spellchecker]
    I --> J[Links · cover]
    J --> K[(Save on main thread)]
```

| Stage | Decides | How | Weak spots |
|---|---|---|---|
| Gate | Readable at all? | Median text per page ≥ 200 characters | Scanned books are rejected outright (there is no OCR) |
| Font scan | Bold / italic / mono per line | Reads PDF font dictionaries and aligns them to PDFKit's text; below 80% alignment the page gets no styles | Text inside Form XObjects or Type3 fonts, and inherited resources, lose styles. Alignment is quadratic per page |
| Lines | One printed line = one line | Pieces whose centres are within 1 pt, with gap ≤ 1.4× font size | Falls back to newline splitting with no geometry |
| Book pass | Body size; which lines are notes; reading order | Modal size in half-point buckets; notes are small lines below the body that start at a note marker; two columns when side lines dominate | Assumes symmetric columns |
| Furniture | Running heads, folios, ornaments | A margin band by position, **plus** any line under 100 characters that repeats on ≥ max(3, pages/8) pages | **The repetition rule deletes real content** (P-01) |
| Headings | Which lines are headings | ≥ 1.4× body, or bold at ≥ 1.2×, or bold at ≥ 1.05× with no full stop | Merges a chapter title with an unnumbered heading below it |
| Chapter tier | Where chapters start | Explicit "Chapter/Part/Appendix" if there are ≥ 2; else the largest size tier with 2–60 headings | Over 60 unlabelled headings gives **no chapters** (P-04) |
| Blockify | Block kinds | Mono or punctuation-dense → code; marker → list; italic opener → quote; set off by size or inset → box; small "Figure N" → caption | `–` bullets and "1)" create false lists |
| Reflow | Paragraph breaks; hyphens | Break only on a short line that ends a sentence; keep a hyphen only if both halves are dictionary words | A paragraph whose last line runs full width merges into the next; "Anglo-/Saxon" becomes "Anglo- Saxon" (P-03); the spellchecker makes output machine-dependent |

**Lost from PDFs:** images, plates and diagrams (their labels leak into the prose), tables (the importer never produces the table kind), equations, inline emphasis, code indentation, verse line breaks, and the contents structure.

## 3. Markdown and HTML

| | Markdown | HTML |
|---|---|---|
| Scope | One file, or a folder (one chapter per file, ordered by `mkdocs.yml` / `SUMMARY.md` / natural sort) | Same-host static pages; index pages only in the AOSA shape |
| Headings | H1–H3; H2 becomes a chapter when there's ≤ 1 H1 | `h1` title, `h2` section, `h3` becomes a paragraph |
| Keeps | Code, strong, links, tables, quotes, lists, image alt text as a caption | Paragraphs, `pre`, quotes, captions, list items, table cells, links |
| Drops | Italic, H4–H6, nested lists, footnotes, raw HTML, image bytes | All inline styling, `div` text, h4–h6, images; the outer items of nested lists (P-02) |
| Structure refiner | Never runs (the source declares its structure) | Runs |

## 4. Analysis after import

| Job | Runs when | Does | Stored | Re-runs |
|---|---|---|---|---|
| **Structure refiner** | After import, shelf scan, keeping a preview | Asks haiku to re-type "unclear" blocks: short first paragraphs, untitled sections, unlabelled boxes, list-shaped contents pages | Rewrites blocks in place; stamps the book | Until every chapter succeeds |
| **Subject classifier** | Shelf scan, import | Keyword guess, then haiku reads wiki summaries and picks 1 of 10 subjects | On the book | Retries silently on failure |
| **Wiki** | After import, launch scan | Sonnet writes summary, glossary and key ideas per chapter of ≥ 120 words | Disk | Until every chapter's three files exist |
| **Page vs focus stream** | Every reader open | Code, formula, table and digit density over the whole book | **Not stored** | Every open, on the main thread |
| **Term weights** | First chapter snapshot | How much more often a word appears here than in general English | Memory, 3 books | Every launch, about 400 ms |

**Measured on this Mac mini** (`claude-metrics.jsonl`, 28 Jul – 4 Aug 2026):

- Structure refiner: 70 calls, p50 17 s, p90 37 s. Of the 114 passages it was asked about, 47 (41%) disagreed with the heuristic and were re-typed. **The heuristics misjudge about 4 in 10 of their unsure cases.**
- Wiki: 74 calls, p50 24 s, p90 37 s. Chapters run one at a time, so a 23-chapter book took 23 minutes.
- About 26% of wiki calls rebuilt a book that already had a wiki, because it had been re-imported. Two wiki folders have no matching book.

## 5. What tests pin down

| Covered by tests | Covered only by fixtures (checked by eye) | Not covered |
|---|---|---|
| Markdown structure, tables, inline ranges, links; HTML links; link resolution; presentation inference rules | All four `TestPDFs`, via ExtractProbe / PageProbe and the `.scratch/pdf-fidelity` audits | **All PDF structuring**: furniture, footnotes, reading order, headings, chapter tiers, reflow, hyphens. Also refiner selection and write-back, covers, subject heuristic, HTML blocks |

The fixtures are deterministic, but nothing compares their output against a saved result. A regression in PDF structuring is caught only when someone looks.

## 6. Portability toward the Boox

| Apple-only, needs replacing | Plain logic, ports as is |
|---|---|
| PDFKit text and geometry, CGPDF font scan I/O, AppKit fonts, `NSSpellChecker`, CoreFoundation hyphenation, SwiftData, SwiftUI, the local `claude` CLI | Everything from "lines with boxes" onward: furniture, notes, columns, headings, blockify, reflow, links. Also the font-map parser, the Markdown and HTML parsers, refiner selection and apply, inference rules, term weights |

**Decided (D-5, D-6):** the full pipeline runs on both devices, on a new extraction engine. So:

- The **book model** (section 1) becomes the contract between the shared core and each app. It is already a Codable value tree. It needs a version and ranges in a unit every language counts the same way (Unicode scalars or UTF-16, not Swift graphemes).
- The **structuring logic** (everything after "lines with boxes") is plain logic and ports to the shared core. The **extraction front end** (PDFKit plus the CGPDF font scan) is replaced by the new engine.
- Before the move, **pin the four fixtures with golden outputs**. Without them there's no way to tell whether the new engine is better or worse.

The engine choice and the core's language are settled in `redesign.md`.

## 7. Parsing findings

These are added to [findings.md](findings.md#parsing).

| ID | Finding | Sev | Evidence |
|---|---|---|---|
| P-01 | Repeated-text furniture rule deletes short repeated lines anywhere on the page: `}`, "Tip", "(3.5)". It probably explains the missing equation numbers in the Thermal fixture | High | Checked (`Import/PDFExtraction.swift:1003-1023`) |
| P-02 | HTML nested lists lose their outer items, and the nested text is captured twice | High | Read (`Import/HTMLImporter.swift:416, 507`) |
| P-03 | Reflow keeps a space in a hyphenated word whose second half is capitalised: "Anglo- Saxon" | Medium | Checked (`Import/PDFExtraction.swift:1422`) |
| P-04 | A book with more than 60 unlabelled chapter-level headings gets no chapters at all | Medium | Checked (`Import/PDFExtraction.swift:1110-1121`) |
| P-05 | The refiner's edits move word anchors for notes, threads and reading position; only the chapter on screen is protected | Medium | Read (`Import/StructurePass.swift:417-510`) |
| P-06 | The refiner can shift indices within one batch after an un-merge, so later verdicts hit the wrong block | Medium | Read (`Import/StructurePass.swift:440, 469`) |
| P-07 | An unclosed tag inside `nav` makes the HTML importer ignore the rest of the page | Medium | Read (`Import/HTMLImporter.swift:400-424`) |
| P-08 | HTML entity decoding depends on dictionary order, so `&amp;lt;` decodes differently between launches | Medium | Read (`Import/HTMLImporter.swift:692`) |
| P-09 | The spellchecker runs off the main thread and depends on the user's dictionary, so imports differ between machines | Medium | Read (`Import/PDFExtraction.swift:1337`) |
| P-10 | Large PDFs: the file is opened three times, there's no per-page memory release, and font alignment is quadratic | Medium | Read (`Import/PDFExtraction.swift:323-340`, `Import/PDFFontScan.swift:464`) |
| P-11 | Re-importing a book doesn't reuse its wiki. About 26% of wiki calls were rebuilds, and two folders are orphaned | Medium | Data (metrics + wiki folder) |
| P-12 | Import diagnostics go to `print` and are lost; nothing records why a book came out the way it did | Low | Read |
