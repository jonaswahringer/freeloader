# Prototype: a markdown book — the second door into `StructuredBook`

Type: prototype (HITL)
Status: open
Blocked by: —

## Question

The user (2026-07-30): *"importing markdown files, either from FS or from a github repository."*

This ticket is the filesystem half: a `.md` file — or a folder of them — becomes a book on the
shelf. The GitHub half is [ticket 51](51-github-repo-import.md), blocked on this one, because a
fetched repository is a folder of markdown once it lands on disk: 51 adds the fetch, this ticket
owns every question about what a pile of markdown files *means* as a book.

The pitch is that markdown is the anti-PDF. Four tickets of this map (06, 20, 32, 37) are damage
control for a format that renders structure into ink and throws the structure away; markdown
*declares* it. `#` headings, fenced code, `>` quotes, `-` lists — every one arrives labelled, so
the entire heuristic-and-repair estate is not just unnecessary here, it must be **kept away**
from a markdown book, or it will "repair" structure that arrived correct.

## What the codebase already decides for you

- **The seam exists and is exactly one struct wide.** `importPDF` persists nothing but a
  `StructuredBook` — title / author / chapters / sections / blocks
  (`PDFImporter.swift:22-45`, `PDFExtraction.swift:190`). Everything downstream — wiki,
  emphasis, pacing, search, notes, retention, the whole reading surface — consumes
  `Book/Chapter/BookSection/ContentBlock` and never touches the source file again. A markdown
  importer is a **second producer of `StructuredBook`**, not a fork of the pipeline. The
  refactor is lifting the persist half of `importPDF` (lines 26-46) into something both doors
  share.
- **`ContentBlockKind` maps nearly 1:1** (`PDFExtraction.swift:71-80`): fenced code →
  `code` (verbatim mono panel, pause-then-skip playback — all built by ticket 20), `>` →
  `quote`, `-`/`1.` → `bulletList`/`numberedList` with markers in `ContentBlockItem.marker`,
  and markdown tables are the first real producer the `table` placeholder has ever had — or
  stay unproduced, but that's now a choice rather than an inability. Headings are **not
  blocks**: they are `Chapter.title` and `BookSection.title`, which is where the mapping
  question below lives.
- **Blocks store plain `String` text — no inline attributes exist anywhere**
  (`ContentBlockItem`, `PDFExtraction.swift:84-87`). Whatever this ticket decides about
  `**bold**` and `*italic*`, keeping them means new plumbing through the block model, the
  layout engine and the emphasis pass; stripping them costs one line. Decide knowingly.
- **The structure pass is gated per book and must stay off.** `Book.structureRefinedAt`
  (`Models.swift:30-33`) gates `StructureRefiner.ensureStructure` (`StructurePass.swift:603`,
  fired from `LibraryView.swift:732`). Stamping it at import says "structure arrived declared,
  nothing to refine" in the vocabulary the gate already speaks — no new flag.
- **Both entry points filter to PDF by extension**: `allowedContentTypes: [.pdf]`
  (`LibraryView.swift:77`) and the drop target's `pathExtension == "pdf"` filter
  (`LibraryView.swift:809-812`). Note the drop closure already receives arbitrary `URL`s and
  throws the rest away — ticket 51 cares about that.
- **`BookPreparer` is the one caller** (`BookPreparer.swift:242`) and its named stages are
  weighted by *measured* durations shared across launches (`StageWeights`,
  `BookPreparer.swift:110`). Two consequences: markdown's `reading`/`structuring` stages will
  be near-instant, which ticket 28 already survives (420ms caption hold, micro-stages
  skipped); but letting a 40ms markdown import *record* into the same EMA that weights a 5s
  PDF bar would quietly corrupt the calibration. Either don't record markdown runs, or key
  the weights by format.
- **Covers take the generated path for free.** `CoverExtraction.coverPNG` reads PDF page 1 at
  the only moment the source is reachable (`PDFImporter.swift:75-80`); markdown has no page 1,
  so every markdown book gets ticket 24's generated cover (subject icon, wiki-upgraded) —
  a path that already exists and needs nothing. `sourceFileName` stays honest: store the
  file or folder name.
- **Wiki, subject and everything Claude are format-blind** — they consume sections and blocks.
  `ensureWiki`/`ensureSubject` fire on import unchanged.
- **The app has zero third-party dependencies** (no package references in the project). Apple's
  `swift-markdown` is SPM, Apache-2.0 (fine by ticket 38's licence discipline, unlike half of
  what that survey excluded) — but pulling it in ends the zero-dependency property, and
  `AttributedString(markdown:)` is built-in but block-lossy. Hand-rolling the needed subset
  (ATX headings, fences, `>`, lists, paragraphs) is genuinely small. Pick deliberately; say why.
- **The four-book fixture corpus is PDFs** (`Tools/PDFFixtures`, deterministic by design so
  importer drift is visible). A markdown book needs the same guard — a fixture folder in the
  corpus, or this importer's output changes with nobody noticing.

## Open decisions

