# Prototype: a search row that says which chapter

Type: prototype (HITL)
Status: **closed** 2026-07-27 — done, verified live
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

---

## Answer

Built and verified live (commit `8ebc779`). The kicker is now **always chapter-led**, with
the section as a quieter, truncatable tail behind a `›`.

### The ask was `Chapter_Num Chapter_Name`, and measuring the book says don't

The app does hold a `Chapter.index`. But the extracted titles on the real book read:

```
0  Front Matter
1  Chapter 1 · A Pragmatic Philosophy
…
8  Chapter 8 · Pragmatic Projects
9  Appendix A
10 Appendix B
```

The heading heuristic captures whatever the printed heading says, and for a numbered book
that **already includes the book's own number** — which is the number the reader wants,
because it is the one printed in the object they may be holding. Synthesising `index + 1` on
top would render `10 · APPENDIX A` (wrong in exactly the place a number is supposed to help,
since an appendix is not chapter 10) and would say "Chapter 2" twice everywhere else. So no
number is synthesised. The only generated name left is the house fallback
(`"Chapter \(index + 1)"`, `NotesList`'s convention) for a chapter whose title came out
empty — a naming fallback, not a claim about the book's numbering. That is the same refusal
of fake precision that already killed the page number on this row, twice.

This is the ticket-38 habit paying off again: the premise "no chapter number anywhere" was
true of the *app* and false of the *data*.

### The open decisions, as resolved

1. **Shape:** one line, chapter then `›` then section, tail-truncated — so the chapter, the
   thing the row was missing, is never what gets cut. Not two location lines (three tracked
   uppercase lines is too much chrome for a list whose job is to be scanned), and not a
   chapter-as-prefix (indistinguishable from the title itself).
   **The separator matters more than it sounds.** The first build used `·` and it was wrong:
   the chapter titles *contain* a middle dot, so `CHAPTER 2 · A PRAGMATIC APPROACH · 13
   ESTIMA…` read as three peers with no visible boundary. `›` reads as containment, which is
   what the relationship is. Caught by looking at the built row, not by reasoning.
2. **Numbering:** see above — none synthesised; `Front Matter` renders as itself, correctly
   carrying no number.
3. **Repeat per row:** yes, flat list. Sticky chapter grouping reads better for the honest
   common case, but heading hits deliberately sort *first* across the whole book, so they
   cannot live under a chapter group without either breaking the ranking or splitting the
   list into two lists.
4. **Heading hits:** they no longer say it twice. The snippet IS the title, so a chapter-title
   hit's kicker is the bare word `CHAPTER`, and a section-title hit's kicker stops at the
   chapter (`# CHAPTER 6 · WHILE YOU ARE CODING` over *When Should You Refactor?*).
5. **Section title kept**, because it costs nothing when it fits and truncates first when it
   doesn't — plus the full breadcrumb on hover, since a 330pt panel cuts it early behind a
   long chapter title and the row has nowhere else to put it.

### Verified live

Two queries against the real book:

- `estimate` — 2 titles · 35 matches: heading rows read `# CHAPTER 2 · A PRAGMATIC APPROACH`
  over the section title; body rows read `CHAPTER 2 · A PRAGMATIC APPROACH › 13 ESTIMA…`.
- `refactor` — 3 titles · 73 matches, and this is the acceptance case: rows from **Chapter 6**,
  **Front Matter** (`FRONT MATTER › CONTENTS`, correctly numberless) and **Chapter 1** in one
  list, each identifiable at a glance. The same list before this change would have read
  `WHAT OTHERS IN THE TRENCHES…`, `CONTENTS`, `TAKE RE…` — three altitudes, no chapter,
  nothing to tell you which hit was the one you meant.

### Ticket-id collision

A concurrent session shipped unrelated work (`27f48a3`, quote citations as words + a code-block
HOLD) under the name "ticket 39". Per this map's rule the first-filed ticket keeps the number;
that work needs its own id on close.

Status: **closed** 2026-07-27 — done, verified live on an 11-chapter book.
