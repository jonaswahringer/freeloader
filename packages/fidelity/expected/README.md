# Expected output of the four test PDFs

These files say what a perfect import of each PDF in `TestPDFs`
contains. The scorer compares the importer with them (`bun run score`).

## How they were made and reviewed

1. A first draft came from the text the fixtures are printed from
   (`Tools/PDFFixtures/Sources`), not from any importer's output.
2. An agent compared every rendered page with the draft by eye on 25 December
   2026: all 94 pages. Where the print differs from the source, the print wins.
3. A script then checked both directions: every expected block is on its page,
   and every expected word is in the PDF's text.

A person has not reviewed them yet.

| PDF | Pages read | Corrected or decided during the review |
| --- | --- | --- |
| 01 Tidewater | 1-31 | p13: the hymn prints no blank line between stanzas. p14: blank page with a running head. p28: the listing caption has no number. |
| 02 Ferrite | 1-28 | p11, p20: blank pages with a running head. p25: the footnote is printed over the text; both are expected in full. |
| 03 Thermal Drift | 1-17 | p11/12: one word is split across the page break. p16 and equation (6.1): broken sub- and superscript markup is printed literally, and kept. References are 12 paragraphs, with italics exactly as printed. |
| 04 Kitchen Sink | 1-18 | p4: the attribution prints literal asterisks, and they are kept. p15: the header of Table 3.2 is printed again after the page break and expected once. |

## Conventions

- One block per line. `page` is the page the block starts on.
- Text uses `<strong> <em> <code> <sup> <sub> <ref>` for inline styles, with
  `&lt;` and `&amp;` escaped. Code blocks are plain text, one item per line.
- A style that covers a whole quote, equation or caption is not marked.
- Running heads, page numbers, rules and ornaments are left out. So is the text
  drawn inside figures; the figure's caption stays. Pictures aren't listed here.
- Labels stand apart from the text and lose their last full stop: `Figure 2.1`,
  `(3.1)`, `NOTE`. A quote's label is its attribution without the dash.
- Words split at a line end are joined.
- A footnote comes right after the block that cites it.
- The title page and contents page form a chapter with `role: "front"`. The
  contents page is a list of titles without dots and page numbers.

The four PDFs are made up for testing and were already public in this
repository, so their text may be published.
