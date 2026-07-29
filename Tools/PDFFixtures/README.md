# PDFFixtures

Generates the test PDFs in `TestPDFs/`. No external tooling — CoreText sets the
type and CoreGraphics draws the figures and the PDF itself.

```sh
swift run pdffixtures                    # all four books → ../../TestPDFs
swift run pdffixtures /some/dir          # elsewhere
swift run pdffixtures --only academic    # one book
```

## Where things live

| File | What it holds |
|---|---|
| `Document.swift` | the model a book file is written against: `Doc`, `Chapter`, `Block`, `Artwork` |
| `Theme.swift` | page geometry, type scale, palette; the four presets and the font resolver |
| `Markup.swift` | inline markup, typographic quotes and dashes, soft hyphenation, paragraph styles |
| `Renderer.swift` | the typesetter: columns, pagination, footnotes, running heads, contents |
| `Draw.swift` | drawing primitives, the chart palette and mark specs, seeded noise |
| `Artwork.swift` | one renderer per figure kind |
| `Raster.swift` | procedural plates and micrographs |
| `Books/*.swift` | content only — no layout logic |

## Writing a book

A book file is data. Prose carries inline markup:

```
**bold**   *italic*   `mono`   [^a footnote]   ^{sup}   _{sub}
```

Write straight ASCII quotes and `--` / `---` / `...`; they are converted to
curly quotes, en and em dashes, and an ellipsis on the way in. Inside `.code`
nothing is interpreted.

```swift
Chapter(title: "Chapter One: The Line at Kell's Wharf",
        runningTitle: "The Line at Kell's Wharf",
        blocks: [
            .epigraph("...", attribution: "..."),
            .paragraph("...", dropCap: true),
            .heading(level: 1, text: "A section"),
            .figure(.barChart(title: "...", unit: "count", values: [("A", 41)]),
                    number: "Figure 1.2", caption: "..."),
        ])
```

Add the book to the `books` array in `main.swift`.

## Notes on the typesetting

- **Two passes.** The first exists only to count pages and learn where chapters
  open; the second draws, with the folio and the contents page filled in.
- **Footnotes settle per column.** Text is fitted, the fitted range is checked
  for markers, the space they need is subtracted, and the fit is repeated —
  up to four times. Notes never squeeze the text below two lines; past that they
  run into the bottom margin instead, which is what a real page does and what
  keeps the loop terminating.
- **Hyphens are drawn by hand.** CoreText breaks at a soft hyphen but draws
  nothing there, so each line ending on U+00AD gets a hyphen set just past the
  measure. Lines are drawn one at a time rather than with `CTFrameDraw` so that
  hyphen lands next to its line in the content stream — otherwise text
  extraction reads it as a line of its own.
- **Figures have intrinsic heights.** A four-step flow is four boxes tall, not a
  fixed fraction of the measure. A figure that just misses the foot of a column
  shrinks up to a third rather than leaving the page white; past that it moves.
- **Chart colour** follows the four validated categorical slots and the print
  translations of the mark specs (1.5pt lines, r3 markers, hairline gridlines,
  surface gaps and rings) — see `Draw.swift`.
