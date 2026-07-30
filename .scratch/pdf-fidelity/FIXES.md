# PDF fidelity — what was fixed, what was measured, what remains

Companion to the per-book audits in this folder (`01-tidewater.md`, `03-thermal.md`,
`04-kitchen.md`). Everything below is verified against all four fixture books.

## The decision that unlocked it

`PDFExtraction` read `page.attributedString` and nothing else, so it had **no page geometry**.
Without boxes it cannot tell a running head from a heading, a footnote band from body prose, a
left column from a right one, or a real paragraph break from a short line — which is why those
four failures appear in every book's audit.

The measurement that settled the approach: `page.selection(for:)` + `selectionsByLine()` returns
the **same text** `attributedString` does — verified byte-for-byte across all 94 pages of all four
books, zero mismatches — but partitioned into lines that each carry a bounding box. So attaching
geometry is a swap of one function, not a rewrite, and `PDFFontScan`'s character alignment still
holds.

## Verifying without the GUI

`swiftc -O -o probe Freeloader/Import/PDFExtraction.swift Freeloader/Import/PDFFontScan.swift main.swift`

`PDFExtraction.swift` is dependency-free by design ("so it can be exercised from a command-line
harness"), and that is now true in practice. The harness prints either the structured book or the
raw geometric lines. It turns a 3-minute import-and-screenshot loop into a 5-second one, needs no
unlocked screen, and costs nothing — the app's import path fires background wiki generation on
every import, at roughly $0.10–0.16 per chapter.

The harness source is `/tmp/probe/main.swift`; it is worth committing to `Tools/`.

## Fixed and verified

### 1. Furniture is now stripped by position, not by text repetition
`marginBandLines` (`PDFExtraction.swift`). A page's outermost *row* — lines sharing a y range, so
a running head and its folio come as one unit — separated from the text block by a gap several
times the leading, and set no larger than body text.

The old rule keyed on repeated text, which cannot see a letter-spaced head (`T H E   F E R R I T E`
never keys the same as itself) and on a short book never reached its `max(3, pageCount / 8)`
threshold anyway.

**Measured: running-head leaks into body text went from many to zero in all four books.**
The bottom band is only stripped when it reads like a folio (`isFolio`), because footnotes also
sit below the text block and they are content.

### 2. Bare numbers are no longer deleted document-wide
`isPureNumber` was applied to every line anywhere on the page, silently deleting a year on its own
line under a quote, contents folios, and a bar chart's two largest values (Tidewater finding 1 —
its highest-leverage bug). It now only applies in the margin band, or on pages with no geometry.

### 3. Two-column reading order
`readingOrder`. Columns are detected by x-distribution and read left-to-bottom then right; full-width
lines split the page into bands so a spanning title stays above the columns it introduces.

### 4. Footnotes no longer cut sentences in half
`markFootnotes` — small type at the foot of a column, below the last body-size line in that measure.
Notes are **kept**, but held back to the end of the page, and each column keeps its own stack (the
two stacks sit at the same height, so ordering by y alone shuffled them together).

Before — one sentence, spliced by two footnotes across a column break:
> …physically interpretable and stable across **1 The array reported here uses Kestrel TR-880 nodes,
> serials TR880-2211 through TR880-2234…** [footnote 2] … all six boreholes.

After:
> • A three-term drift model, equation (3.5), whose parameters are physically interpretable and
> stable across all six boreholes. Bootstrap intervals on the five free coefficients are reported
> in Table 3.1.

All four bullets are now one intact list.

### 5. Real hyphens survive; hyphenation scaffolding does not
`keepsHyphen` + `isStandaloneWord`. A line-final hyphen is dropped unless **both halves stand alone
as words**.

Spelling the joined form is not sufficient on its own — "reharmonised" is not in the dictionary and
would keep a hyphen it never had. Both-halves-stand-alone separates the cases cleanly:

| Source | Before | After |
|---|---|---|
| waist-high | waisthigh | **waist-high** |
| sand-gravel | sandgravel | **sand-gravel** |
| day-books | daybooks | **day-books** |
| rehar-monised (soft) | reharmonised | reharmonised ✓ |
| mea-surement (soft) | measurement | measurement ✓ |
| monotoni-cally (soft) | monotonically | monotonically ✓ |

Applied at all three join sites (paragraph reflow, heading join, list-item continuation), and the
"keep the hyphen" branch no longer leaves a stray space (`waist- high`).

### 6. Side effect: heading detection improved on the academic paper
With the running head no longer prefixed onto the heading's text line, the paper's **top-level
sections are detected for the first time** — "1. Introduction", "2. Instrumentation and Site",
"3. The Drift Model", "4. Method", "5. Results" were all previously absorbed into body text. This
confirms the root-cause lead in `03-thermal.md`.

## Tried, measured, and deliberately NOT shipped

**Un-tracking letter-spaced text** (`M A R I A N   A U S L A N D E R` → `MARIAN AUSLANDER`).

The text layer gives single spaces everywhere, so word breaks exist only in the geometry. Space
glyphs do carry the signal — in Tidewater, tracking spaces measure 3.04–3.30pt and the word space
measures 9.21pt, a clean separation. But `characterBounds` places the wide space **one glyph early**
(`MARIA|NAUSLANDER`), consistently in Tidewater and Kitchen Sink, while Ferrite's numbers are noise
(a 1.64pt space among 7–8pt ones, and several distinct glyphs reporting identical 10.08pt widths).

Two books agreeing on an off-by-one and a third disagreeing entirely is not enough to place word
breaks on, and a misplaced break is worse than visible tracking. Reverted rather than shipped.

Consequence: title pages still read `T H E R M A L   D R I F T …`. Note this is nonetheless an
improvement — Thermal Drift's title page previously collapsed to *nothing but* the running head;
the title and all three authors are now present, just tracked.

Next thing to try: the PDF content stream's own `TJ` kerning array, via the `PDFFontScan` CG path,
which has the real advances instead of PDFKit's approximations.

## Not addressed — still open, in leverage order

1. **Chapter over-segmentation.** Ferrite is still 31 chapters for a 28-page manual; Thermal Drift
   is now 28 (was 21) because more headings are correctly found but the tier logic still treats
   `1.1 Contributions` as a peer of `1. Introduction`. The fix is in the chapter-tier detection
   (`PDFExtraction.swift` ~`:461-528`): prefer single-level numbering (`^\d+\.`) over `^\d+\.\d+`
   when both are present. Geometry now also offers heading tiers by measured height (17.2 / 12.6 /
   body 10.6 on the paper), which is a better signal than the current 1.4×/1.2× thresholds — note
   `1.1` is only 1.19× body, which is why it was missed.
2. **Paragraph breaks are still length-guessed.** `reflow` breaks on "line ends in punctuation AND
   is shorter than 0.8 × median", so a paragraph whose last line runs full width loses its break.
   The geometry now available gives the real signal: first-line indent (`x=74.0` vs body `x=62.0`
   on the paper).
3. **Tables, figures, equations, captions.** Still entirely unrepresented — `.caption` and `.table`
   remain declared-but-never-produced, and figures/plates are dropped with their labels left as
   debris in the prose. These need new block kinds plus layout and chrome, and are the largest
   remaining body of work.
4. **Attributions glued to the following paragraph** ("— Ruth Vantry, in conversation, October 2016
   A language tells you…").
5. **Code panel horizontal clipping** — long lines run off the panel edge with no wrap or scroll.
6. **Contents pages** render as walls of leader dots.

## Verification status, honestly

- Extractor changes: verified headlessly against all four books, with the before/after evidence above.
- The app **builds clean** and the changes are confined to `PDFExtraction.swift`.
- **Not yet re-verified in the running app**, because the machine's screen locked. Re-importing all
  four books and re-running the screenshot sweep is the remaining check.
- **The Ferrite Runtime audit was never written** — that agent died on a session limit. The other
  three reports are complete; `02-ferrite.md` does not exist.
