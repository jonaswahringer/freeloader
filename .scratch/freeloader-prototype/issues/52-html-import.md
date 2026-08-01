# Prototype: import a book from a web link

Type: prototype (HITL)
Status: open
Blocked by: — — ticket 50 landed the source-neutral persist seam on 2026-07-31. The remaining
hierarchy choice is a human product decision, not a code dependency.

## Question

The user (2026-07-30): *"be able to import html via links. As reference, check out
https://aosabook.org/en/. The app should be able to parse through the contents and split it
up correctly by fetching the sub-pages. E.g., 'https://aosabook.org/en/v2/distsys.html' as
sub-chapter 'Scalable Web Architecture and Distributed Systems' in Chapter 'Volume 2'."*

Every book on the shelf arrived as a PDF, and a PDF is the *hard* format — four tickets of
font heuristics (06, 20, 32, 38) exist to reconstruct structure a PDF only implies. An HTML
book *states* its structure: `<h2>` is a heading because it says so, `<blockquote>` is a
quote, `<pre>` is code. The ask is to accept a URL, fetch the index, crawl the chapter pages
it links to, and shelve the result as a normal book that every downstream feature (wiki,
retention, search, notes, emphasis) treats identically.

## Measured before filing (2026-07-30, against the live site and HEAD a328302)

**The site.** `https://aosabook.org/en/` is one index page (26KB, static HTML, no JS needed
to read it) with an `<h2>` per collection — *AOSA Volume 1*, *AOSA Volume 2*, *The
Performance of Open Source Applications*, *500 Lines or Less* — plus two non-book `<h2>`s
(*License and Royalties*, *Contributing*) that must not become chapters. Under each
collection heading sits a plain `<table>`: one row per chapter — number, `<a
href="v2/distsys.html">title</a>`, and per-chapter authors linking to anchors on the volume's
intro page. **67 distinct chapter pages** across the four collections (v1: 27, v2: 26, posa:
13, 500L: 1 — the rest of 500 Lines lives off-site). Links are relative to the index.

**A chapter page** (`v2/distsys.html`, 54KB): `<h1>` holding *book title `<br>` chapter
title* joined (needs splitting), `<p class="author">`, then clean prose — 94 `<p>`, 4 `<h2>`
subsections carrying the book's own numbering (*1.1. Principles of Web Distributed Systems
Design*), 11 `<h3>`, 2 `<ul>`, 1 `<table>`, **21 `<figure>` each with an `<img>` and a
`<figcaption>`**, 3 inline MathJax `$…$` spans, HTML entities (`&mdash;`), and outbound
links throughout. Zero `<pre>` here, but other chapters have code. One furniture div: a
cross-promotion banner ("If you enjoy these books…") repeated on every page — the HTML
equivalent of the running headers ticket 06 strips. Volume 2 whole is ~26 chapters ≈ 200K
words — inside the 99K–227K range the PDF pipeline is already verified on.

**The seam in the codebase is exactly one type wide.** `PDFImporter.extractOffMain` returns
`(StructuredBook, Data?)` — structured book plus optional cover PNG — and everything from
`report(.saving)` onward (`PDFImporter.swift:26-46`: persistence into
`Book`/`Chapter`/`BookSection`, `ReadingPosition` seeding, then `BookPreparer.warm`) never
touches PDFKit. An HTML importer is **a second producer of `StructuredBook`**; it does *not*
need `ExtractedLine`, which exists only to feed the font-size heuristics HTML doesn't need.
The coupling to break: `BookPreparer.importAndPrepare` hardcodes `PDFImporter.importPDF`
(`BookPreparer.swift:242`) and takes one `url: URL`.

**What the app has none of:** networking (zero `URLSession`/`WKWebView`/`URLRequest`
anywhere in `Freeloader/` — Claude is a local subprocess), HTML parsing (no third-party deps
at all; `NSAttributedString(html:)` exists but is main-thread-only and flattens structure),
and any `Book` field for a source URL (`sourceFileName: String?` only, `Models.swift:12`).
No sandbox/entitlement blockers — the app is unsandboxed with no entitlements file, and the
site is https so ATS is satisfied.

## What the codebase already decides for you

- **Downstream is free.** `WikiGenerator`, `SubjectClassifier`, retention, search, notes,
  emphasis/keyness, the reading surface — all consume the persisted
  `Book`→`Chapter`→`BookSection.blocks` and never ask where the book came from
  (`LibraryView.swift:726-732` kicks the lanes off the saved `Book`).
- **`ContentBlockKind` already has the vocabulary** (`PDFExtraction.swift:71-80`):
  `paragraph`, `bulletList`, `numberedList`, `box`, `quote`, `code` map one-to-one onto
  `<p>`, `<ul>`, `<ol>`, aside/callout divs, `<blockquote>`, `<pre>`. And `caption`/`table`
  are **placeholder cases nothing has ever produced** — `<figcaption>` and `<table>` are
  sitting right there. Producing `caption` means the renderer meets a kind for the first
  time; check `ColumnLayout` has a treatment rather than a crash.
