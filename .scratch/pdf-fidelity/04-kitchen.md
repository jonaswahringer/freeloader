# 04 — The Kitchen Sink: PDF fidelity audit

Source: `TestPDFs/04-kitchen-sink-specimen.pdf` (18 pages, field-guide theme).
Fixture intent: `Tools/PDFFixtures/Sources/pdffixtures/Books/KitchenSink.swift`.
Evidence: truth renders `/tmp/flkit/truth/04-kitchen-sink-specimen-pNN.png`,
raw text `/tmp/flkit/raw/04-kitchen-sink-specimen.txt`,
app screenshots `/tmp/flkit/app/04-kitchen/chNN-MM.png`,
importer dump `/tmp/flkit/dumps/04-kitchen.txt`.

Screenshot → chapter mapping (the file names are off by one from the app's own
chapter counter; the status bar in each shot is authoritative):

| Files | App status bar | Content | Truth pages |
|---|---|---|---|
| `ch01-01…06` | Ch 2 of 5 | Chapter One: Type Specimens | 3–5 |
| `ch02-01…05` | Ch 3 of 5 | Chapter Two: Figures and Diagrams | 6–12 |
| `ch03-01…05` | Ch 4 of 5 | Chapter Three: Code, Tables and Numbers | 13–15 |
| `ch04-01…06` | Ch 5 of 5 | Chapter Four: Awkward Cases | 16–18 |
| `ch05-01…06` | — | **byte-identical duplicates of `ch04-*`** (`md5 ch04-01.png == ch05-01.png == 4c752ee6…`) | — |

The app's "Front Matter" chapter (title page + contents) was never screenshotted;
its failures below are read from the dump only and are marked as such.

---

## Summary

This fixture labels every element with what it is meant to be, so each verdict is
checkable. The honest headline: **prose survives, structure does not.**

What the app gets right, and must not regress: block quotations (rule + italic),
callout cards with their uppercased label, bullet lists with a hanging indent,
level-one headings, hyphenation repair across line breaks, and the full
non-ASCII repertoire (Greek, accents, maths operators, en/em dashes, ellipsis).

What is broken, in rough order of how much it costs the reader:

- **Running heads leak into the body on 6 of 18 pages.** The reader hits
  `T Y P E S P E C I M E N S Page 4 of 18` mid-sentence. Chapter Two, which has
  six pages of running heads, is stripped correctly — the bug is specifically that
  a running head appearing on only **two** pages falls below the repeat threshold.
- **Heading tiers two and three are never detected.** Every sub-heading in the
  book is swallowed into the surrounding paragraph, so a nine-block chapter reads
  as three enormous paragraphs. Tier three was designed to be marginal; tier two
  was not, and it fails too.
- **Every table, every chart and every diagram is dissolved into run-on prose.**
  `Run Pages Words Figures Notes Time (s) KB 1 18 4,812 8 15 2.9 612 2 22 5,140 …`
  is what the reader sees where Table 4.1 should be.
- **Both raster plates are gone**, with no placeholder — the caption text is the
  only trace.
- **Long code lines are clipped at the right edge of the panel** with no wrap, no
  shrink and no horizontal scroll: characters are unrecoverable on screen.

Nine findings are blockers, eight major, four minor.

---

## Specimen verdict table

Every specimen the fixture labels, in book order.

### Front matter (dump only — no screenshots)

| Specimen | Intended | Actual | Verdict |
|---|---|---|---|
| Cover plate (`.plate(seed: 90210)`) | Forest-mood raster cover | Not verifiable from this evidence set | untested |
| Title / subtitle | Title page | Subtitle typed as a `<quote>`; title lost into chapter title | minor |
| Byline `FREELOADER FIXTURES` (letter-spaced) | Small caps byline | Body paragraph reading `F R E E L O A D E R F I X T U R E S A Freeloader test fixture · generated from source, not scanned` | **minor** (F16) |
| Table of contents (truth p02) | 4 clean entries with dot leaders | One 221-word paragraph of `· · · · · ·` runs with the entries buried inside | **major** (F16) |

### Chapter One — Type Specimens (truth p03–p05, `ch01-*`)

| Specimen | Intended | Actual | Verdict |
|---|---|---|---|
| Epigraph | Italic quote, indented | Quote block with left rule and italic — correct | ✅ |
| Epigraph attribution `— the compositor, unsigned` | Right-aligned attribution under the quote | First words of the next body paragraph (`ch01-01.png`) | **major** (F10) |
| Drop cap `T` | Three-line drop cap | No drop cap; paragraph opens flush | minor (F17) |
| Body paragraph, first-line indent | Indent on 2nd+ paragraphs | Paragraphs 1 and 2 merged into one block | major (F10) |
| `*italic*` / `**bold**` / `***both***` | Three distinct inline faces | All flattened to one face; only the bionic prefix-bolding varies (`ch01-01.png`) | **major** (F20) |
| `` `monospace for identifiers` `` | Inline mono run | Promoted to a full-width **code panel**, cutting the sentence in half (`ch01-01.png` / `ch01-02.png`) | **major** (F13) |
| `10^{-6} m`, `CO_{2}`, `T_{max}` | Super/subscripts | `10-6 m, CO2, Tmax` (`ch01-02.png`) | **major** (F14) |
| `Superscripts` broken across the code panel | Word rejoined | `Super-` trapped in the code panel; next paragraph starts `scripts and subscripts ride the same line` | **major** (F13) |
| Heading level 1 `A level-one section heading` | Largest sub-chapter tier | Rendered as a heading (`ch01-02.png`) | ✅ |
| Heading level 2 `A level-two sub-heading` | Bold, clearly above body | Inline body text: `…foot of a column. A level-two sub-heading Level two sits a step down:` (`ch01-02.png`) | **blocker** (F2) |
| Heading level 3 `A level-three run-in heading` | Bold italic, barely above body | Inline body text (`ch01-03.png`) | **blocker** (F2) |
| Block quotation | Smaller, indented, left rule | Correct — rule, italic, indent (`ch01-03.png`) | ✅ |
| Quote attribution `— Hilde Marchetti, *Notes on the Page*, 1974` | Attribution line | Opens the next paragraph, asterisks shown literally (`ch01-03.png`) | **major** (F10) |
| Bulleted list, 3 items | Markers in margin, hanging indent | Correct — three `•` items, wrap holds the indent (`ch01-04.png`) | ✅ |
| Numbered list, 3 items | `1.` `2.` `3.` each on its own line | One item marked `1.` whose text begins `2. 3. Numbered items are for sequences: do this first. Then this…` (`ch01-04.png`) | **major** (F12) |
| Definition list, 3 terms | Bold term, hanging definition | Terms and definitions torn apart and reordered across three blocks (`ch01-04/05.png`) | **blocker** (F6) |
| Verse, 4 lines | Line breaks preserved, never reflowed | Reflowed into the preceding paragraph; last line becomes a `–` bullet item (`ch01-05.png`) | **blocker** (F8) |
| Ornament `⁂` + rule | Centred ornament | Glyph appears mid-paragraph inside the verse bullet (`ch01-05.png`) | minor (F17) |
| Callout `NOTE` | Tinted card, accent rule, label | Correct — card, `NOTE` label, tint (`ch01-05/06.png`) | ✅ |
| Footnotes 1 and 2 | Foot of the column, small type | Full-size body paragraphs mid-chapter (`ch01-02/03.png`, `ch01-05.png`) | **major** (F11) |
| Running heads p4, p5 | Stripped | `T Y P E S P E C I M E N S Page 4 of 18` and `… Page 5 of 18` in the body | **blocker** (F1) |