1. **What a folder is.** One book, presumably — but which files are chapters, and in what
   order? Numeric prefixes (`01-intro.md`) are the common convention; `SUMMARY.md` (mdBook) and
   `mkdocs.yml` are declared orders worth honouring when present; alphabetical is the fallback.
   And which files are *not* content: `LICENSE.md`, `CONTRIBUTING.md`, `node_modules/` — a junk
   filter is part of the mapping, not a nicety. **This decision is the one ticket 51
   inherits wholesale.** A single `.md` file is the degenerate case: one book, headings split
   it.
2. **Heading altitude.** Markdown has six levels; the app has exactly two — chapter title,
   section title — plus body. Single file: `#` → chapter, `##` → section is obvious. Folder:
   is a file a chapter (its `#` the title, `##` → sections), or can a big file hold several
   chapters? And what do `###` and below become — flattened into the section, a bold lead-in
   paragraph, a `box` label? Flattening loses the least and invents nothing; whatever wins,
   the rule must be stated, because ticket 36's spacing invariants and ticket 17's
   ignite/dwell treatment hang off exactly two levels.
3. **The author's bold vs the app's bold.** Markdown prose carries `**emphasis**` the author
   chose; bionic rendering owns bolding as its *reading mechanism* (tickets 04/25/26/29 spent
   five tickets deciding which letters are bold). Author-bold colliding with meaning-weighted
   bold would make the page lie about which words matter. Strip inline emphasis and record the
   loss? Keep italic only (it doesn't compete with the bold channel — but see the plumbing
   fact above)? This is the taste-heavy decision of the ticket.
4. **Links.** Markdown is dense with `[text](url)`. The blocks can only hold the text; ticket
   48 types *bare* URLs and ticket 49 opens them, but a markdown link's URL is markup, not a
   token. Unwrap to text and drop the URL is the cheap default — and it quietly discards
   exactly what 49 wants. Fog if not solved here; don't solve it silently.
5. **Front matter.** YAML `title:`/`author:` when present; `fallbackTitle` from the filename
   already exists (`PDFImporter.swift:21`). A repo's `README.md` often names the book — 51's
   problem, but the parse hook is built here.
6. **Images.** `![alt](path)` — figures are already fog for PDFs, but markdown *knows* where
   the image lives, which the PDF path never did. Minimum: don't let the raw markup reach the
   page; a `caption` block from the alt text is a candidate first producer for that
   placeholder too. Anything more joins the existing figures fog.
7. **What of the PDF gate applies.** `PDFImportError.cannotOpen/locked/scannedOrEmpty` has a
   markdown analogue: not-UTF-8, empty file, a folder with zero content files. The preparation
   card's failure state (ticket 28) is the surface; the error cases need naming.

## Acceptance

The human: import a real multi-file markdown book (the corpus fixture, or ticket 51's first
fetch), watch the preparation card do something honest at markdown speed, and *read* it — code
fences as mono panels, quotes with the italic rule, lists with amber markers, headings that
ignite and HOLD, the wiki generating, search finding, a check-in firing. The reading experience
is the acceptance test precisely because everything downstream claims to be format-blind — this
ticket is that claim's first audit.

Skills: `/prototype`, `/frontend-design` for the import-surface touches (per the map's Notes).

Related: 51 (the fetch this unblocks), 06 (the first door, whose persist half becomes shared),
20 (the block taxonomy and renderer this finally feeds directly), 32/37 (the repair estate that
must stay off — `structureRefinedAt` is the switch), 24 (generated covers), 27/28 (stages,
weights, and the failure card), 25/26/29 (the emphasis machinery decision 3 protects), 48/49
(where markdown links want to go), 38 (the licence discipline for any parser dependency).

## Resolution — built 2026-07-31

Markdown is now the second door into the same stored reading model as PDF. A new
`StructuredBookPersistence` boundary owns `Book`/`Chapter`/`BookSection` creation, and both
importers use it. Markdown stamps `structureRefinedAt` at persist time, so the PDF repair lane
does not spend quota second-guessing declared structure.

The importer deliberately uses a small deterministic parser instead of adding a dependency. It
supports UTF-8 files and folders; YAML title/author; `SUMMARY.md` and `mkdocs.yml` ordering with
numeric/alphabetic fallback; junk files and directories; ATX chapters and sections; fenced code,
quotes, lists, tables, paragraphs, and image-alt captions. Headings below the model's two stored
levels become body leads. Inline bold/italic syntax and link destinations are removed because the
block model cannot represent author styling or targets without colliding with bionic emphasis;
the visible link text remains.

`BookPreparer` now dispatches by source format and stores timing calibration separately for PDF
and Markdown, preserving the existing PDF measurements. The file panel and drag target accept
`.md` files and folders, the command is `Import Book…`, and the shelf names PDFs and Markdown
honestly.

A deterministic fixture and one-command `Tools/MarkdownProbe` guard chapter order and every
typed block kind. The probe also asserts that inline Markdown and link destinations do not leak
into stored text. The macOS Debug build succeeds. Live app verification imported the fixture
folder as *A Declared Book* by Ada Markdown with three ordered chapters and opened it in the real
reader. That live pass caught and fixed doubled raw-regex escapes which had initially left
`[text](URL)` visible; the strengthened probe now covers the failure.

Not built here: GitHub fetching (ticket 51), author inline-style fidelity, link targets, or image
bytes. Those remain explicit follow-ups rather than silent data promises.
