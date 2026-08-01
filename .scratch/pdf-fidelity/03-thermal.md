# 03 — Thermal Drift in Subsurface Sensor Arrays (two-column A4 journal preprint, 17 pp)

Audited 2026-07-30. Evidence: `/tmp/flkit/truth/03-thermal-drift-academic-pNN.png` (17 pages),
`/tmp/flkit/app/03-thermal/chNN-MM.png` (63 shots), `/tmp/flkit/raw/03-thermal-drift-academic.txt`,
`/tmp/flkit/dumps/03-thermal.txt`, fixture intent
`Tools/PDFFixtures/Sources/pdffixtures/Books/Thermal.swift`.

Screenshot naming note for the fixing agent: the filename `chNN` matches the **dump's** `CH NN`
(0-based), which the app's status bar shows as `Ch NN+1 of 21`. `ch00-01.png` is `CH 0`
("Front Matter"), `ch20-01.png` → `ch20-03.png` are `CH 20` ("References"), the last chapter.

## Summary

The headline question — does the app interleave the two columns? — has a nuanced answer that
matters for the fix. PDFKit does **not** interleave the two body columns word-by-word. It reads
left column top-to-bottom, then the left column's **footnote stack**, then (sometimes) the folio,
then the right column, then the right column's footnote stack. The result is not scrambled prose;
it is prose that is **cut open exactly once or twice per page and stuffed with footnotes and page
furniture**. Every one of the 24 footnotes lands mid-sentence. Where a paragraph or a list item
spans the column break, the two halves end up separated by 60–80 words of unrelated footnote text.

The single cleanest proof, from `ch03-01.png` (truth p04, bullet 1 of §1.1):

> "A three-term drift model, equation (3.5), whose parameters are physically interpretable and
> stable across **1 The array reported here uses Kestrel TR-880 nodes, serials TR880-2211 through
> TR880-2234, with the manufacturer's stated resolution of 0.8 mK at a 60 s integration time.**"

…followed by footnote 2 as its own paragraph, and then an orphan paragraph:

> "all six boreholes. Bootstrap intervals on the five free coefficients are reported in Table 3.1."

In the PDF this is one sentence: *"…stable across all six boreholes."* The left column ends at
"across", the right column resumes at "all six boreholes", and the left column's two footnotes sit
between them. The reader sees a bullet that ends in the middle of a prepositional phrase, two
unexplained numbered paragraphs, and then a sentence fragment.

That is the structural spine. On top of it, everything the fixture was built to exercise is gone:
**0 of 15 numbered display equations survive as equations, 0 of 5 numeric tables survive as tables,
0 of 9 figures survive as anything but label debris, and the top-level sections 1–6 are not
chapters at all.** The 21 chapters the app produced are the §N.M *sub*-headings.

What the reader actually gets is a readable-looking column of bionic text in which roughly one
paragraph in three is interrupted by a footnote, a running head, or a spray of undelimited numbers
that used to be a table.

Findings: **6 blockers, 8 major, 5 minor.**

---

## 1. Column-break splices: every page cuts a sentence open and inserts the footnote stack

**Severity: blocker**

**Evidence**