### Chapter Two — Figures and Diagrams (truth p06–p12, `ch02-*`)

| Specimen | Intended | Actual | Verdict |
|---|---|---|---|
| Plate 1 (raster, truth p06) | Embedded image | Absent; no placeholder (`ch02-01.png`) | **blocker** (F4) |
| Plate 1 caption | Centred caption under image | Runs on from the opening paragraph: `…for a reader to find. Plate 1. A raster plate: procedural, seeded…` | **major** (F21) |
| Figure 2.1 flow diagram | Vector boxes with labels | `Open the file Extract the text layer No text layer: stop and report a scanned document Strip running heads Detect headings Emit typed blocks` (`ch02-01.png`) | **blocker** (F5) |
| Figure 2.2 bar chart | Bars with value caps | `Pages by element type count Prose Figures Tables Code Verse` — all five values (41/18/9/14/3) dropped as bare numerals by furniture stripping | **blocker** (F5) |
| Figure 2.3 line chart | Two named series | `Import time by document length Extraction Structuring Extraction Structuring 10k 25k 50k 75k 100k 150k 200k 250k` (`ch02-02.png`) | **blocker** (F5) |
| Figure 2.4 scatter | Points + fit line | Axis label `Detected (%)` promoted to a **code panel** (`ch02-02.png`); rest is `1 1.10 1.20 1.30 1.40 1.50 1.60 Size ratio to body text` | **blocker** (F5) |
| Figure 2.5 pie | Rim labels + % | `Where import time goes Persistence 10% Font scan 17% Text extraction 46% Structuring 27%` (`ch02-02/03.png`) | **blocker** (F5) |
| Figure 2.6 heatmap | 4×4 grid with key | `Chapter 99 98 97 99 Level 1 96 94 91 95 Level 2 88 90 79 86 Level 3 54 61 38 49 38 99` (`ch02-03.png`) | **blocker** (F3/F5) |
| Figure 2.7 sequence | Lifelines + messages | Actors as a paragraph; messages split into two **code panels** (`import(url)` / `extract()`, `structure()` / `save(book)`) and one unmarked list (`strip furniture lines`) (`ch02-03.png`) | **blocker** (F5) |
| Figure 2.8 state machine | Circle layout | `Idle word play nudge Held Reading section end play scroll Paused` (`ch02-04.png`) | **blocker** (F5) |
| Figure 2.9 layers | Shaded rows | `Reading view Notes Discussion Chapter layout engine Pacing engine Content blocks PDF extraction` (`ch02-04.png`) | **blocker** (F5) |
| Figure 2.10 timeline | Dates in margin | `Day 1 Import pipeline lands, heuristics only Day 4 Typed content blocks…` (`ch02-04/05.png`) | **blocker** (F5) |
| Figure 2.11 Venn | Two labelled sets | `Detected by font size Both Detected by position` (`ch02-05.png`) | **blocker** (F5) |
| Plate 2 micrograph (truth p12) | Greyscale image + scale bar | Image absent; only `200 µm` survives, mid-paragraph (`ch02-05.png`) | **blocker** (F4) |
| Figure captions 2.1–2.11 | Centred, caption size | All run into the surrounding prose at body size | **major** (F21) |
| Running heads p7–p12 | Stripped | **Correctly stripped** — no `F I G U R E S A N D D I A G R A M S` anywhere in `ch02-*` | ✅ |

### Chapter Three — Code, Tables and Numbers (truth p13–p15, `ch03-*`)

| Specimen | Intended | Actual | Verdict |
|---|---|---|---|
| Listing 3.1 (swift) | Panel, indented, `swift` top-right | Panel present, but every line flush-left and `swift` inserted **as a code line** between `var page: Int` and `}` (`ch03-01/02.png`) | **major** (F9) |
| Listing 3.2 (python) | Panel, wraps/shrinks to measure | Line 2 clipped: `…if len(l.text) > minir` runs off the panel edge (`ch03-02.png`) | **blocker** (F7) |
| Listing 3.3 (sql) | Panel, breaks across pages | Panel ends at `HAVING SUM(word_count) > 80` + `sql`; the tail `ORDER BY words DESC;` is ejected into body prose after the running head (`ch03-03.png`) | **major** (F15) |
| Listing captions 3.1–3.3 | Caption size, above panel | Full-size body paragraphs (`ch03-01/02.png`) | minor (F21) |
| Table 3.1, 5 cols × 4 rows | Ruled table | `Title Words Pages Extract (s) Structure (s) Tidewater 99,410 312 2.9 1.1 The Ferrite Runtime 144,880 408 4.1 1.8…` (`ch03-03.png`) | **blocker** (F3) |
| Formula (3.1) | Centred, numbered right | Quote block with left rule: `WPMeffective = WPMnominal × (1 - δdifficulty) − pheading (3.1)` (`ch03-03/04.png`) | **major** (F14) |
| Formula (3.2) | Centred, numbered right | Same, with `(3.2)` orphaned onto its own line (`ch03-04.png`) | **major** (F14) |
| Callout `WARNING` | Tinted card | Card renders correctly — but **swallows Table 3.2 and a running head** into itself (`ch03-04/05.png`) | ✅ card / **blocker** contents (F3) |
| Table 3.2, 8 rows across a page break | Ruled table, header repeated | `Kind Detected from Reflowed paragraph default yes bulletList leading marker glyph per item…` inside the WARNING card (`ch03-04.png`) | **blocker** (F3) |
| Running heads p14, p15 | Stripped | `C O D E , T A B L E S A N D N U M B E R S Page 14 of 18` (`ch03-03.png`) and `… Page 15 of 18` (`ch03-04.png`) | **blocker** (F1) |

### Chapter Four — Awkward Cases (truth p16–p18, `ch04-*` = `ch05-*`)

The torture chapter, specimen by specimen as requested.

