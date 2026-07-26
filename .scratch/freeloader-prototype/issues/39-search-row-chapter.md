# Prototype: a search row that says which chapter

Type: prototype (HITL)
Status: open, unclaimed
Blocked by: — (33 and 35 both closed)

## Question

The user (2026-07-26): *"Improve the search bar result rows — `Chapter_Num Chapter_Name at
Page` — in the search box."*

Ticket 33 shipped a two-line row: a location kicker over a snippet with the matched run at
full ink. The kicker is the weak half, and the ask names exactly why.

### What the row does today

`SearchResultRow` (`SearchPanel.swift:184-235`). The kicker is one string, chosen like this
(`SearchPanel.swift:222-227`):

```swift
private var location: String {
    if let sectionTitle = hit.sectionTitle, hit.kind != .heading {
        return sectionTitle.uppercased()
    }
    return hit.chapterTitle.uppercased()
}
```

Three consequences, all reader-visible:

1. **A body hit never tells you its chapter.** `SearchHit.chapterIndex` and `chapterTitle`
   are both carried (`BookSearch.swift:107-135`) and neither reaches the eye for a hit in a
   titled section. In a 16-chapter book, "MEASURE TWICE" does not tell you where you are
   about to be sent.
2. **The kicker silently changes meaning between adjacent rows.** A section with a title
   shows the section; a section without one shows the chapter. Untitled sections are a
   first-class case, not an edge one — ticket 37 measured 9 of 237 sections untitled, 8 of
   them legitimate chapter openers — so a chapter's opening hit and its later hits render at
   different altitudes with nothing marking the switch.
3. **No chapter number anywhere.** The app has one (`Chapter.index`, `Models.swift:65`) and
   uses it in prose in three other places (`ContextAssembler.swift:67`,
   `WikiGenerator.swift:234`, `LibraryView.swift:368`) but not here.

### The page number is ruled out, and this is why

**Decided with the user (grilling, 2026-07-26): drop the page, show chapter number + name.**
The page is not a design choice that was skipped — it is not recoverable:

- `ExtractedLine.page` exists (`PDFExtraction.swift:37`) and is used **only** as a heuristic
  input during import: running-header detection counts distinct pages per repeated line
  (`PDFExtraction.swift:334-345`, which explicitly *discards* bare page numbers at `:339`),
  and consecutive heading lines merge only when on the same page (`:369-388`).
- The page is dropped at the structuring boundary. `StructuredSection`/`StructuredChapter`/
  `StructuredBook` (`PDFExtraction.swift:168-183`), `ContentBlock` (`:78-89`) and
  `ContentBlockItem` (`:73-76`) have no page field. The moment lines become blocks the source
  page is gone.
- **No SwiftData model has a page field** — not `Book`, `Chapter`, `BookSection`,
  `ReadingPosition`, `Note`, `DiscussionThread` or `RetentionResult`. Every anchor in this app
  is `(chapterIndex, sectionIndex, wordIndex)`.
- **The source PDF is unreachable after import** (`Models.swift:14-20` — only
  `sourceFileName` is kept), so it cannot be recovered lazily either.
- The reading surface has no page *concept*: ticket 13 replaced pagination with one
  continuous column (`ReadingView.swift:9-10`). Every surviving `page*` identifier in the
  reading layer is viewport geometry (`pageArea`, `ColumnLayoutSpec.pageWidth`,
  `ReadingViewportMemory.pageWidth`), not a page number.

So a real page number costs new extraction plumbing, a persisted field on blocks, **and a
re-import of every book already on the shelf**. Rejected here; kept as fog. A synthetic
word-count "page" was also rejected — it would not match a physical copy, which is the only
reason to want a page in the first place, and the shelf already refuses fake precision on
exactly this ground (`LibraryView.swift:24`).

### Open decisions

1. **The breadcrumb's shape.** `4 · YOU CAN'T WRITE PERFECT SOFTWARE` loses the section
   title that today's row does show when it has one. Does the row become two location lines
   (chapter above, section below the snippet), one line with a separator
   (`CH 4 · MEASURE TWICE`), or does the chapter ride as a quiet prefix on the existing
   single line? Three uppercase 10pt tracked lines in a 330pt panel is a lot of chrome for a
   list whose job is to be scanned; the snippet is the thing being read.
2. **Number formatting, and the chapters that resist it.** `Chapter.index` is 0-based and
   displayed +1 elsewhere. But chapter 0 is frequently `"Front Matter"`
   (`PDFExtraction.swift:430`), which is not chapter 1 in any book's own numbering, and
   `closeChapter(nextTitle:)` can produce an **empty** title (`:441-447`). Does a number get
   suppressed for front matter, and what does an empty chapter title render as?
   `NotesList.swift:89-92` already has the house fallback (`"Chapter \(index + 1)"`); the
   search panel has no equivalent.
3. **Does the chapter repeat on every row?** 200 rows from one chapter would print the same
   breadcrumb 200 times. A grouped list with sticky chapter headers is the alternative, and
   it reads better for the honest common case (`the` matches 6,382 times — ticket 33) but
   costs the flat-list simplicity and complicates the landed-row highlight.
4. **Heading hits.** They already sort first and wear a `number` glyph
   (`SearchPanel.swift:192-196`). If every row now carries a chapter breadcrumb, a heading hit
   whose text *is* the chapter title says it twice.
5. **Whether the section title is worth keeping at all.** It is the one piece of context the
   row has today. Ranking is reading order within body hits, so a reader scanning the list is
   already moving through the book — the chapter may be the only altitude that helps.

Acceptance is the human, on a real 11-chapter book, running a query that hits several
chapters and being able to tell from the list alone which hit is the one they meant.

Skills: `/frontend-design`, `/ios-taste` (per the map's Notes).

Related: 33 (the panel, the hit model, the ranking), 35 (what "matches" means), 24 (the
`LibraryPalette` this panel borrows, and the fake-precision precedent).
Fog it feeds: PDF page numbers as a citation anchor.