Truth p04 lays out: left column = §1 body + §1.1 heading + bullet 1 (truncated at "stable
across"), then a rule and footnotes 1–2 at the column foot; right column = "all six boreholes…"
+ bullets 2–4 + §1.2, then footnotes 3–5 at its foot. Raw text
(`raw:98-108`) reads in exactly that order, including `4 of 17` between the two footnote stacks.

App, `ch03-01.png` / `ch03-02.png` (Ch 4 of 21, "1.1 Contributions") — quoted in full in the
Summary above. The same failure repeats on every two-column page:

- `ch04-02.png` (truth p04, §1.2): "…and that the fitted value of 6.4 ± 0.5 h agrees with the
  enclosure time constant measured on the bench. **We record, with some embarrassment, that the
  apparent gradient…is telling us about the weather. — Kolbeck Ridge interim report AG-2024-071,
  section 3 Standard practice under the IAG field protocol, revision 6, section 4.2.**" — the pull
  quote's attribution ends "section 3.4"; the "4" was consumed as the start of footnote 4's line,
  and footnote 3's text is welded directly onto "section 3".
- `ch05-02.png` (truth p05, §2.1.1): "…surface heat flow is q = λΓ = 89.9 ± 4.1 mW m-2 ." then
  "**200 µm** Figure 2.2. Thin section from core KR-07…" — the micrograph's scale-bar label lands
  as the first two words of the caption paragraph.
- `ch08-03.png` (truth p07, §3.2.1): Table 3.1's rows run straight into footnote 11:
  "…β 11.3 1.4 mK **11 Halvorsen and Prieto (2021) report a coefficient of 12.6 mK per e-fold…**"
- `ch10-02.png` (truth p09, §4.2): numbered list items 1–6, then "**14 All 40 starts converged…
  enclosure time constant. M E T H O D 10 of 17**", then item **7** restarting as a fresh list.
- `ch15-01.png` (truth p13, §6.2): equation (6.1) runs into footnote 18:
  "ΔΓ ≈ α ΔTs ( e-z_{1/ℓ} - e-z_{2/ℓ} ) / (z2 - z1) **18 With N = 1.91 × 106 even a 0.5 mK
  improvement clears any information criterion easily.**"

**What the reader sees**

Reading proceeds normally for a paragraph or two, then a sentence stops in the middle of a clause
and a numbered technical aside begins with no visual separation at all — no smaller type, no rule,
no superscript, just a bare digit glued to the first word. Two or three asides later the
interrupted sentence resumes, so the reader has to scroll back to find where they were. On the
pacing cursor this is worse: the cursor walks straight from body text into a footnote and back out
without any pause.

**Likely cause**

`Freeloader/Import/PDFExtraction.swift` extracts lines in PDFKit's page order
(`:264-316`) with no column segmentation and no notion of a footnote region. The furniture strip
(`:387-394`, `furnitureKey` `:563-567`) removes repeated headers/footers by exact repeated string,
which never matches footnote bodies. `ContentBlockKind` (`:71-80`) has no `.footnote` case, so
even a correctly-detected note has nowhere to go.

**Suggested fix**

Two separable pieces, both in `PDFExtraction.swift`:
1. **Column segmentation before ordering.** Cluster extracted line rects by x-midpoint per page;
   if two well-separated clusters cover >70 % of lines, emit column 1 lines then column 2 lines,
   sorted by y within each. This alone fixes the References page (finding 13) and the p15
   inversion (finding 6).
2. **Footnote-region detection.** A run of lines at the foot of a column, below a short horizontal
   rule, in a font ≥1pt smaller than body size, beginning with a bare integer — pull them out of
   the flow, and either drop them, append them to the end of the chapter, or add a `.footnote`
   kind. Doing (2) without (1) already removes ~80 % of the reader-visible damage, because it is
   the footnote stack, not the column order, that is doing the cutting.

---

## 2. All five numeric tables are flattened into undelimited number soup

**Severity: blocker**

**Evidence**

`ContentBlockKind.table` is declared but never produced (`PDFExtraction.swift:71-80`). Each of the
five tables becomes one or two `.paragraph` blocks.

- **Table 2.1** (truth p05, borehole inventory, 4 cols × 6 rows) — `ch04-03.png`:
  header as its own paragraph "Hole TD (m) Nodes Mean T (°C)", then
  "**B-01 184 5 11.5 B-02 176 4 11.3 B-03 152 4 11.1 B-04 148 4 10.9 B-05 96 4 10.1 B-06 62 3 9.5
  Total drilled length is 818 m and the array carries 24 nodes.**" — the last row runs straight
  into the next body paragraph with no break.
- **Table 3.1** (truth p07–p08, fitted coefficients) — `ch08-03.png` / `ch08-04.png`. Split across
  the page break, so the reader gets "…α 0.0412 0.0017 K K-1 ℓ 14.6 0.9 m τ 6.4 0.5 h β 11.3 1.4
  mK" then footnotes 11–12, then "**T H E D R I F T M O D E L Symbol Estimate 1σ Unit γ 8.7 2.2 mK
  V-1 Γ 31.0 1.2 mK m-1 T0 8.40 0.06 °C κ 1.12 0.06 10-6 m2 s-1 The ageing term integrates to…**"
  — the continuation header repeats, prefixed by the running head, mid-run.
- **Table 4.1** (truth p09, QC rejections) — `ch09-02.png`:
  "Filter Cut Share (%) Nodes Interrogator warm-up 41 600 2.08 24 Supply below 10.8 V 22 140 1.11
  19 Spike, dT/dt > 0.5 K/min 6 980 0.35 24 Ice-plug artefact 3 410 0.17 6 Manual, site visits
  12 672 0.63 24 Total rejected 86 802 4.34 24 Retained 1 914 222 95.66 24". Note that the
  thousands separators are spaces, so "41 600 2.08 24" is indistinguishable from four separate
  numbers — the reader cannot recover the row boundaries even in principle.
- **Table 5.1** (truth p11, model comparison) — `ch12-01.png`:
  "Model RMSE (mK) R2 ΔAIC M0 uncorrected 45.7 0.000 18 960 M1 linear in t 32.3 0.500 12 040 M2
  depth-exp only 18.2 0.841 5 310 M3 full less γ 11.1 0.941 290 M4 full, eq. (3.6) 10.6 0.946 0 M5
  M4 + 24 offsets 10.4 0.948 31 **The full model M4 reduces error by a factor of 4.3…**"
- **Table 6.1** (truth p13, ablation sweep) — `ch14-01.png` / `ch14-02.png`:
  "Term dropped RMSE (mK) ΔRMSE (%) ΔAIC none, full model 10.6 0 0 α surface coupling 45.1 +325
  18 410 Γ gradient 24.3 +129 6 040 τ lag, set to 0 14.8 +40 1 640 β log ageing 13.9 +31 1 180 γ
  supply 11.1 +5 290 **The γ row reproduces model M3…**"

**What the reader sees**

A wall of bold-and-grey bionic-highlighted digits, 40–60 tokens long, with no alignment, no row
breaks and no visual distinction from the prose on either side. The paper's entire quantitative
result set — the six model RMSEs, the eight fitted coefficients, the QC budget — is present but
unreadable. Worse, because there is no break after the last cell, the reader's eye carries the
final number into the next sentence: "…10.4 0.948 31 The full model M4 reduces error…".

**Likely cause**

`block(for:)` `:706-751` has no table branch; `blockify` `:762-837` never emits `.table`. Rows are
reflowed as ordinary paragraph continuations by `reflow` `:593-616`.

**Suggested fix**

Minimum viable: detect a run of consecutive lines whose extracted glyph runs share ≥3 stable
x-column positions, and emit a `.table` block preserving cell boundaries. Then add a `.table` case
to the layout switch in `Reading/ColumnLayout.swift:1226-1325` and chrome in
`ColumnView.swift:518-570`. Even a monospaced fixed-column rendering with one row per line would
turn all five of these from unreadable to readable. Failing that, at minimum insert a hard block
break after the last row so the table does not bleed into the next paragraph.

---

## 3. All fifteen numbered display equations lose their numbers and their display status

**Severity: blocker**

**Evidence**

The fixture defines 15 `.formula(...)` blocks with numbers (3.1)–(3.7), (4.1)–(4.3), (5.1)–(5.2),
(6.1)–(6.3). Every equation number is stripped and no equation renders as a display equation. The
15 land in three different, arbitrary block kinds:

| Eq | App treatment | Screenshot |
|---|---|---|
| (3.1) (3.2) (3.3) | inline in the surrounding prose paragraph | `ch07-01.png` |
| (3.4) | `.quote` — italic, left rule | `ch08-01.png` |
| (3.5) | `.code` — dark monospace panel | `ch08-01.png` |
| (3.6) | `.code` panel, **clipped off the right edge** | `ch08-02.png` |
| (3.7) | `.quote` | `ch08-02.png` |
| (4.1) (4.2) (4.3) | inline in prose | `ch10-01.png` |
| (5.1) | inline in prose | `ch10-05.png` |
| (5.2) | inline in prose | `ch12-02.png` |
| (6.1) | inline in prose, then runs into footnote 18 | `ch15-01.png` |
| (6.2) (6.3) | inline in prose | `ch15-02.png`, `ch15-03.png` |

`ch07-01.png` reads as one continuous sentence:
"…temperature obeys the one-dimensional diffusion equation **∂T/∂t = κ ∂2T/∂z2** whose periodic
solution under a sinusoidal surface forcing of amplitude A0 and angular frequency ω, superposed on
a linear geothermal gradient Γ , is **T(z, t) = T0 + Γ z + A0 e-z/d sin(ω t - z/d)** with the skin
depth **d = √(2κ / ω)**".

`ch08-02.png` is the worst case — equation (3.6), the paper's central result, in a code panel:
```
Tm = T0 + Γ z + A0 e−z/d sin(ω t − z/d) + α ΔTs(t − τ) e−z/ℓ + β ⌐   ← cut at panel edge
+ γ (V − Vref) + ε
```
The dump (`dumps:192-193`) confirms the full line is `… + β ln(1 + t/t0)`. **`ln(1 + t/t0)` — the
ageing term, one of the three mechanisms the whole paper is about — is rendered off-screen and
unreachable.** Code panels do not wrap or scroll.

Superscripts and subscripts are flattened throughout, and the flattening is lossy: eq (4.2) should
be `wᵢ = 1 / σᵢ²`, but the raw layer splits the exponent onto its own line (`raw:415-417`) and the
app shows "**wi = 1 / σi , σi = 9.0 ± 1.1 mK**" (`ch10-01.png`) — the square is simply gone, which
changes the meaning of the weight. Likewise `∂²T/∂z²` → `∂2T/∂z2`, `e^{-z/d}` → `e-z/d`,
`R²` → `R2`, `10^{-6}` → `10-6`, `2.00 × 10⁶` → `2.00 × 106`.

**What the reader sees**

There is no way to tell where an equation begins or ends, and no way to refer to one. The body text
cross-references "equation (3.6)" eleven times, "(3.7)" five times, "(6.1)" three times — and none
of those labels appears anywhere in the app. `e-z/d` reads as "e minus z over d" rather than "e to
the minus z over d", which inverts the physics. The central model equation is truncated.

**Likely cause**

No `.formula` / `.equation` kind exists in `ContentBlockKind` (`:71-80`). Whether a formula lands
as prose, quote or code is decided by accident: `looksLikeCode` `:679-685` fires on lines dense in
`= ( ) /` (hence (3.5), (3.6)), the quote branch `:827` fires when the formula's font is italic
(hence (3.4), (3.7)), and otherwise `reflow` `:593-616` glues it to the neighbouring paragraph.
The clipping is in the code-panel chrome, `Reading/ColumnView.swift:518-570` — suspected: no
soft-wrap on the monospace run.

**Suggested fix**

1. Immediate and cheap: make the code panel wrap or horizontally scroll — nothing should ever be
   clipped to invisibility.
2. Detect the trailing right-aligned `(N.M)` label on a short centred line and treat the pair as a
   display equation: give it its own block, keep the number, centre it, do not reflow it into the
   neighbouring paragraph. Even rendering it as plain centred italic text with the number in the
   right margin would fix the cross-reference problem.
3. Preserve super/subscript from the font scan (`PDFFontScan.swift`) — baseline offset is already
   available there — and re-emit as Unicode superscripts or `^`/`_` markers so `e-z/d` is not
   ambiguous.

---

## 4. Nine figures — two charts, a heatmap, a pie, a scatter, a flowchart, a timeline, a layer
diagram and a micrograph — survive only as label debris

**Severity: blocker**

**Evidence**

`CoverExtraction.swift` handles page 1 only; nothing else in the import path rasterises or
references page imagery. What reaches the reader is whatever text happened to be drawn *inside* the
vector art:

- **Figure 2.1** (layer diagram, truth p05) — `ch05-01.png`: "Peat and till 0-4 m Glaciolacustrine
  clay 4-19 m Sand-gravel aquifer 19-38 m Weathered gneiss 38-97 m Fractured gneiss 97-160 m
  Amphibolite 160-184 m Figure 2.1. Composite stratigraphy…" — the twelve box labels become one
  run-on line, then the caption. Depth/unit pairing survives by luck of reading order.
- **Figure 2.2** (micrograph, truth p05) — `ch05-02.png`: only "**200 µm**" (the scale bar) plus
  the caption. The image is gone; the caption says "The intergranular porosity visible here…" with
  nothing visible.
- **Figure 2.3** (timeline, truth p06) — `ch06-02.png`: rendered as an indented `.bulletList` with
  **no bullet markers**: "2023-06 B-01 to B-03 drilled, cased and grouted 2023-11 B-04 to B-06
  completed; array at 24 nodes 2024-01 FT-2200 interrogator commissioned…" running into the caption
  and then into footnotes 8 and 9.
- **Figure 3.1** (line chart, truth p07) — `ch07-01.png` / `ch07-02.png`: the title "Monthly mean
  temperature by depth (°C)" is glued to the end of the preceding body paragraph; the legend
  "z = 2 m z = 10 m z = 40 m" is rendered as a **dark monospace code panel**; the end-labels and
  x-axis ticks appear as "z = 40 m z = 10 m z = 2 m J M M J S N". The three data series (36
  values) are gone.
- **Figure 4.1** (flowchart, truth p09) — `ch09-01.png`: the six pipeline steps and the two side
  branches are interleaved into prose — "Raw DTS and RTD, 1 min Decimate to 10 min, boxcar QC
  filter cascade (Table 4.1) **Rejected: 86 802 samples, 4.34 %** Joint fit of (3.6), 7 parameters
  **Moving-block bootstrap, 2000 draws**" — the branch annotations read as if they were steps.
  Step 5, "Subtract D-hat per (3.7)", becomes a **code panel** on its own.
- **Figure 5.1** (scatter, truth p11) — `ch11-01.png`: three separate code panels in a row —
  `Residual (mK)` / `−100 −200 −10 −5 0 5 10` / `Lagged surface anomaly ΔT_{s} (K)`. The 28 data
  points and the fitted line are gone; the axis tick values survive as a meaningless numeric strip.
- **Figure 5.2** (bar chart, truth p11) — `ch12-02.png`: "Corrected RMSE by borehole mK B-01 B-02
  B-03 B-04 B-05 B-06 Figure 5.2. Post-correction RMSE per borehole…". The six bar values
  (8.90, 9.40, 10.1, 10.8, 11.8, 13) are in the raw layer at `raw:580-585` but are **dropped
  entirely** by the app — they are the one piece of Figure 5.2 that carried information.
- **Figure 5.3** (heatmap, truth p12) — `ch12-03.png`: the 5×4 grid flattens to
  "Residual RMSE (mK) by depth band and quarter Q1 Q2 Q3 Q4 0-25 m 14.8 13.1 15.6 14.2 25-50 m 12
  10.9 12.8 11.6 50-100 m 9.90 9.20 10.4 9.70 100-150 m 9.20 8.80 9.50 9.10 150-200 m 9 8.70 9.30
  8.90 **8.70 15.6** Figure 5.3…" — the trailing "8.70 15.6" is the colour-scale legend endpoints,
  indistinguishable from a sixth data row.
- **Figure 6.1** (line chart, truth p13) — `ch15-03.png`: "Node B-05 at 15 m: raw, corrected and
  reference (°C) Raw Corrected Reference RS-4 **Reference RS-4 Corrected Raw** Mar May Jul Sep Nov
  Figure 6.1…" — the legend appears twice (once as legend, once as end-labels), reversed.
- **Figure 7.1** (pie, truth p15) — `ch17-01.png`: the slice labels open the "7. Limitations"
  chapter and collide with its first sentence: "**Clock drift 8% Other 6% Unmodelled advection 16%
  Bath transfer 31% Digitiser quantisation 17% Fibre bend loss 22%** The correction of equation
  (3.6) is a model of one installation at one site over 579 d…" — and the whole thing is typed as a
  `.bulletList` (indented, no markers).

**What the reader sees**

Every figure is a rubble field. The captions are all present and all of them promise something the
reader cannot see ("Figure 2.1 shows the section", "The clearest single demonstration…is Figure
5.1", "Figure 5.3 breaks the residual down by depth band"). Several of the label spills are
actively confusing because they arrive *before* the caption tells you what they are — a chapter
that opens with "Clock drift 8% Other 6%" gives no clue that a pie chart existed.

**Likely cause**

By construction: no image or vector-art path in the importer. `.caption` is declared and never
produced (`:71-80`), so caption text is typed as ordinary prose and reflowed into whatever precedes
it.

**Suggested fix**

Two independent wins, in increasing cost:
1. **Produce `.caption`.** Detect lines beginning `Figure N.M.` / `Table N.M.` / `Listing N.M` in a
   smaller-than-body font and emit `.caption`. That alone stops captions being glued to body
   paragraphs and gives the reader a marker that something is missing.
2. **Rasterise figure regions.** Page rects that contain drawing operations but no body-size text
   can be cropped from the `PDFPage` render (the machinery already exists in
   `CoverExtraction.swift`) and stored as an image block. This is the only way Figures 2.2, 3.1,
   5.1, 5.2, 5.3, 6.1 and 7.1 recover any content at all. If a figure is rasterised, the text drawn
   inside it must be **suppressed** from the flow, or the debris problem gets worse, not better.

---

## 5. Sections 1–6 are not chapters; the 21 chapters are the §N.M sub-headings

**Severity: blocker** (navigation)

**Evidence**

The fixture's ten chapters are Abstract, 1. Introduction, 2. Instrumentation and Site, 3. The Drift
Model, 4. Method, 5. Results, 6. Discussion, 7. Limitations, 8. Conclusions, References. The app
produced 21 (`dumps:2`):

`Front Matter` · `Thermal Drift in Subsurface Sensor Arrays` · `Abstract` · `1.1 Contributions` ·
`1.2 Prior work` · `2.1 Borehole geometry and stratigraphy` · `2.2 Sensors and acquisition` ·
`3.1 The ground term` · `3.2 The instrument term` · `4.1 Pre-processing` · `4.2 Estimation` ·
`5.1 The signature of drift` · `5.2 Model comparison` · `5.3 Recovered gradient` · `6.1 Ablation` ·
`6.2 Bias in ordinary practice` · `6.3 Is the remaining error worth attacking?` · `7. Limitations` ·
`7.1 Error budget` · `8. Conclusions` · `References`

**"1. Introduction", "2. Instrumentation and Site", "3. The Drift Model", "4. Method", "5.
Results" and "6. Discussion" do not appear in the chapter list at all.** Each is buried mid-prose:

- `ch02-03.png`: "⁂ **I N T R O D U C T I O N 1. Introduction** Heat flow measured in shallow
  boreholes is one of the few geophysical observables…" — inside the Abstract chapter.
- `ch04-03.png`: "…this leaves in the afternoon hours. **I N S T R U M E N T A T I O N A N D S I T
  E 2. Instrumentation and Site** T he Kolbeck Ridge test field occupies…" — inside "1.2 Prior work".
- `ch06-03.png`: "…not by the residual offset. **T H E D R I F T M O D E L 3. The Drift Model** We
  write the observation as…" — inside "2.2 Sensors and acquisition".
- `ch08-04.png`: "**M E T H O D 4. Method** F itting proceeds in a single pass…" — inside "3.2 The
  instrument term".
- `ch10-06.png`: "…for the supply integral. **R E S U L T S 5. Results** Validation is against a
  six-node reference string…" — inside "4.2 Estimation".
- `ch13-01.png`: "**D I S C U S S I O N 6. Discussion** T hree questions follow from Section 5…" —
  inside "5.3 Recovered gradient".

The pattern that decides success: `7. Limitations`, `8. Conclusions`, `References` and `Abstract`
*did* become chapters, and on exactly those pages the raw text layer puts the running head and the
folio together on their **own** line and the section title on the next (`raw:721/723`,
`raw:785/786`, `raw:828/829`, `raw:24/25`). On pages 4, 5, 7, 9, 11 and 13 the folio migrated
elsewhere and the running head shares a line with the section title (`raw:60`, `:155`, `:262`,
`:371`, `:491`, `:617`), so the "heading" line is a mixture of 7 pt letterspaced small caps and
20 pt bold, its char-weighted size no longer clears the `body × 1.4` bar, and `isHeading` rejects
it.

Two further artefacts of the same cause:
- `CH 0 "Front Matter"` contains exactly one paragraph: "T H E R M A L D R I F T I N S U B S U R F
  A C E S E N S O R A R R A Y S 1 of 17" — the page-1 running head, alone, as a chapter
  (finding 7).
- `CH 1` is titled with the book title and contains the author line, the page-1 footer and the
  entire table of contents (see finding 6).

**What the reader sees**

The chapter menu offers "1.1 Contributions" and "1.2 Prior work" but no "1. Introduction". A reader
who wants Section 5 has to guess between "5.1 The signature of drift", "5.2 Model comparison" and
"5.3 Recovered gradient" — and the actual opening paragraph of Section 5 is at the bottom of
"4.2 Estimation". The document's outline is inverted: the leaves are chapters, the branches are
invisible.

**Likely cause**

`isHeading` `:411-419` and chapter-tier detection `:461-528` in `PDFExtraction.swift`, defeated by
the running head being merged into the heading's text line. The furniture strip `:387-394` /
`furnitureKey` `:563-567` did not remove the running head because it is not a whole line — it is a
prefix.

**Suggested fix**

Strip furniture at the **glyph-run** level, not the line level. The running head is set in a
distinct style (letterspaced small caps, ~7 pt, greyed) and always occupies the top band of the
page. Drop runs in the top ~4 % of the page box whose font size is well below body size *before*
lines are assembled (`:264-316`). That single change should restore "1. Introduction" … "6.
Discussion" as headings, promote them to the chapter tier, and simultaneously fix findings 6, 8 and
part of 1.

---

## 6. The table of contents renders as roughly 150 lines of dot leaders

**Severity: blocker**

**Evidence**

Truth p02 is a normal TOC: ten entries, dotted leaders, page numbers. The app puts all of it into
`CH 1` (`dumps:14-26`, `ch01-01.png` → `ch01-03.png`) as **one paragraph**, after the author line
and the page-1 footer:

> "L . F E R R E I R A - O D U Y A , M . K A S T R U P A N D S . R A H I M A N A N D **A Freeloader
> test fixture · generated from source, not scanned** C O N T E N T S Contents Abstract 1.
> Introduction 2. Instrumentation and Site 3. The Drift Model 4. Method 5. Results 6. Discussion 7.
> Limitations 8. Conclusions References 2 of 17 3· · · · · · · [~130 more] · · · 4· · · · [~120
> more] …"

`ch01-02.png` and `ch01-03.png` are two full screens of nothing but dot leaders and a bare page
number, ending "· · · · · · · · · A B S T R A C T 3 of 17".

**What the reader sees**

Chapter 2 of 21 is a screen and a half of `· · · · ·`. The status bar says "~2 min left" for it.
The entry titles and the page numbers have been separated from each other (all ten titles first,
then all ten leader-runs), so even the information content is destroyed — there is no way to tell
that "5. Results" is on page 11.

**Likely cause**

No TOC concept. The leader glyph `·` is body-sized so it is not furniture; `reflow` `:593-616`
concatenates the leader lines into the running paragraph.

**Suggested fix**

Detect a line consisting of ≥8 consecutive leader characters (`·`, `.`, `…`) optionally bracketed by
a label and a page number, and either (a) drop the whole block — a re-flowed reading app has no use
for print page numbers — or (b) collapse each leader run to a single entry and emit a nav list.
Dropping is almost certainly right, and it is a ~5 line change in `normalize` `:323-336`.

---

## 7. The title page is reduced to its running head: the one line that should have been stripped
is the only line that survives

**Severity: major**

**Evidence**

Truth p01 is the title page. Below the running head it carries, in order: the title "Thermal Drift
in Subsurface Sensor Arrays" set large and bold across the measure; the italic subtitle "Preprint -
Institute of Applied Geophysics, Report AG-2026-114"; a short centred rule; the author line
"L. FERREIRA-ODUYA, M. KASTRUP AND S. RAHIM ANAND" in letterspaced caps; and, at the page foot, "A
Freeloader test fixture · generated from source, not scanned".

The app's first chapter, `ch00-01.png` (Ch 1 of 21, "Front Matter"), contains exactly one block of
body text, and it is this:

> "T H E R M A L D R I F T I N S U B S U R F A C E S E N S O R A R R A Y S 1 of 17"

That is the page-1 running head plus the folio — the two things on p01 that are pure print
furniture — rendered as the chapter's only content, in bionic body type, wrapped across two lines
because it is 62 characters wide. `dumps:5-7` confirms one section, one `.paragraph`, 39 "words".
Everything on p01 that a reader would want is absent from the chapter: title, subtitle, rule,
authors, footer. None of it is destroyed — the extractor made the title line into the *next*
chapter's title and swept the subtitle, the author line and the footer into that chapter's body
along with the whole TOC (`dumps:11-26`, finding 6) — but the title page as the reader meets it
has had its content and its furniture swapped for each other.

**What the reader sees**

The book opens (from the chapter menu; the app itself starts the reader at the first content
chapter) on a screen headed "Front Matter" whose entire body is the book's own title spelled out
one letter at a time, followed by "1 of 17", followed by "Next Chapter →". The status bar offers
"~1 min left" for it. A reader who wanted to know who wrote the paper has to go to chapter 2 and
find the author line buried in front of 150 lines of dot leaders.

**Likely cause**

The same `furnitureKey` failure as finding 8, in its purest form. `furnitureKey` `:563-567` keys on
the whole normalised line, and PDFKit hands the running head over with its letterspacing baked in
as literal spaces — "T H E R M A L D R I F T …" — with the folio "1 of 17" appended. The identical
running head on p03 arrives as "A B S T R A C T 3 of 17", on p09 as "M E T H O D 10 of 17": no two
pages normalise to the same string, so the repeated-line strip at `:387-394` never fires on any of
them, and this one has no body text around it to hide in. Chapter splitting then treats the
orphaned line as a chapter's worth of content.

**Suggested fix**

Covered by the two changes in findings 5 and 8 — strip furniture at the glyph-run level by page
position and font size, and normalise letterspacing plus a trailing `\d+ of \d+` out of
`furnitureKey`. Either one alone empties this chapter. Additionally: once it is empty, drop the
chapter rather than shipping a titled chapter with no body, and consider building a real
front-matter chapter from p01's surviving parts (title, subtitle, authors) instead of leaking them
into the TOC chapter.

---

## 8. Running heads and folios are injected mid-sentence, and they break hyphen repair

**Severity: major**

**Evidence**

The running head and the "N of 17" folio survive as body text and land wherever PDFKit emitted
them — usually between the two footnote stacks or between the two columns. The most damaging
instance, `ch12-03.png` (truth p11→p12 column break):

> "Two features stand out. Residuals fall **monotoni- R E S U L T S 12 of 17 cally** with depth and
> asymptote at 8.7-9.3 mK…"

The word is *monotonically*. The hyphen-repair pass (`reflow` `:593-616`) would have rejoined
"monotoni-" + "cally", but the running head and folio were inserted between them, so the repair
failed and the reader gets a broken hyphenate with a page header inside it.

Other running-head intrusions (all mid-paragraph, all in bold bionic body type):
`ch05-03.png` "…no node sits below 160 m in any hole but B-01. **I N S T R U M E N T A T I O N A N
D S I T E 6 of 17**"; `ch10-02.png` "…enclosure time constant. **M E T H O D 10 of 17**";
`ch15-04.png` "…used in Table 3.1. **D I S C U S S I O N 14 of 17**"; `ch16-01.png` "…Halving it
would take the residual to 9.8 mK. **L I M I T A T I O N S 15 of 17** Residual error budget, share
of variance"; `ch18-02.png` "…which is what a tight bend produces. **C O N C L U S I O N S 16 of
17**"; `ch19-03.png` "…a mean upward revision of 3.8 mW m-2 . **R E F E R E N C E S 17 of 17**".

Dump `CH 15` block 6 and `CH 18` block 3 are *entirely* a running head — a whole content block
whose only content is "D I S C U S S I O N 14 of 17".

**What the reader sees**

Every few screens, a sentence is interrupted by the book's own title in wide-spaced capitals
followed by a page number that means nothing in a scrolling reader. It looks like a rendering bug,
because it is one.

**Likely cause**

`furnitureKey` `:563-567` keys on the whole normalised line. The running head text varies per
section ("METHOD", "RESULTS", "DISCUSSION"), and the folio varies per page, so no two lines
normalise identically and the repeated-line strip at `:387-394` never fires.

**Suggested fix**

Same glyph-run/position-based strip proposed in finding 5. Additionally, make `furnitureKey`
tolerant: strip trailing `\d+ of \d+` and leading letterspacing before keying, so "M E T H O D 9 of
17" and "M E T H O D 10 of 17" hash the same.

---

## 9. Hyphen repair deletes real hyphens, silently altering words

**Severity: major**

**Evidence**

Where a genuine hyphenated compound falls at a line break, the repair joins the halves and drops
the hyphen. Confirmed instances, app vs. PDF:

| App | PDF (truth) | Screenshot |
|---|---|---|
| "the **sandgravel** horizon between 19 and 38 m" | "sand-gravel" (p05) | `ch05-01.png` |
| "a **welldocumented** property of the FT-2200 family" | "well-documented" (p07) | `ch08-01.png` |
| "could be **crosschecked** against each other" | "cross-checked" (p10) | `ch10-04.png` |
| "24 free **pernode** offsets" | "per-node" (p11) | `ch12-01.png` |
| "advection in the **sandgravel** horizon" | "sand-gravel" (p12) | `ch12-03.png` |
| "ageing to a **tenyear** deployment" | "ten-year" (p15) | `ch17-03.png` |
| "Diurnal drift in **fibreoptic** thermometry" | "fibre-optic" (p17) | `ch20-01.png` |

**What the reader sees**

Words that do not exist. "sandgravel" appears twice and is the name of the aquifer unit the paper's
whole limitations section is about. In a bionic-highlighted column the malformed word is bolded on
its first three letters like any other, so nothing flags it as wrong.

**Likely cause**

`PDFExtraction.swift:593-616` (`reflow`) and `:556-561` (headings) join `X-` + `Y` unconditionally
as `XY`.

**Suggested fix**

Only drop the hyphen when the joined form is more plausible than the hyphenated form — cheapest
useful heuristic: keep the hyphen if the second fragment starts a word that also appears
hyphenated elsewhere in the document, or if both fragments are ≥4 characters and each is itself a
plausible word. A document-scoped frequency table of hyphenated compounds built during extraction
would resolve all seven cases above correctly.

---

## 10. The pull quote is flattened into prose and its attribution is fused with a footnote

**Severity: major**

**Evidence**

Truth p04 right column, bottom: a blockquote with a left rule, indented, followed by a right-aligned
italic attribution "— Kolbeck Ridge interim report AG-2024-071, section 3.4".

App, `ch04-02.png` — no rule, no indent, no italic, running straight on from the preceding
paragraph:

> "…agrees with the enclosure time constant measured on the bench. We record, with some
> embarrassment, that the apparent gradient between 15 and 92 m in B-05 changed by more than five
> per cent depending on the month in which the hole was logged. The instrument, not the rock, is
> telling us about the weather. — Kolbeck Ridge interim report AG-2024-071, section **3 Standard
> practice under the IAG field protocol, revision 6, section 4.2.** The protocol permits linear
> interpolation only where the deployment is shorter than 400 d; ours is not."

The attribution's "3.4" was split by the line break (`raw:143-145`); the "3" stayed with the
attribution and the "4" was lost, and footnote 3's body was appended. The reader is told the quote
comes from "section 3 Standard practice under the IAG field protocol".

Meanwhile the app *did* apply quote styling to the subtitle (finding 15) and to equations (3.4) and
(3.7), which are not quotes.

**Likely cause**

`blockify` `:762-837` opens a quote only on italic (`:827`). The quote body here is roman; only the
attribution line is italic, and it is too short to survive as its own block. The trailing `.4`
loss is the footnote-region problem of finding 1.

**Suggested fix**

Widen the quote trigger: a run of body-size lines whose left inset exceeds the column's body inset
by more than ~1 em, optionally terminated by a right-aligned line beginning `—`, is a blockquote.
Do not open quotes on italic alone — that is what is mis-typing the equations.

---

## 11. `CAUTION` callouts are handled two different ways in the same document

**Severity: major**

**Evidence**

The fixture has two `.callout(label: "Caution", …)` blocks.

- Truth p06 (grey card, right column) → `ch06-01.png`: **flattened into the body paragraph**, no
  card, no label styling: "…only through its interaction with the diurnal term.9 **CAUTION** The
  2025-02 recalibration was performed on spare nodes only. No node in the array was removed,
  disturbed or re-zeroed at any point in the analysed window…"
- Truth p10 (grey card with left rule) → `ch10-04.png`: **correctly rendered** as a bordered box
  with an amber `CAUTION` label — `dumps:281` shows `<box label='CAUTION'>`.

**What the reader sees**

The p06 caution — which warns that treating the 2025-02 recalibration as an in-place endpoint
"will misattribute 34 mK of interrogator ageing to the sensors" — reads as an ordinary continuation
of a paragraph about GNSS timekeeping, with the word CAUTION in the middle of it. The p10 caution
looks right. The inconsistency is more jarring than either behaviour alone.

**Likely cause**

Box detection `:649-668` — suspected to key on the leading rule/inset of the card. The p06 card has
no left rule (see truth p06 vs p10); the p10 card does.

**Suggested fix**

Detect the box by background fill or by a `LABEL`-in-caps line followed by an indented run, not by
the left rule alone.

---

## 12. The abstract's definition list collapses; keywords and data-availability run together

**Severity: major**

**Evidence**

Truth p03 renders `Keywords` and `Data availability` as a two-item definition list with bold terms
and hanging indents. App, `ch02-02.png`, one paragraph (`dumps:41-43`):

> "**Keywords** borehole thermometry; instrument drift; distributed temperature sensing;
> geothermal gradient; error budget; Kolbeck Ridge **Data availability** The decimated 10 min
> series for all 24 nodes, the QC masks of Table 4.1 and the fitting code of Listing 4.1 are
> deposited at the Institute repository under accession AG-D-2026-0114…"

The term "Kolbeck Ridge" (last keyword) and the term "Data availability" (next label) abut with no
punctuation, so the keyword list appears to end "…error budget; Kolbeck Ridge Data availability The
decimated…".

The abstract chapter then swallows the whole of §1 up to "…4.36 and not 1." (`ch02-03.png`,
`ch02-04.png`), because "1. Introduction" was not recognised as a heading (finding 5).

**Likely cause**

No definition-list kind; bold-term-plus-hanging-indent is not detected. `coalesce` `:895-907`
merges the two items.

**Suggested fix**

Detect bold run + tab/wide-space + body run at a consistent hanging indent and emit as a list with
term/definition pairs, or at minimum keep each definition as its own block so the terms do not abut.

---

## 13. The References page is read right-column-first: the first entry is a fragment and the last
is truncated

**Severity: major**

**Evidence**

Truth p17: left column holds Aldiss → Sandoval (the first line of Sandoval only); the right column
holds the *continuation* of Sandoval plus Vik. Correct reading order is left column, then right.
PDFKit returned right column first (`raw:830-835`), and the app reproduced that verbatim
(`dumps:472-496`, `ch20-01.png` → `ch20-03.png`):

Chapter "References" opens with:
> "**for** enclosure-mediated sensor drift. Review of Field Instrumentation, 87, 094701."

then Vik (2016), then Aldiss (2019)… and ends, after "The End", with:
> "Sandoval, P. and Vik, H. (2020). A conduction model"

**What the reader sees**

The bibliography begins with the word "for" and a dangling half-citation, and ends mid-title. The
one alphabetically-sorted structure in the whole document has its 12th entry split across the
first and last positions.

Additional damage in the same chapter: `ch20-02.png` shows Halvorsen (2021) and Institute of
Applied Geophysics (2024) merged into one paragraph, and `ch20-02.png` shows Lindqvist (2023)
broken into two blocks ("Lindqvist, A., Ferreira-Oduya, L. and Rahim Anand, S. (2023)." / "Divided-
bar measurements on the Kolbeck gneiss…"), with Mbeki (2022) then merged onto the end of the second.
The `.verse` block the fixture used (which preserves line breaks and hanging indents) is not
honoured; entries reflow as prose (`ch20-01.png` shows no hanging indents at all).

**Likely cause**

Column ordering, finding 1's part (1). The entry merging/splitting is `reflow`'s break heuristic
`:593-616` misjudging where an entry ends without indent information.

**Suggested fix**

Column segmentation (finding 1). Then, for bibliographies specifically, use the hanging indent —
a line at the column's left margin starts a new entry, a line indented from it continues one —
rather than sentence-final punctuation.

---

## 14. The processing-pipeline and numbered-procedure lists lose their markers or restart

**Severity: major**

**Evidence**

- Figure 2.3's timeline is typed as a `.bulletList` (`dumps:144-151`) but renders with **no bullet
  markers** (`ch06-02.png`) — an indented block that looks like a quotation.
- Figure 7.1's pie legend + the §7 lead sentence are typed as a `.bulletList` (`dumps:406-407`),
  also markerless (`ch17-01.png`), so the chapter's opening sentence sits inside a phantom list.
- The seven-step estimation procedure (truth p09→p10) is split into two `.numberedList` blocks
  (`dumps:243-254`) separated by footnote 14 and the running head. `ch10-02.png` shows items 1–6,
  then two paragraphs of unrelated text, then `ch10-03.png` shows item **7** as a fresh single-item
  list. The dump confirms the second list re-derives its number from the text ("[7.]"), so the
  numbering happens to be right — but the visual break makes it read as an eighth thing.

**Likely cause**

List detection `:620-643` produces a `.bulletList` for the timeline/legend on the strength of the
leading token pattern, but the marker glyph is absent so `ColumnView.swift:518-570` draws nothing.
The numbered-list split is the footnote-region problem of finding 1.

**Suggested fix**

Do not emit `.bulletList` when no marker glyph was found — emit `.paragraph`. Separately, when two
`.numberedList` blocks are separated only by material that gets classified as footnote/furniture,
merge them (extend `coalesce` `:895-907`).

---

## 15. Code listings lose all indentation and leak their language tag as content

**Severity: minor**

**Evidence**

Truth p10 Listing 4.1 is properly indented Python inside a grey panel with a small `python` tag in
the panel's top-right corner. App, `ch10-03.png`:

```
def drift(z, t, p):
a, l, tau, b, g = p
s = surf(t − tau)
d = a * s * np.exp(−z / l)
d += b * np.log1p(t / 30.0)
d += g * (volts(t) − 12.0)
return d
python
fit = least_squares(resid, p0,
loss='soft_l1',
f_scale=0.02,
x_scale=SCALE)
```

Every line is flush left — the function body is no longer distinguishable from the module level —
and the panel's `python` chip has become a line of code between `return d` and `fit = …`. The
MATLAB listing (`ch10-04.png`) is the same: `matlab` renders as a **bold body paragraph immediately
above** the panel, and the continuation-line indentation of the `least_squares(` call is gone.

**What the reader sees**

Python whose indentation — the only thing that defines its control flow — has been deleted, with a
stray bareword `python` in the middle of it.

**Likely cause**

`normalize` `:323-336` collapses leading whitespace; the language chip is a separate text run at
body-adjacent size and is not recognised as chrome.

**Suggested fix**

In `looksLikeCode` `:679-685` / the code branch `:687-690`, reconstruct leading indentation from
each line's x-origin relative to the panel's left edge (already available from the line rects) and
emit it as spaces. Recognise a short single-word run at the panel's top-right as the language tag
and store it on the block rather than in its text.

---

## 16. The subtitle is rendered as a blockquote

**Severity: minor**

**Evidence** `ch01-01.png`: "Preprint - Institute of Applied Geophysics, Report AG-2026-114" is
drawn in italic with a left vertical rule, directly under the title (`dumps:11-12`,
`<quote>`). Truth p01 shows it as a centred italic subtitle above a short rule.

**Likely cause** Quote opens on italic (`:827`); the subtitle is the only italic run on the page.

**Suggested fix** Covered by the quote-trigger change in finding 10: require an indent, not just
italic.

---

## 17. Drop-cap initials are split from their word

**Severity: minor**

**Evidence** Three of the five drop-cap paragraphs come through with the initial detached:
- `ch04-03.png`: "2. Instrumentation and Site **T he** Kolbeck Ridge test field occupies 1.4 km2"
- `ch08-04.png`: "4. Method **F itting** proceeds in a single pass over the whole array"
- `ch13-01.png`: "6. Discussion **T hree** questions follow from Section 5"

("Validation", "Instrument" and "We" came through intact.) No paragraph in the app renders with a
drop cap; the fixture's `dropCap: true` is a print-only effect and its loss is expected.

**Likely cause** The drop-cap glyph is a separate text run at ~3× body size, so it is its own line
in the extraction and `normalize` `:323-336` joins it with a space.

**Suggested fix** When a single-character line at ≥2× body size is immediately followed on the same
baseline band by a body-size line, concatenate without a space.

---

## 18. Footnote markers fuse to the preceding word, creating fake decimals

**Severity: minor**

**Evidence** Superscript markers are flattened to inline digits and joined to whatever precedes
them. Where the preceding token ends in a number or a period, the result reads as a value:

- `ch10-01.png`: "…over a box twice the width of the intervals in **Table 3.1.14**" — footnote 14,
  reads as section 3.1.14.
- `ch09-01.png`: "…no threshold was tuned after inspecting **residuals.13**"
- `ch02-03.png`: "…dominated not by the ground but by the apparatus watching **it.1**"
- `ch17-01.png`: "…including bands below the **aquifer.21**"
- `ch08-01.png`: "…a welldocumented property of the FT-2200 **family.11**"
- `ch12-01.png` (implicitly, in the ablation text) "…we keep the **term.18**"

All 24 markers are affected.

**Likely cause** No superscript handling; `PDFFontScan.swift` reads bold/italic/mono but the
baseline offset is not carried into `block(for:)`.

**Suggested fix** If footnotes are extracted as their own region (finding 1), the marker can be
turned into a real superscript or simply dropped. Dropping is acceptable and is a one-line
regex on `\.\d{1,2}(?=\s|$)` — but only once footnote *bodies* are also removed, or the reader
loses the only link between them.

---

## 19. Chapter-level layout, palette and typography

**Severity: minor** — noted for completeness, not a defect.

The book title chapter (`ch01-01.png`) sets the title across two lines at large weight with the
eyebrow "THERMAL DRIFT IN SUBSURFACE SENSOR ARRAYS" above it in amber small caps — this is the
running head being *used well* as a chapter eyebrow, and it appears on every chapter opener. It is
the one place the running head adds value. Do not remove it when implementing the furniture strip
in findings 5/8 — synthesise it from the book title instead.

---

## What works well — do not regress

- **Body prose is genuinely good.** The abstract (`ch02-01.png`, `ch02-02.png`), §1 (`ch02-03.png`
  → `ch02-05.png`), §5.3 (`ch13-01.png`), §6.3 (`ch16-01.png`) and §8 (`ch19-01.png` →
  `ch19-03.png`) read cleanly. Justification, measure, leading and the bionic highlight are all
  comfortable at 1300 px in the warm-paper dark palette.
- **Inter-column hyphenation within a single column is repaired correctly** in the common case:
  "correc-/tion" → "correction", "instru-/mental" → "instrumental", "sequen-/tially" →
  "sequentially", "refer-/ence" → "reference". Only genuine compounds are damaged (finding 9).
- **Bullet lists with real markers render properly** — §1.1's four claims (`ch03-02.png`) and §7's
  five limitations (`ch17-01.png`, `ch17-02.png`) have amber markers, correct hanging indents, and
  the bold lead-ins ("**Single completion type.**", "**No advective term.**", "**Fixed t0.**") are
  preserved.
- **The numbered procedure (steps 1–6) renders with correct amber numerals and indentation**
  (`ch10-02.png`).
- **The p10 CAUTION callout is a correct bordered card** with an amber label (`ch10-04.png`).
- **Code panels look right** where the content really is code (`ch10-03.png`, `ch10-04.png`) —
  monospace, dark ground, adequate padding.
- **Unicode survives**: `ℓ`, `κ`, `λ`, `Γ`, `ΔΓ`, `σ`, `τ`, `β`, `γ`, `√`, `∂`, `Σ`, `∫`, `→`,
  `°C`, `µm`, `±`, `×`, `T̂`, `D̂`, `L̂`, `D̄` all render (`ch07-01.png`, `ch08-01.png`,
  `ch15-02.png`, `ch15-03.png`). No mojibake anywhere in 63 screenshots.
- **Chapter headings, where detected, are set well** — two-line wrap handled cleanly on
  "2.1 Borehole geometry and stratigraphy" (`ch05-01.png`) and "6.3 Is the remaining error worth
  attacking?" (`ch16-01.png`).
- **Chapter boundaries have proper end-of-chapter affordances** ("Next Chapter →", "The End") and
  the progress/percentage readout is consistent.