| Specimen | Intended | Actual | Verdict |
|---|---|---|---|
| **Long words forced to hyphenate** | `pre-/cisely`, `electroencephalographi-/cally`, `Typog-/raphy` rejoined | **All rejoined correctly**: `precisely`, `electroencephalographically`, `deinstitutionalisation`, `antidisestablishmentarianism`, `Typography` all whole (`ch04-01/02.png`) | ✅ |
| **Four footnotes in one paragraph** | Markers superscript; notes at column foot | Markers glued to the word: `problem.4`, `column,5`, `into,6`, `pass.7`. Note 4 is a body paragraph; notes 5, 6, 7 are wrapped in a **box card** as if they were a callout (`ch04-02/03.png`) | **major** (F11) |
| **Seven-column table on a narrow measure** | Table 4.1, 7 cols × 4 rows | `Run Pages Words Figures Notes Time (s) KB 1 18 4,812 8 15 2.9 612 2 22 5,140 11 18 3.4 744 3 17 4,003 6 12 2.6 498 4 31 7,225 14 24 4.8 1,020` as prose (`ch04-03.png`) | **blocker** (F3) |
| **Accented and Greek characters** | `Grüße`, `naïve façade`, `Æthelred`, `Ångström`, `œuvre`, `piñata`, `α β γ Δ λ σ μ ω`, `∑ ∫ √ ∂`, `≤ ≥ ≠ ≈`, en/em dash, `…` | **All render correctly** (`ch04-02.png`) | ✅ |
| **A hard page break** | Chapter continues on a fresh page | Ignored — no visual break. The reader instead gets `A W K W A R D C A S E S Page 18 of 18` where the break was (`ch04-05/06.png`) | minor (F17) + blocker (F1) |
| **A heading with only one line after it** | `A heading with almost nothing after it` as a level-2 heading, then `One line.` | One body paragraph: `A heading with almost nothing after it One line.` (`ch04-05.png`) | **blocker** (F2) |
| Listing 4.1 (long lines) | Listing shrinks so the widest line fits | Clipped at the panel edge: `…(chapterIndex: chapter, sectionInde` / `…FetchDescriptor<ReadingPositi` / `…deliberately past the ` (`ch04-04.png`) | **blocker** (F7) |
| Listing 4.2 (deep indentation) | "Indentation is never trimmed" | Every line flush-left; `rust` injected mid-listing after `print!(" ");` (`ch04-04.png`) | **major** (F9) |
| Listing 4.2 caption | Caption text | Rendered as a **box card**, unlike listings 3.1–3.3 which are plain paragraphs (`ch04-04.png`) | minor (F21) |
| Chapter-4 level-1 headings | Three headings | `Hyphenation and long words`, `Wide tables and long code lines`, `After a hard page break` all detected (`ch04-01/03/05.png`) | ✅ |
| Level-2 `Characters beyond the alphabet` | Sub-heading | Inline: `…hyphen in the middle of it.3 Characters beyond the alphabet Text is not only ASCII:` (`ch04-02.png`) | **blocker** (F2) |
| Closing quote + attribution | Quote block, `— a maintainer, after the fact` | Not a quote; merged into the body paragraph. The attribution opens the next paragraph and runs straight into footnote 8 (`ch04-05/06.png`) | **major** (F10) |
| Running heads p17, p18 | Stripped | `A W K W A R D C A S E S Page 17 of 18` (`ch04-03.png`), `… Page 18 of 18` (`ch04-05/06.png`) | **blocker** (F1) |

---

# Findings

## F1 — Running heads leak into the body on 6 of 18 pages

**Severity: blocker**

**Evidence**

Six leaks, all reproducible in the dump and on screen:

| Truth page | Leaked string | Screenshot |
|---|---|---|
| p04 | `T Y P E S P E C I M E N S Page 4 of 18` | `ch01-03.png` |
| p05 | `T Y P E S P E C I M E N S Page 5 of 18` | `ch01-05.png`, `ch01-06.png` |
| p14 | `C O D E , T A B L E S A N D N U M B E R S Page 14 of 18` | `ch03-03.png` |
| p15 | `C O D E , T A B L E S A N D N U M B E R S Page 15 of 18` | `ch03-04.png`, `ch03-05.png` |
| p17 | `A W K W A R D C A S E S Page 17 of 18` | `ch04-03.png` |
| p18 | `A W K W A R D C A S E S Page 18 of 18` | `ch04-05.png`, `ch04-06.png` |

Chapter Two's running head (`F I G U R E S A N D D I A G R A M S`, pages 7–12)
is **correctly stripped** and appears nowhere in `ch02-*`.

**What the reader sees**

Mid-paragraph, without warning, the prose stops making sense:

> `1 Footnotes are numbered continuously through the document and are set at the foot of the column that referenced them, not gathered at the back.`
> `T Y P E S P E C I M E N S Page 4 of 18 A level-three run-in heading Level three is deliberately marginal…` (`ch01-03.png`)

In `ch04-03.png` the leak gets its own block and the pacing trail highlights it,
so the reader is paced word-by-word through `A W K W A R D C A S E S Page 17 of 18`.
In `ch03-04.png` it lands *inside* the WARNING callout card.

**Likely cause** (confident)

`PDFExtraction.swift:385` — `let repeatThreshold = max(3, pageCount / 8)`. For an
18-page document this is 3. `isFurniture` (`:387-394`) then requires the
digit-normalised `furnitureKey` (`:563-567`) to appear on **at least 3 distinct
pages**. `type specimens page # of #` occurs on exactly 2 pages (4 and 5);
`code, tables and numbers page # of #` on 2 (14, 15); `awkward cases page # of #`
on 2 (17, 18). `figures and diagrams page # of #` occurs on 6 and therefore clears
the bar — which is precisely why one chapter of four is clean.

The size fallback at `:392` (`l.size < bodySize * 0.75 && pages >= 3`) does not
save it either: the running head is set at roughly 0.8× body.

**Suggested fix**

Recognise the running-head *shape* rather than relying only on repetition count:
a short line, first or last on its page, that matches a folio pattern
(`page \d+ of \d+`, a bare trailing/leading numeral, or a key that repeats on ≥2
pages *and* sits at the same page-relative position). Failing that, lower the
per-key threshold to 2 when the key contains a normalised digit group (`#`) —
that alone clears all six leaks here without touching real prose. Also strip the
letter-spacing artefact so `T Y P E S P E C I M E N S` can be matched against
chapter titles the app already knows.

---

## F2 — Heading tiers two and three are never detected

**Severity: blocker**

**Evidence**

Five headings in this book are silently absorbed into body text:

- `A level-two sub-heading` → `ch01-02.png`: `…never left stranded alone at the foot of a column. A level-two sub-heading Level two sits a step down: still bold…`
- `A level-three run-in heading` → `ch01-03.png`: `…Page 4 of 18 A level-three run-in heading Level three is deliberately marginal…`
- `Characters beyond the alphabet` → `ch04-02.png`: `…hyphen in the middle of it.3 Characters beyond the alphabet Text is not only ASCII: Grüße aus Köln…`
- `A heading with almost nothing after it` → `ch04-05.png`: `A heading with almost nothing after it One line.` (the whole block)
- Level-one headings, by contrast, are detected everywhere (`ch01-02.png`, `ch04-01.png`, `ch04-03.png`, `ch04-05.png`) — see truth p03 and p17 for the intended contrast.

Confirmed in `/tmp/flkit/dumps/04-kitchen.txt`: Chapter One has 2 sections where
the fixture defines 4 heading-delimited regions; Chapter Four's
`A heading with almost nothing after it` sits inside a `<paragraph>` (dump line 218).

**What the reader sees**

The chapter's navigation structure disappears. In the app's chapter/section list,
Chapter One offers two entries (`None`, `A level-one section heading`) where the
book has four tiers. On the page, a heading becomes an unpunctuated collision
between two sentences — the reader parses `…at the foot of a column. A level-two
sub-heading Level two sits a step down` as one run-on thought.

**Likely cause** (confident)

`isHeading` at `PDFExtraction.swift:411-419`:

```
if l.size >= bodySize * 1.4 { return true }
if l.bold && l.size >= bodySize * 1.2 { return true }
```

Level two is bold at roughly 1.15× body; level three is bold-italic at roughly
1.05× body. Both fall under the 1.2× bold gate. The fixture's own Figure 2.6
(truth p09) predicts this: "Level 3" detection is 38–61% across themes.

**Suggested fix**

