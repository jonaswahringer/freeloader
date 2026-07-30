# Shared context — PDF fidelity audit (2026-07-30)

Freeloader is a SwiftUI macOS reading app: it imports a text-based PDF, re-types it into
structured blocks, and re-renders it as a paced "bionic" reading column. This audit compares
**the original PDF** against **what the app actually shows**, for each of the four fixture books.

## Where the evidence is

| Thing | Path |
|---|---|
| Source PDFs | `/Users/minj/Projects/freeloader/TestPDFs/NN-*.pdf` |
| Ground-truth page renders (2×, one PNG per page) | `/tmp/flkit/truth/NN-<slug>-pNN.png` |
| Raw PDFKit text layer, per page | `/tmp/flkit/raw/NN-<slug>.txt` (pages delimited by `########## PAGE n ##########`) |
| **In-app screenshots** (what the reader sees) | `/tmp/flkit/app/<book>/chNN-MM.png` — `chNN` = the app's chapter index (1-based, as the app numbered them), `MM` = successive scroll positions down that chapter |
| What the importer stored (chapters → sections → typed blocks) | `/tmp/flkit/dumps/<book>.txt` |
| Fixture source (the *intent* — what each element was meant to be) | `/Users/minj/Projects/freeloader/Tools/PDFFixtures/Sources/pdffixtures/Books/` |

App screenshots were taken at 1300×1040 with the default font size and the default dark
"warm paper" palette, scrolling top-to-bottom through every chapter. The pacing cursor was
never played, but an already-read trail highlight follows wherever the cursor sits.

## Pipeline map (cite these when reporting)

- Extraction, furniture stripping, hyphen repair, heading heuristics, block typing:
  `Freeloader/Import/PDFExtraction.swift`
  - line/style extraction `:264-316`, normalize `:323-336`
  - scanned/locked gate `:202-238` (median <200 chars/page ⇒ rejected)
  - body size = char-weighted mode `:375-377`
  - furniture/running-head strip `:387-394`, `furnitureKey` `:563-567`
  - hyphenation repair `:556-561` (headings) and `:593-616` (`reflow`)
  - `isHeading` `:411-419` (size ≥ body×1.4, or bold and ≥ body×1.2)
  - chapter tier detection `:461-528`
  - paragraph reflow break heuristic `:593-616`
  - block typing `block(for:)` `:706-751`, `blockify` `:762-837`
    - code `:687-690` / `looksLikeCode` `:679-685`, lists `:620-643`,
      box `:649-668`, quote opens only on italic `:827`
  - `promoteCitations` `:853-870`, `coalesce` `:895-907`
  - `ContentBlockKind` `:71-80` — **`.caption` and `.table` are declared but never produced**
- Font traits (bold/italic/mono) from a CG content-stream scan: `Freeloader/Import/PDFFontScan.swift`
- Optional post-import LLM re-typing pass: `Freeloader/Import/StructurePass.swift`
- Cover extraction (page 1 only): `Freeloader/Import/CoverExtraction.swift`
- Blocks → laid-out lines: `Freeloader/Reading/ChapterBuilder.swift`, then
  `Freeloader/Reading/ColumnLayout.swift` — the per-block-kind layout switch is at `:1226-1325`
- Chrome (box card, quote rule, code panel, list marker): `Freeloader/Reading/ColumnView.swift:518-570`
- Palette: `Freeloader/Reading/ReadingView.swift:47-130`

Known by construction, before any inspection: **figures, images, vector diagrams, equations and
tables have no representation at all** in the import path, and footnotes have no concept.
Confirm how that actually manifests on screen rather than restating it.

## Caveat

A background LLM pass (`StructureRefiner`) re-types a few "doubtful" blocks after import.
It had completed for Tidewater, Thermal Drift and The Kitchen Sink at dump time, but **not**
for The Ferrite Runtime. Screenshots were taken while it may still have been running, so a
screenshot and the dump can disagree by a block or two. Flag any such disagreement rather
than assuming one is wrong.
