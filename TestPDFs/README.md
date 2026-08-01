# Test PDFs

Four generated books, each set like a different press, for exercising import,
extraction and rendering. They are produced by `Tools/PDFFixtures` — edit the
book files there and re-run rather than editing a PDF:

```sh
cd Tools/PDFFixtures && swift run pdffixtures        # writes ../../TestPDFs
swift run pdffixtures --only kitchen                 # one book
```

Layout is deterministic: the same source always produces the same PDF, so a
change in importer output is a change in the importer.

Every file has a title page, a contents page with dot leaders and real page
numbers, and a running head on every other page — **chapter on the left, page
count on the right** (`Page 7 of 31`, `Page 7 / 28`, `7 of 17`, varied on
purpose so furniture-stripping can't key on one wording). Footnotes sit at the
foot of the column that referenced them. Body text is justified and hyphenated,
so line endings carry real hyphens for the extractor to stitch back together.

| File | Press | Shape | Leans on |
|---|---|---|---|
| `01-tidewater-literary.pdf` | trade non-fiction, Palatino 11.6, one column, 5.5×10in | 31 pp | prose and pictures: drop caps, epigraphs, block quotes, verse, raster plates, a timeline, 15 footnotes |
| `02-ferrite-runtime-technical.pdf` | software manual, Helvetica 10.4, one column, Letter | 28 pp | code and diagrams: 12 listings across 9 languages, flow/layer/sequence/state diagrams, config and error tables, callouts |
| `03-thermal-drift-academic.pdf` | journal preprint, Times 9.6, **two columns**, A4 | 17 pp | numbers: 15 numbered equations, 5 numeric tables, charts, a micrograph, 24 footnotes, per-column footnote stacks |
| `04-kitchen-sink-specimen.pdf` | field guide, Charter 11, one column, 8×10in | 18 pp | one of everything, labelled — plus a chapter of awkward cases |

## What each element is there to test

- **Headings** — four tiers per book, at different ratios to body size. Level
  three is deliberately marginal (bold italic at barely above body size): a tier
  a font-size heuristic can only just detect is the one worth having in a
  fixture.
- **Running heads** — present on most pages, absent on title, contents and (in
  the two book-set themes) chapter openings. A stripper that assumes every page
  carries one will notice.
- **Hyphenation** — soft hyphens are inserted from the locale dictionary and the
  hyphen is drawn at the break, hanging in the margin. Extracted text therefore
  ends lines with `-` mid-word, exactly as a real book does.
- **Figures** — vector diagrams draw straight onto the page, so their labels stay
  selectable text; `plate` and `micrograph` are procedural rasters, which is what
  puts real embedded images in the file (and gives cover extraction something to
  find on page 1 of books 1 and 4).
- **Code** — never reflowed, monospaced, on a tinted panel; one listing has lines
  past the measure and one is deeply indented.
- **Awkward cases** (book 4, chapter four) — long words that force hyphenation,
  four footnotes in one paragraph, a seven-column table on a narrow measure,
  accented and Greek characters, a hard page break, and a heading with one line
  after it.