Bold alone, on a short line (< ~90 chars) that does not end in sentence
punctuation and is followed by a line starting a new sentence, is a strong
heading signal even at 1.0× body — this is what tiers two and three actually look
like. Consider a rule like: `bold && size >= bodySize * 1.02 && !endsWithSentencePunctuation
&& text.count <= 60`. Guard against false positives on bold run-in lead-ins by
requiring the *following* line to be non-bold. The `PDFFontScan.swift` italic
signal can additionally distinguish tier three (bold+italic) from tier two (bold).

---

## F3 — Every table is dissolved into unreadable run-on prose

**Severity: blocker**

**Evidence**

Three tables, all lost:

- **Table 3.1** (truth p14, 5 cols × 4 rows) → `ch03-03.png`:
  `Table 3.1. Extraction timings for four real books, measured on an M-series laptop Title Words Pages Extract (s) Structure (s) Tidewater 99,410 312 2.9 1.1 The Ferrite Runtime 144,880 408 4.1 1.8 Thermal Drift 51,220 144 1.6 0.7 Kitchen Sink 227,015 690 6.8 3.0`
- **Table 3.2** (truth p14–p15, 8 rows across a page break) → `ch03-04.png`, rendered *inside the WARNING card*:
  `Table 3.2. Content block kinds and what produces them Kind Detected from Reflowed paragraph default yes bulletList leading marker glyph per item numberedList leading ordinal per item box font offset or label word yes quote indent plus italic run yes code monospaced run no C O D E , T A B L E S A N D N U M B E R S Page 15 of 18 Kind Detected from Reflowed caption not yet detected table not yet detected -`
- **Table 4.1** (truth p17, the seven-column torture case) → `ch04-03.png`:
  `Table 4.1. Seven columns on a narrow measure: every column shrinks to fit Run Pages Words Figures Notes Time (s) KB 1 18 4,812 8 15 2.9 612 2 22 5,140 11 18 3.4 744 3 17 4,003 6 12 2.6 498 4 31 7,225 14 24 4.8 1,020`
- **Figure 2.6's heatmap grid** (truth p09) behaves identically → `ch02-03.png`:
  `Chapter 99 98 97 99 Level 1 96 94 91 95 Level 2 88 90 79 86 Level 3 54 61 38 49 38 99`

**What the reader sees**

An unbroken wall of numbers with no column identity. `1 18 4,812 8 15 2.9 612`
cannot be mapped back to `Run/Pages/Words/Figures/Notes/Time/KB` without counting
on your fingers, and the pacing cursor walks the reader through each numeral one
at a time. Table 4.1 is a full column-width of pure digits.

Note the fixture's own joke lands: Table 3.2's last two rows say
`caption — not yet detected` and `table — not yet detected`, and the app renders
those rows as unreadable prose, proving the point.

**Likely cause** (confident)

`ContentBlockKind` (`PDFExtraction.swift:71-80`) declares `.table` but nothing
ever produces it — the CONTEXT map says as much. Cells arrive as separate
`ExtractedLine`s and `reflow` (`:593-616`) concatenates them with spaces.

**Suggested fix**

Short of real geometry, the achievable win is *not* to reflow. A run of short
lines with no terminal punctuation, a consistent token count per line, and a high
numeric fraction should be emitted as `.table` (or at minimum as a `code`-like
verbatim block) preserving one source line per row. Even one-row-per-line is
dramatically more readable than the current single paragraph. `ColumnLayout.swift:1226-1325`
would then need a `.table` arm; a simple monospaced, line-preserved rendering is
enough for a first pass.

---

## F4 — Both raster plates are dropped entirely, with no placeholder

**Severity: blocker**

**Evidence**

- **Plate 1** (truth p06 — a full-width dusk landscape, roughly half the page).
  In `ch02-01.png` the opening paragraph runs straight from
  `…which is what puts an actual image in the file for a reader to find.` into
  `Plate 1. A raster plate: procedural, seeded, and identical on every run.` with
  nothing between them.
- **Plate 2** (truth p12 — a greyscale micrograph with a vector scale bar).
  In `ch02-05.png` the only trace is the two-word scale bar mid-paragraph:
  `…without a third colour. 200 µm Plate 2. A greyscale micrograph plate with a vector scale bar drawn over it…`

**What the reader sees**

A caption describing a picture that is not there, immediately after a paragraph
that boasts about "what puts an actual image in the file for a reader to find".
The reader has no way to know an image was omitted rather than never existing.

**Likely cause** (confident)

The import path has no image extraction at all outside
`CoverExtraction.swift`, which only looks at page 1. There is no
`ContentBlockKind` for a figure.

**Suggested fix**

Even without full image support, emit a `.figure` placeholder block so the caption
has something to attach to and the reader is told an image was skipped. Longer
term, `CoverExtraction.swift` already knows how to pull an embedded raster out of
a page — generalising it to all pages and keying figures to the nearest
`Plate N.` / `Figure N.N` caption line is the natural extension.

---

## F5 — Vector diagram labels are dumped into the prose as word salad

**Severity: blocker**

**Evidence**

Chapter Two's eleven vector figures (truth p07–p12) contribute their labels to the
reading column as ordinary sentences. Representative strings, all from `ch02-*`:

- `ch02-01.png`: `Open the file Extract the text layer No text layer: stop and report a scanned document Strip running heads Detect headings Emit typed blocks Figure 2.1. A flow diagram with one branch.`
- `ch02-02.png`: `Pages by element type count Prose Figures Tables Code Verse Figure 2.2.` — and note the bar *values* (41, 18, 9, 14, 3) are gone entirely, eaten by `isPureNumber` at `:388`.
- `ch02-02.png`: `Import time by document length Extraction Structuring Extraction Structuring 10k 25k 50k 75k 100k 150k 200k 250k Figure 2.3.`
- `ch02-03.png`: `Reader Importer Extractor Store` followed by two code panels containing `import(url)` / `extract()` and `structure()` / `save(book)`, and an unmarked list item `strip furniture lines`
- `ch02-04.png`: `Idle word play nudge Held Reading section end play scroll Paused Figure 2.8.`
- `ch02-05.png`: `Detected by font size Both Detected by position Figure 2.11.`

`ch02-02.png` also shows the scatter's y-axis label `Detected (%)` promoted to a
full-width code panel.

**What the reader sees**

Chapter Two is 535 words of which the large majority is meaningless. The reader
scrolls through five screens of noun-phrase soup punctuated by figure captions
describing pictures that are not present. It is the worst-reading chapter in the
whole fixture set, and unlike Chapter One nothing about it hints at what was lost.

**Likely cause** (confident)

Vector diagram labels *are* real text in the PDF (by design — see the chapter's
opening paragraph), so they pass extraction identically to prose. Nothing
downstream distinguishes them. The oddities are secondary: `looksLikeCodeLine`
(`:687-690`) fires on `Detected (%)`, `import(url)` and `structure()` because they
are small-set and punctuation-dense; `listMarker` (`:632-643`) is not what
produced `strip furniture lines` — that indented run comes from a `bulletList`
block in the dump (line 97) with no marker glyph.

**Suggested fix**

Detect the figure region and suppress it. Practical signals available without
geometry: a run of short, unpunctuated lines that (a) contains no sentence
terminator, (b) sits adjacent to a line matching `^(Figure|Plate|Table)\s[\d.]+\.`,
and (c) has a low average line length relative to `medianLen`. Convert that run
plus its caption into a single `.figure` block carrying only the caption, and drop
the labels. This also fixes F21 for free.

