# Book format v1

An imported book is one JSON document. Importers write it; the apps and the AI
relay read it. It never changes after import: notes, threads and reading
positions are stored elsewhere and point into it.

| Part | Where |
| --- | --- |
| Types and runtime schema | [`packages/core/src/format/schema.ts`](../packages/core/src/format/schema.ts) |
| JSON Schema, generated from it | [`packages/core/schema/book-v1.schema.json`](../packages/core/schema/book-v1.schema.json) |
| Rules a schema can't express | [`packages/core/src/format/validate.ts`](../packages/core/src/format/validate.ts) |

## Shape

```
Book
├─ formatVersion 1, id, title, author?
├─ source      format, contentHash, name?
├─ importer    name, version
├─ diagnostics code, severity, message, page?, count?
└─ chapters    id, title, role ("front" | "body")
   └─ sections id, title?, level
      └─ blocks id, kind, label?, language?, headerRows?, page?
         └─ items text, marker?, depth?, spans?, cells?
```

- **Block kinds:** `paragraph`, `bulletList`, `numberedList`, `quote`, `box`,
  `code`, `verse`, `equation`, `caption`, `table`, `footnote`.
- **Items** are what a block is made of: list entries, code lines, verse lines,
  table rows, or the paragraphs of a quote. A paragraph, equation or caption has one.
- **`marker`** is the printed bullet or number. A list item without one
  continues the item before it. `depth` is the nesting level, missing at the top.
- **`label`** is what names a block in print: `Figure 2.1`, `(3.1)`, `NOTE`, or
  who a quote is from.
- **`cells`** are ranges into the row's `text`, where cells are separated by a tab.
- **`spans`** are `strong`, `emphasis`, `code`, `superscript`, `subscript`,
  `noteRef` and `link`. A link has either `href` (outside) or `target` (an id in
  this book). Spans are sorted by start and may nest.
- **`level`** is 1 for the largest heading below a chapter, and 0 for the
  untitled section before the first heading.
- **`diagnostics`** record what the importer dropped or was unsure of.

## Positions

All offsets count **UTF-16 code units**, as JavaScript and Kotlin strings do.
Swift needs `String.utf16`. An offset never falls inside a surrogate pair.

A place in a book is `{ blockId, offset }`. The offset runs over the block's
items joined with a line feed (`blockText`). `resolveAnchor` finds it again.

## Ids

The same source gives the same ids on every import and every device.

- A block id is a hash of the block's text. It depends on neither position nor kind,
  so adding, moving or removing other blocks doesn't change it.
- When a text occurs more than once, the first keeps the plain id and later ones
  are numbered in reading order.
- When a block's own text changes, its id changes. Anchors to it are then not
  found, which an app can show, instead of silently pointing at other words.
- Chapter ids hash the title. Section ids hash the chapter and section title.
- The book id comes from `contentHash`, the SHA-256 of the source bytes. For a
  folder it covers the sorted hash and path of each file.

One limit: if text repeats and an *earlier* copy is removed, the later copies
move up one number.

## Versions

`formatVersion` goes up when a reader of the old version would misread a book.
`parseBook` refuses versions it doesn't know. `importer.version` goes up when the
same source can give different output; the book can then be imported again.