- **`StructureRefiner` should not run.** Ticket 32's LLM pass exists to fix block types the
  font heuristics guessed. HTML blocks aren't guessed. Running it would spend quota
  second-guessing explicit markup — set `structureRefinedAt` at import (or gate on source)
  so the lane skips these books.
- **The drop target already receives URLs.** `dropDestination(for: URL.self)`
  (`LibraryView.swift:803-816`) filters `pathExtension == "pdf"` — a link dragged from a
  browser arrives at that exact closure today and is declined. The shelf's inline import
  card (ticket 24) is the other natural home for a paste field.
- **Stage timing calibration is global.** `StageWeights` keys measured durations by stage
  name alone in UserDefaults (`BookPreparer.swift:110-161`). A `.reading` stage that is
  sometimes 2s of PDFKit and sometimes 60s of network would poison ticket 27/28's progress
  bar for both formats — either per-format keys or a distinct fetch stage.
- **Cover is import-time or never** (`Models.swift:16-21`) — but the index page *links real
  cover art* (`../static/cover2.jpg`). Fetching it beats the page-1 ink gate; the generated
  fallback (ticket 24) covers sites without one.
- **Two furniture lessons carry over verbatim:** strip what repeats across pages (the banner
  div is this site's running header), and keep word content byte-honest — ticket 32's rule
  that structure work must not alter text applies to entity decoding (`&mdash;` → —) and
  whitespace collapse, which *should* alter bytes but must never drop or reorder words,
  because notes/search/positions all live in word-index space.

## Open decisions

1. **The hierarchy mapping, and the ask has a depth problem.** The user's example maps site →
   Book, *Volume 2* → Chapter, the page → sub-chapter. The model has exactly three levels
   (`Book` → `Chapter` → `BookSection`), so that spends all three before reaching the page's
   *own* structure — distsys's 4 numbered `<h2>` subsections and 11 `<h3>`s would flatten
   into one 8K-word section. It also makes one chapter ≈ a whole volume (~200K words), which
   breaks the wiki lane (per-chapter notes, prompt bounded to ~9K words) and retention
   (per-section check-ins). The alternative that fits the model: **each volume is a Book**
   (*AOSA Volume 2*), each page a Chapter (*1. Scalable Web Architecture and Distributed
   Systems* — the index table's own numbering, per ticket 39's rule of never synthesising
   numbers), each `<h2>` a section. The user's stated example is the ask; this needs settling
   with them, with the numbers above on the table. A middle path — one Book per site,
   chapters titled *Volume 2 · Scalable Web…* — keeps one shelf entry at the cost of a
   67-chapter book.
2. **What a pasted URL means.** Index URL → crawl and build (the ask). But someone will paste
   a *chapter* URL: import that one page as a single-chapter book, walk up to the index, or
   decline with honest copy? And a URL that is neither (no recognisable structure) needs a
   failure story in ticket 28's degrade-in-place card, not an alert.
3. **How general the parser pretends to be.** aosabook's shape — index with links + static
   chapter pages with `<h1>/<h2>/<h3>/<p>/<ul>/<pre>/<blockquote>` — is the target, and it
   is a *common* shape (docs sites, online books). But "import any website" is a different
   product. Where is the line stated? Proposal: any same-host set of static HTML pages
   reachable from a pasted index, structure read from heading tags; JS-rendered sites
   explicitly out (fog). The banner-strip generalises as "strip blocks repeating across ≥N
   pages" — the PDF furniture rule, one abstraction up.
4. **Parsing machinery: first dependency, or none.** Options: hand-rolled tag walker over
   `XMLParser` (real-world HTML is not XML — aosabook is clean but unclosed tags kill it),
   a lenient scanner of our own, or **SwiftSoup as an SPM dependency**. The map had never
   taken a dependency; ticket 38 rejected whole libraries over license terms, and ticket 50
   faces the identical decision for a markdown parser — one dependency policy, decided once,
   there. SwiftSoup is MIT. Decide deliberately, not by default.
5. **Fetching shape and manners.** 26–67 pages: sequential at ~0.5s each is 15–35s of
   `.reading`; light concurrency (4-way) gets Volume 2 under 10s. Timeout, retry-once,
   per-page failure policy (a book missing chapter 12 vs a failed import — lean partial with
   the gap named in diagnostics, `StructuredBook.diagnostics` exists for exactly this),
   and a User-Agent that says who we are. No robots.txt engine for a hand-pasted URL, but
   stay same-host and never fan out past the index's own links.
6. **Figures: the first format that actually has them.** The PDF path drops figures — a
   long-standing fog entry ("figures, tables, images lost in reflow"). Here 21 per chapter
   are one `<img src>` away. Minimum honest move: `<figcaption>` → `caption` block, so the
   reader at least sees *Figure 1.3: …* where a figure was. Actually storing/rendering
   images is a new rendering capability (no image block kind, externalStorage per block,
   layout treatment) — decide whether that is this ticket's scope or stays fog with the
   caption as the down payment. MathJax likewise: `$…$` stays literal text for now, noted in
   diagnostics.
7. **What `Book` remembers about its source.** A `sourceURL` field is a source that *stays
   reachable* after import — which quietly breaks the "import-time or never" assumption
   behind covers, and opens re-import/refresh-from-source as future fog. Ticket 51 faces the
   same provenance decision for repo-born books (URL, ref, fetch date); one field shape,
   shared. Store the URL (cheap, honest, enables everything later) even if nothing reads it
   yet?
8. **The entry affordance.** The menu says "Import PDF…" (`AppCommands.swift:46`); the
   fileImporter is `.pdf`-typed; the drop target declines non-PDFs. Smallest honest surface:
   accept dragged/pasted `http(s)` URLs at the existing drop target + a paste affordance on
   the shelf's import card, and rename the command to "Import…". A URL-entry modal is a
   bigger move; the shelf already has a cool-room import card to extend.
9. **Naming the stages.** `.reading`'s caption is "Reading the pages" — accidentally already
   true for HTML. But a network fetch deserves its own named stage ("Fetching chapters",
   count-driven: *12 of 26*), which ticket 28's bar can show honestly since page count is
   known after the index parse — unlike the PDF path, this stage has a real denominator.

## Acceptance

The human pastes (or drags) `https://aosabook.org/en/` onto the shelf, watches the
preparation card fetch and structure it, and opens the result: chapter list matching the
site's own table of contents (the agreed hierarchy from decision 1), *Scalable Web
Architecture and Distributed Systems* readable with its subsection headings as real cursor
stops, code chapters rendering `<pre>` as code panels, quotes as quotes — and a retention
check-in firing at a section boundary exactly as it would in a PDF book. A second paste of
the same URL must not shelve a duplicate silently.

Skills: `/prototype`, `/frontend-design` (per the map's Notes); `/grilling` for decision 1
before building.

Related: 50 (the markdown importer — the sibling that turns `StructuredBook` into a
multi-producer seam and settles the parser-dependency policy; blocking), 51 (the GitHub
fetch — the other ticket about to open `URLSession`; whichever lands first opens the app's
network door and the other reuses it, and its provenance field should be shared), 06 (the
pipeline this parallels — furniture, reflow, structure), 20/32 (the block vocabulary and the
byte-honesty rule), 24 (the shelf card and generated covers), 27/28 (the preparation stages
and bar this extends), 38 (the survey that priced parsers and licenses), 39 (never
synthesise numbering the source already carries), 49 (which believed itself the first
outbound door — 51 or this ticket now opens it first; update its claim when one lands).

## Resolution — built and live-verified 2026-07-31

The hierarchy decision is now explicit: the site becomes the `AOSA` library collection,
each AOSA volume becomes a normal shelf book, each linked article becomes a chapter, and the
article's `<h2>` headings become reading sections. Ticket 54 added recursive shelf
collections so this preserves the series without turning a whole volume into one oversized
chapter.

`HTMLImporter` is a bounded, dependency-free static HTML crawler. It follows only same-host
chapter-title links from the volume tables, strips fragments, deduplicates repeated links,
and rejects the real index's buy, author, and off-host links. Direct article URLs import as
one single-chapter book. Semantic HTML maps to the existing block vocabulary: paragraphs,
headings, lists, quotes, code, figure captions, and tables. Figure image bytes and
JavaScript-rendered sites remain outside this ticket.

`StructuredBookPersistence` saves the whole plan in one context transaction, grouping the
volume books under `AOSA` and rejecting a repeated volume import. `BookPreparer` has a
separate batch entry point so the existing one-book PDF/Markdown interface stays small. A
link prompt on the shelf drives the path and shows the existing staged preparation card.

Verification uses `Tools/HTMLFixtures/AOSA` and `Tools/HTMLProbe`. The fixture deliberately
contains cover/buy links, duplicate author links, fragments, an off-host link, nested quote
markup, and every supported block kind. The probe also persists `SWE / AOSA / volume book`
in memory and checks duplicate rejection. The final macOS build succeeds. In the running
app, importing the local fixture inside `SWE` produced the nested `AOSA` collection; opening
Volume 2 rendered its heading, prose, quote, lists, code, caption, and table content.

A read-only smoke test against the public index on 2026-07-31 parsed four volumes with
chapter counts `[27, 26, 13, 23]`. The original ticket's measured `500 Lines or Less: 1`
was already stale: the live site now exposes 23 same-host chapters there, and the importer
followed them without a site-specific count table.

The live pass caught and fixed one placement bug: an import started inside `SWE` originally
showed its progress card there but created `AOSA` at the root. Import destination is now
captured when work starts, for HTML collections and PDF/Markdown books alike.