---

## F6 — The definition list is scrambled: terms are separated from their meanings

**Severity: blocker**

**Evidence**

Truth p04 shows three clean hanging-indent definitions:

> **Definition list**  A term set bold, followed by its meaning on the same line, with subse-/quent lines indented under it.
> **Hanging indent**  The shape that makes a definition scannable: the term protrudes, the meaning is set back.
> **Folio**  The page number in the running head – top right on every page of this book, with the chapter to its left.

The app (`ch01-04.png` and `ch01-05.png`) renders, across three separate blocks:

1. `…Then stop, and check the result before continuing. Definition list quent lines indented under it. Hanging indent meaning is set back.`
2. `Folio the chapter to its left.`
3. `A term set bold, followed by its meaning on the same line, with subse- The shape that makes a definition scannable: the term protrudes, the The page number in the running head – top right on every page of this book, with Verse keeps its line breaks exactly as written…`

**What the reader sees**

Three terms whose definitions are each the *tail* of the wrong sentence, followed
by a block of three definition *heads* concatenated together, ending
mid-preposition (`…of this book, with`). `Folio the chapter to its left.` is a
complete non-sequitur. Nothing on the page tells the reader this was a definition
list.

**Likely cause** (confident)

This is a PDFKit reading-order problem, not a heuristic one: the raw text layer
already has it wrong (`/tmp/flkit/raw/04-kitchen-sink-specimen.txt:65-70` shows
the term + continuation lines first, then the three definition heads). The
importer faithfully preserves the broken order.

**Suggested fix**

Reading order for hanging-indent runs needs an x/y sort rather than PDFKit's
`string` order. `PDFExtraction.swift:264-316` (`linesFrom` / line extraction) is
where per-line bounds would have to be captured and sorted by (page, y, x) before
reflow. Marked "requires geometry" — this one cannot be fixed with string
heuristics alone. If geometry is out of scope, at minimum the `StructurePass.swift`
LLM re-typing pass could be asked to reassemble definition-shaped runs.

---

## F7 — Long code lines are clipped at the panel edge; characters are unrecoverable

**Severity: blocker**

**Evidence**

Three separate listings truncate at the right edge of the code panel, with no
wrap, no ellipsis, no shrink and no horizontal scroll affordance:

- `ch01-01.png` / `ch01-02.png`: `argument, and monospace for identifiers such as ReadingPosition.w` — the panel cuts mid-identifier. The full text is `ReadingPosition.wordOffset. Super-`.
- `ch03-02.png` (Listing 3.2): `lengths = sorted(len(l.text) for l in lines if len(l.text) > minir` — the source line ends `> minimum)`.
- `ch04-04.png` (Listing 4.1, the deliberate torture case):
  - `let restored = ReadingPosition(chapterIndex: chapter, sectionInde`
  - `if let existing = try context.fetch(FetchDescriptor<ReadingPositi`
  - `existing.apply(restored) // one long line, deliberately past the `

The fixture's caption for Listing 4.1 states the intent explicitly:
"Lines past the measure shrink the whole listing a step at a time." Truth p17
shows the PDF doing exactly that.

**What the reader sees**

Code that stops mid-word at the right edge of the panel. There is no visual cue
that anything is missing — no fade, no ellipsis, no scrollbar — so a reader
copying `FetchDescriptor<ReadingPositi` would not know it is truncated. In
`ch01-01.png` the clipped panel is also carrying a *sentence* (see F13), so the
words `ordOffset. Super-` are simply gone from the prose.

**Suggested fix**

In the code-panel layout (`ColumnView.swift:518-570` for the panel chrome,
`ColumnLayout.swift:1226-1325` for the `.code` arm — both *suspected*, not
verified against a running build), either (a) shrink the listing's font until the
widest line fits, which is what the fixture describes and what the PDF does, or
(b) soft-wrap with a visible continuation marker. Silent clipping is the one
option that loses content.

---

## F8 — Verse is reflowed into prose and its last line becomes a bullet

**Severity: blocker**

**Evidence**

Truth p04 shows four verse lines with preserved indentation:

```
Verse keeps its line breaks exactly as written,
    including the indented ones,
and never reflows to fill the measure.
    – which is the whole point of setting it as verse.
```

The app (`ch01-05.png`) renders lines 1–3 as the tail of the preceding definition
paragraph — `…top right on every page of this book, with Verse keeps its line
breaks exactly as written, including the indented ones, and never reflows to fill
the measure.` — and line 4 as a **bullet list item**:
`– which is the whole point of setting it as verse. 2 List items can carry footnotes like any other body text. T Y P E S P E C I M E N S Page 5 of 18 ⁂ An ornament breaks a chapter…`

**What the reader sees**

A verse specimen that reads "and never reflows to fill the measure" while
demonstrably having reflowed. The bulleted fourth line then acts as a magnet,
absorbing footnote 2, a running head, the ornament glyph and the following
paragraph into one list item.

**Likely cause** (confident)

Two things compound. `bulletPrefixPattern` at `PDFExtraction.swift:620` includes
`–` (en dash), so `– which is the whole point…` opens a list run at `:821-823`.
Once open, the run keeps swallowing unmarked lines as wrapped continuations
(documented at `:699-705`). Separately, there is no verse concept: `reflow`
(`:593-616`) joins lines 1–3 because none of them is both sentence-final and short.

**Suggested fix**

Two independent changes. (1) An en dash opening a list item is much rarer than an
en dash opening a verse or dialogue line — require the en-dash bullet variant to
be corroborated by a sibling marker on an adjacent line before opening a list run.
(2) A list run should stop absorbing continuations when the continuation line
begins with a capital and the previous line ended a sentence — that alone would
have kept the running head and the ornament out of this item.

---

## F9 — Code indentation is stripped and the language tag is injected as a code line

**Severity: major**

**Evidence**

Every listing in the book loses its indentation. Compare truth p13 (Listing 3.1)
against `ch03-01.png`:

| Truth | App |
|---|---|
| `struct ExtractedLine {` | `struct ExtractedLine {` |
| `····var text: String` | `var text: String` |
| `····var size: CGFloat` | `var size: CGFloat` |
| `}` | `}` |

The worst case is Listing 4.2, whose caption is literally
"Indentation is never trimmed." Truth p17 shows eight indent levels; `ch04-04.png`
renders all thirteen lines flush-left:
`fn main() {` / `let mut depth = 0;` / `loop {` / `if depth > 6 {` / `break;` /
`} else {` / `for _ in 0..depth {` / `print!(" "); rust` / …

Separately, the language tag — set in the PDF at the panel's top right corner —
is extracted as a code line and lands **inside** the listing at whatever position
the text layer put it:

- `ch03-01.png`: `var page: Int` / `swift` / `}`
- `ch03-02.png`: `return lengths[len(lengths) // 2]` / `python`
- `ch03-02.png`: `HAVING SUM(word_count) > 80` / `sql`
- `ch04-04.png`: `print!(" "); rust`
- `ch04-03.png`: the swift tag escapes the panel entirely and ends the body paragraph: `…shrink the whole listing a step at a time. swift`

**What the reader sees**

Unreadable code. Rust with eight nesting levels flattened to one column is
genuinely hard to follow, and a stray `swift` / `rust` token in the middle of a
listing looks like a syntax error the reader has to mentally discount.
`print!(" "); rust` is the clearest tell.

**Likely cause** (confident for the tag, partly confident for the indentation)

The tag: it is a separate text run in the PDF at a different x position; PDFKit
serialises it into reading order and `blockify` (`:817-819`) sees a mono line and
appends it to the open code run.

The indentation: `normalize` has a `preserveIndentation` path (`:323-336`) that is
supposed to keep leading spaces, and `block(for:.code)` at `:706-711` maps lines
verbatim. The code comment at `:676-678` admits the fallback `looksLikeCode` path
loses indentation ("only the font-name path preserves it"). Since Listing 3.1's
`swift`/`}` ordering shows the mono font *was* detected, the leading whitespace is
most likely being lost earlier — either PDFKit does not emit it, or the line is
being collapsed before `preserveIndentation` applies. Marked **suspected** pending
a check of the call site at `:264-316`.

**Suggested fix**

Tag: drop a code-run line that is a single lowercase token matching a known
language name (`swift|python|sql|rust|js|ts|go|java|c|cpp|ruby|shell|bash`) and
under ~12 characters, and hoist it onto the block as a label — the panel chrome in
`ColumnView.swift:518-570` already has a place to show it.
Indentation: verify `preserveIndentation: true` is actually reaching the mono
path; if PDFKit is not reporting leading spaces, reconstruct them from the line's
x-offset relative to the panel's leftmost line.

---

## F10 — Quote and epigraph attributions are stranded into the following paragraph

**Severity: major**

**Evidence**

Three attributions, all misplaced:

- `ch01-01.png` — the epigraph's quote block renders correctly, then the very next
  body paragraph opens: `— the compositor, unsigned This is a body paragraph opening with a three-line drop cap.`
  (Truth p03 puts it right-aligned under the epigraph.)
- `ch01-03.png` — after a correctly-rendered block quotation:
  `— Hilde Marchetti, *Notes on the Page*, 1974 After a quotation the body resumes without ceremony.`
  Note the literal asterisks: the italic markers around the title were never applied.
- `ch04-05.png` / `ch04-06.png` — the closing quote is not a quote at all, and its
  attribution opens a paragraph that then runs into footnote 8:
  `— a maintainer, after the fact 8 Omitting the head on chapter openings is a convention…`

**What the reader sees**

Each attribution reads as the opening clause of the next sentence. `— the
compositor, unsigned This is a body paragraph…` is the first prose in the book,
and it is already wrong. The `*Notes on the Page*` asterisks make the app look
like it is rendering raw markup.

**Likely cause** (confident)

`promoteCitations` (`:853-870`) only lifts a trailing item **that is already
inside a `.quote` block**. But the attribution is set in roman, not italic, and
`canContinue` at `:812` closes a quote run the moment a non-italic line arrives
(`if case .quote = run.kind { return l.italic }`). So the attribution opens a fresh
`.paragraph` run at `:830` and `coalesce` (`:895-907`) then merges it with the body
paragraph that follows. The mechanism the code comment at `:839-852` describes is
correct in principle; it just never gets the chance to fire here.

For the third case, the closing quote never became a quote at all — see the dump,
`CH 4 sec 3`, where both blocks are `paragraph`.

**Suggested fix**

Let a quote run absorb one trailing non-italic line when that line is short
(≤ `citationLimit`), starts with an attribution dash (`—`, `–`, `--`) or the word
`by`, and does not end in sentence punctuation. Then `promoteCitations` will lift
it as it already knows how to. Separately, strip literal `*…*` markup when it
survives extraction (`Notes on the Page`).

---

## F11 — Footnotes are rendered inline as full-size body text

**Severity: major**

**Evidence**

All eight footnotes appear in the reading column at body size, in book order:

- `ch01-02.png` / `ch01-03.png`: `1 Footnotes are numbered continuously through the document and are set at the foot of the column that referenced them, not gathered at the back.` — its own paragraph between the level-2 heading's text and the level-3 heading's text.
- `ch01-05.png`: footnote 2 absorbed into the verse bullet: `…as verse. 2 List items can carry footnotes like any other body text.`
- `ch04-02.png`: footnote 3 tacked onto the end of the hyphenation paragraph, and footnote 4 as its own paragraph: `4 The first of four in this paragraph.`
- `ch04-02.png` / `ch04-03.png`: footnotes 5, 6 and 7 wrapped together in a **box card** (the same chrome as a NOTE callout): `5 The second. Notes are measured before the paragraph is placed… 6 The third, deliberately a long one… 7 And the fourth.`
- `ch04-05.png`: footnote 8 running on from an attribution.

The reference markers are also glued to the preceding word, since the superscript
is flattened: `labelled.1`, `footnote.2`, `middle of it.3`, `problem.4`,
`column,5`, `into,6`, `pass.7`, `opens on.8`.

**What the reader sees**

`…and every departure is labelled.1 The second paragraph carries the indent…`
reads as a numeric typo. Then, several screens later, an orphan paragraph
beginning `1 Footnotes are numbered continuously…` with no visible connection to
anything. The four-footnote paragraph in Chapter Four is worst: the reader
finishes the paragraph, meets a stray `4 The first of four in this paragraph.`,
then a tinted callout card whose contents are three unrelated notes.

**Likely cause** (confident for the box, suspected for the rest)

There is no footnote concept anywhere in the import path. The box promotion is
`isBoxCandidate` (`:660-668`): footnotes 5–7 are set at roughly 0.85× body, which
lands inside the `smallerOffset` window (`avg <= bodySize * 0.92 && avg >= bodySize * 0.6`)
with a size spread under 1.0pt, so a footnote block is indistinguishable from
sidebar copy.

**Suggested fix**

Add a `.footnote` kind. Detection is tractable: a run at the bottom of a page,
set below body size, whose first line begins with a bare integer followed by a
space, where that integer also appears glued to a word earlier on the same page.
Render them collapsed/deferred rather than inline, and re-superscript the marker.
As an interim, at minimum exclude bottom-of-page small-type runs from
`isBoxCandidate` so they stop masquerading as callouts.

---

## F12 — The numbered list collapses into a single item

**Severity: major**

**Evidence**

Truth p04:

```
1.  Numbered items are for sequences: do this first.
2.  Then this. The number sits in the margin at the same indent the bullet used.
3.  Then stop, and check the result before continuing.
```

`ch01-04.png` renders one item, marked `1.`, whose text is:
`2. 3. Numbered items are for sequences: do this first. Then this. The number sits in the margin at the same indent the bullet used. Then stop, and check the result before continuing.`

The bulleted list immediately above it renders **correctly** with three items and
a working hanging indent, so the list machinery itself is sound.

**What the reader sees**

A one-item list whose text starts `2. 3.` — visibly wrong, and the three steps of
a "do this first / then this / then stop" sequence are run together into one
paragraph, destroying the ordering the list existed to convey.

**Likely cause** (confident)

Reading order again: the raw text layer (`/tmp/flkit/raw/…txt:62-64`) puts all
three markers on one line — `1. 2. 3. Numbered items are for sequences: do this
first.` — followed by the three bodies on separate lines. `listMarker` (`:636-638`)
matches `1. ` at the head of that combined line, takes it as one item, and the
following unmarked lines are merged in as continuations.

Unlike the bullets (which PDFKit kept one-per-line), the ordinals were laid out in
a separate text run from their bodies. Same root cause as F6.

**Suggested fix**

Within a single line, split on repeated ordinal markers when they appear
consecutively with nothing between them (`^(\d+[.)]\s+){2,}`) — a strong signal
that the markers were extracted separately from their bodies — and pair them with
the following N unmarked lines. Geometry-based line reconstruction (see F6) would
fix this properly.

---

## F13 — An inline monospace phrase is promoted to a code panel, cutting a sentence in half

**Severity: major**

**Evidence**

The fixture's sentence (truth p03) reads:

> …and `monospace for identifiers` such as `ReadingPosition.wordOffset`. Superscripts and subscripts ride the same line: 10⁻⁶ m, CO₂, T_max.

The app splits it across three blocks (`ch01-01.png`, `ch01-02.png`):

1. paragraph ending `…both together where a designer has lost an`
2. **code panel**: `argument, and monospace for identifiers such as ReadingPosition.w` *(clipped — see F7)*
3. paragraph beginning `scripts and subscripts ride the same line: 10-6 m, CO2, Tmax.`

The dump confirms the block typing (`CH 1 sec 0`: `kinds=[quote,paragraph,code,paragraph]`).

**What the reader sees**

A sentence that stops at `has lost an`, resumes inside a black code panel, gets
clipped mid-identifier, and then a new paragraph starts with the orphaned word
fragment `scripts`. The word `Superscripts` is destroyed: `Super-` is inside the
clipped panel, `scripts` opens the next paragraph. Three of the four inline-markup
specimens on that page are unreadable as a result.

**Likely cause** (confident)

`blockify` at `:817` treats *any* line whose dominant font is mono as opening a
code run. The line in the PDF genuinely mixes roman and mono, and `linesFrom`
takes one dominant style per line (the tradeoff is documented at `:804-808`), so
the whole line is classified mono. Then hyphen repair cannot fire across the block
boundary, because `reflow` (`:602-604`) only rejoins within one run.

**Suggested fix**

Require a code run to be either ≥2 consecutive mono lines, or a mono line whose
*entire* content is code-shaped (no sentence-final punctuation, no long runs of
prose words). A single mono-dominant line in the middle of a paragraph is far more
often an inline identifier than a listing. Additionally, hyphen repair should run
across adjacent blocks when one ends in `-` and the next starts lowercase.

---

## F14 — Superscripts, subscripts and display equations are flattened

**Severity: major**

**Evidence**

- Inline (truth p03 vs `ch01-02.png`): `10⁻⁶ m, CO₂, T_max` → `10-6 m, CO2, Tmax`
- Display equation 3.1 (truth p14 vs `ch03-03.png` / `ch03-04.png`): rendered as a
  **quote block with a left rule**, italic, reading
  `WPMeffective = WPMnominal × (1 - δdifficulty) − pheading (3.1)`
- Display equation 3.2 (`ch03-04.png`): `tretry = t0 × 2n + U(0, 250 ms)` with
  `(3.2)` orphaned onto its own line inside the same quote block

**What the reader sees**

`10-6 m` reads as "ten minus six metres" — the sign of the exponent is now
indistinguishable from a subtraction. `2n` has lost the fact that it is 2ⁿ, which
is the entire point of equation 3.2 (an exponential backoff). And the reader is
told, by the left rule and italic face, that these formulas are *quotations*.

**Likely cause** (confident for the flattening, confident for the quote typing)

Super/subscript runs are separate positioned text runs; PDFKit concatenates them
inline with no marker. For the quote typing: the equations are set in italic, and
`blockify:827` opens a quote run on any italic line (`else if l.italic { openRun(.quote, l) }`).

**Suggested fix**

Flattening cannot be fully fixed without glyph-position data, but the *quote*
misclassification can: an italic run that is mostly symbols and digits, with a
trailing `(N.N)` equation number, should not open a quote. `isHeading` at `:410`
already has a "mostly symbols" guard (`letters >= 0.6 * nonSpace`) — reuse the same
test to veto quote promotion, and emit a `.formula`/centred block instead. If
glyph positions become available at `:264-316`, reconstruct exponents as `^`/`_`
or Unicode superscripts.

---

## F15 — A code listing split by a page break spills its tail into the prose

**Severity: major**

**Evidence**

Listing 3.3 (SQL) runs from truth p13 onto p14. The final line, `ORDER BY words
DESC;`, appears on p14 in its own continuation panel.

In the app (`ch03-03.png`) the code panel ends at `HAVING SUM(word_count) > 80` /
`sql`, and the next **body paragraph** begins:
`C O D E , T A B L E S A N D N U M B E R S Page 14 of 18 ORDER BY words DESC; Tables are drawn rather than typeset: measured columns, a rule under the header…`

**What the reader sees**

The SQL query is missing its `ORDER BY` clause — the panel just ends. Then the
clause reappears in the middle of a sentence about tables, wedged between a
running head and `Tables are drawn rather than typeset`.

**Likely cause** (confident)

The running head sits between the two halves of the listing in reading order.
`blockify:801` (`if case .code = run.kind { return false }` in `canContinue`) means
a code run only continues via the mono check at `:817` — and the interposed
non-mono running-head line closes the run. The orphaned `ORDER BY words DESC;`
line then… is itself mono, so it should have opened a new code run. It did not,
which suggests the running-head line and the SQL line were coalesced before
classification. Marked **suspected**.

Note that fixing F1 (stripping the running head) removes the interposing line and
would likely fix this as a side effect.

**Suggested fix**

Fix F1 first and re-check. Additionally, `coalesce` (`:895-907`) should merge two
`.code` blocks separated only by furniture, and a code run should be allowed to
resume across a page boundary when the intervening lines were stripped.

---

## F16 — Front matter: the contents page and title-page byline become word salad

**Severity: major** (contents) / **minor** (byline)

**Evidence** — dump only; front matter was not screenshotted.

`/tmp/flkit/dumps/04-kitchen.txt` lines 10–15, `CH 0 [sec 1] 'Contents'`, one
221-word paragraph:

> `· · · · · · · · · … Chapter One: Type Specimens 3 · · · · · … Chapter Two: Figures and Diagrams 6 Chapter Three: Code, Tables and Numbers · · · · · … ·Chapter Four: Awkward Cases 16`

Truth p02 shows four clean entries with dot leaders and right-aligned folios.

Line 9, `CH 0 [sec 0]`: the title-page byline is a body paragraph reading
`F R E E L O A D E R F I X T U R E S A Freeloader test fixture · generated from source, not scanned`,
and the subtitle `A specimen book of every element, labelled` was typed as a
`<quote>`.

**What the reader sees**

Opening the book lands on a page of hundreds of middle dots. The chapter titles
are in there, but finding them means scanning through the leaders. Since the
pacing cursor walks word by word, playing this section paces the reader through
each `·` individually.

**Likely cause** (confident)

Dot leaders are extracted as ordinary text and reflowed. Nothing detects a table
of contents. The letter-spaced byline is the same extraction artefact as the
running heads (F1) — tracked capitals come out as single spaced characters.

**Suggested fix**

Detect a contents page (a page whose lines are dominated by leader characters
`·.…` and end in a bare numeral) and either drop it — the app builds its own
chapter list — or emit it as a `.tableOfContents` with one entry per line.
Separately, collapse runs of single-character-plus-space sequences
(`^(\S ){4,}\S`) back into words during `normalize` (`:323-336`); that single
change also makes the running heads in F1 matchable.

---

## F17 — Lost typographic furniture: drop cap, ornament, section rule, hard page break

**Severity: minor**

**Evidence**

- **Drop cap**: truth p03 opens Chapter One with a three-line green `T`. `ch01-01.png` shows an ordinary flush paragraph opening `This is a body paragraph opening with a three-line drop cap.`
- **Ornament `⁂` + rule**: truth p05 centres it above the paragraph. `ch01-05.png` / `ch01-06.png` show the glyph inline, mid-list-item: `…Page 5 of 18 ⁂ An ornament breaks a chapter into parts without giving the part a name.`
- **Hard page break**: the fixture calls `.pageBreak` before `After a hard page break`. Truth p17 ends after `One line.` and p18 starts fresh. In `ch04-05.png` / `ch04-06.png` there is no break — just `A heading with almost nothing after it One line.`, then a running head, then the heading.
- **First-line indent**: no paragraph in the app carries one; the fixture distinguishes indented paragraphs from `indent: false` ones throughout.

**What the reader sees**

Nothing alarming — the reading column has its own visual language and mostly gets
away with it. The ornament is the only one that actively confuses, because it
appears as a stray glyph mid-sentence rather than as a divider.

**Likely cause** (confident)

No `.rule` / `.pageBreak` / `.dropCap` in `ContentBlockKind` (`:71-80`); a lone
`⁂` line is short and non-repeating so it survives furniture stripping and gets
reflowed into the neighbouring run.

**Suggested fix**

Low priority. A cheap win: recognise a standalone line consisting only of ornament
characters (`⁂ ❧ * ⁘ ***` and friends, ≤ 5 non-space chars) and emit it as a
section-divider block — `ColumnView.swift` already draws a rule for the
end-of-chapter divider seen in `ch01-06.png`.

---

## F18 — Duplicate screenshot set (evidence gap, not necessarily an app bug)

**Severity: minor**

**Evidence**

`md5` over `/tmp/flkit/app/04-kitchen/` shows all six `ch05-*.png` files are
byte-identical to their `ch04-*` counterparts (e.g. `ch04-01.png` and
`ch05-01.png` both hash to `4c752ee6122bd318c42b424c2109d159`). Both sets show
Chapter Four: Awkward Cases, with the status bar reading `Ch 5 of 5`.

**What this means**

The book has five app chapters (Front Matter + four). Chapters 2–5 were captured;
**Front Matter was never screenshotted**, and the Awkward Cases chapter was
captured twice. All findings about front matter (F16) rest on the dump alone.

**Likely cause** (suspected)

Capture-harness navigation: whatever drove the screenshots was already on the last
chapter and "next chapter" was a no-op, so it re-shot the same view. Alternatively
the loop started at chapter index 2. Not evidence of an app defect, but worth
noting before anyone treats `ch05-*` as independent confirmation.

**Suggested fix**

Re-capture front matter before signing off F16.

---

## F19 — Inline emphasis is lost: bold, italic and bold-italic all render identically

**Severity: major**

**Evidence**

Truth p03 sets four distinct inline faces in one sentence:
*italic for emphasis and for titles*, **bold for the word you would say louder**,
***both together where a designer has lost an argument***, and `monospace`.

In `ch01-01.png` the whole sentence renders in one face:
`Inline, the markup runs to four kinds: italic for emphasis and for titles, bold for the word you would say louder, both together where a designer has lost an` — the only weight variation on screen is the bionic prefix-bolding, which is applied uniformly to every word regardless of source styling.

The same flattening shows in the WARNING callout (`ch03-04.png`), where
`the jitter term is added after the exponential` loses the italic on *after* — the
one word the sentence depends on.

**What the reader sees**

Emphasis is silently deleted. Where the author italicised a word to change the
meaning of a sentence (`added *after* the exponential`), the reader gets no signal
at all. Book titles set in italic (`*Notes on the Page*`) additionally show their
literal asterisks (see F10).

**Likely cause** (confident)

`PDFFontScan.swift` produces per-*line* bold/italic/mono flags, and
`ExtractedLine` carries one dominant style per line (the constraint is documented
at `PDFExtraction.swift:804-808`). `ContentBlockItem` stores a plain `text` string,
so there is nowhere to record a sub-line style range even if it were detected.

**Suggested fix**

This is a data-model change, not a heuristic tweak: `ContentBlockItem` would need
style ranges, and `ColumnLayout` would need to carry them into the laid-out runs.
Worth scoping separately — but note that the bionic renderer already varies weight
per word, so the two systems will need to compose (e.g. italic as the emphasis
channel, since weight is taken).

---

# What works well — do not regress

Verified good, with the screenshot that shows it:

1. **Block quotations** — left accent rule, italic face, both-side indent, smaller
   size. `ch01-03.png` (the "A block quotation is set at a smaller size…" specimen)
   matches truth p04 closely.
2. **Callout cards** — tinted background, rounded card, uppercased label in the
   accent colour. `ch01-05.png` / `ch01-06.png` (`NOTE`) and `ch03-04.png`
   (`WARNING`) both match truth p05 / p14. The chrome is right even where the
   contents are wrong.
3. **Bulleted lists** — three items, markers in the margin, hanging indent holds
   across the wrap. `ch01-04.png` matches truth p04 exactly, including the
   two-line second item.
4. **Level-one headings** — detected and styled everywhere they appear:
   `A level-one section heading` (`ch01-02.png`), `Hyphenation and long words`
   (`ch04-01.png`), `Wide tables and long code lines` (`ch04-03.png`),
   `After a hard page break` (`ch04-05.png`).
5. **Chapter titles and openers** — eyebrow (`THE KITCHEN SINK`), large title,
   correct wrapping for two-line titles (`ch02-01.png`, `ch03-01.png`).
   All four chapters detected and named correctly.
6. **Hyphenation repair** — the headline success of Chapter Four. Every
   deliberately-broken word is rejoined: `precisely` (from `pre-/cisely`),
   `electroencephalographically`, `deinstitutionalisation`,
   `antidisestablishmentarianism`, `Typography` (from `Typog-/raphy`),
   `hairlines` (`ch03-03.png`, from `hair-/lines`), `immediately`
   (`ch01-02.png`, from `immedi-/ately`). `ch04-01.png` / `ch04-02.png`.
7. **Non-ASCII text** — complete and correct: `Grüße aus Köln, naïve façade,
   Æthelred, Ångström, œuvre, piñata`, `α β γ Δ λ σ μ ω`, `∑ ∫ √ ∂`, `≤ ≥ ≠ ≈`,
   en dash, em dash, `…`, curly quotes, `µm`, `δ`, `×`, `−`. `ch04-02.png`.
8. **Code panel chrome** — dark tinted panel, monospaced face, verbatim line
   breaks, no reflow. `ch03-01.png` / `ch03-02.png`. The panel itself is right;
   what goes in it (F7, F9) is not.
9. **Chapter Two's running heads are correctly stripped** — proof that
   `isFurniture` works when the repeat count clears the threshold. Any fix for F1
   must keep this case passing.
10. **Chapter/section navigation, progress and pacing chrome** — `Ch N of 5`,
    percentage, `~N min left`, `Next Chapter` affordance and the end-of-book
    `The End` marker (`ch04-06.png`) all behave.
