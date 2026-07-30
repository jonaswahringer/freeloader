# PDF fidelity audit — 01-tidewater-literary ("Tidewater")

Trade non-fiction, 31 pages, 5 chapters + title page + contents. Fixture intent:
`Tools/PDFFixtures/Sources/pdffixtures/Books/Tidewater.swift`.

## Summary

The prose survives. Almost nothing else does.

Read as a continuous column, Tidewater is legible and mostly correctly ordered — sentences are
intact, chapter titles and tier-1 headings are right, bullet and numbered lists render beautifully,
block quotes get their rule and italic, and the one code block gets a proper mono panel. A reader
who only wants the argument can get it.

But every *structural* element in the book has been dissolved into body prose, and in four places
text is silently **deleted**. The single worst defect is a one-line rule in the furniture stripper
that deletes any line consisting only of digits: that rule eats a quotation's date (`1897`), two
page numbers out of the contents, and the two largest values off a bar chart — including the `41`
that the very next sentence of the book refers to ("Forty-one days a year is not a flood"). Nothing
warns the reader; the words simply are not there.

Second worst: **every tier-2 heading in the book is gone**, absorbed mid-sentence into the paragraph
before it. Six section breaks vanish. The reader gets "…an eccentricity of the original builder. A
Convenience, Then a Proof A mark cut for the convenience of unloading became…" and has no way to
know a new section started.

Third: the table, the timeline and the bar chart become undelimited number soup ("Date Peak (ft)
Wind at peak Streets under water 4 Nov 1898 9.2 ENE 54 kn Water, Dock, Fell 12 Feb 1911 8.7 NE 47
kn…"), and the chrome that *is* applied — the box card — lands on the wrong things: on plate
captions for photographs that aren't there, and on footnote bodies.

**Counts: 7 blockers, 9 majors, 4 minors.**

### Evidence note for whoever fixes this

`/tmp/flkit/app/01-tidewater/ch05-*.png` and `ch06-*.png` are byte-identical captures of the *same*
app chapter (Chapter Five, "Ch 6 of 6" in the status bar). **Chapter Four ("A Vocabulary of Going
Under", app "Ch 5 of 6") was never screenshotted.** Findings about Chapter Four below are grounded
in the importer dump (`/tmp/flkit/dumps/01-tidewater.txt`) and the truth pages (p21–p26) only; they
should be re-checked on screen after fixing.

Screenshot → app chapter mapping: `ch01` = Front Matter, `ch02` = Chapter One, `ch03` = Chapter Two,
`ch04` = Chapter Three, `ch05`/`ch06` = Chapter Five.

---

## 1. Bare-number lines are silently deleted, taking real content with them

**Severity: blocker**

**Evidence**

- `Freeloader/Import/PDFExtraction.swift:388` — `if isPureNumber(l.text) { return true }` inside
  `isFurniture`, with `isPureNumber` at `:588-590` matching `^([0-9]+|[ivxlcdm]+)$`. Any line that
  is *only* an integer or roman numeral is dropped unconditionally, before any positional or
  repetition test.
- **A quotation loses its date.** Truth p6 sets Silas Kell's letter with the attribution
  "— Silas Kell, harbourmaster, to the Wrenmouth Harbour Commission, 3 April 1897", where `1897`
  wraps to its own line. Raw text `/tmp/flkit/raw/01-tidewater-literary.txt:107-108` has exactly
  those two lines. App (`ch02-07.png`) reads: **"— Silas Kell, harbourmaster, to the Wrenmouth
  Harbour Commission, 3 April The Commission declined the second mark."** Dump line 70 confirms.
  The year is gone from a book whose entire argument is chronological.
- **The contents page loses two page numbers.** Truth p2 lists all five chapters with folios
  3 / 9 / 15 / 21 / 27. In the raw text the `15` and `21` sit on their own lines. App
  (`ch01-01.png`, `ch01-02.png`): "Chapter Three: Eleven Floods and a Habit of Forgetting · · ·
  Chapter Four: A Vocabulary of Going Under · · ·" — no numbers at all for those two; only
  `3`, `9`, `27` survive.
- **A bar chart loses its two largest bars.** Truth p19 (Figure 3.2) plots 1.2, 2.0, 3.4, 6.1,
  11.5, 24.8, **41.0**. Raw lines 401–411 contain `50 41 40 30 24.8 20 11.5 10 6.10 3.40 2 1.20 0`
  (values interleaved with axis ticks). App (`ch04-08.png`): "days **24.8 11.5 6.10 3.40 1.20**
  1900s 1920s 1940s 1960s 1980s 2000s 2020s". Every integer — the `41` value, the `2` value and all
  six axis ticks — was deleted; only the decimals survived. Three lines later the book says
  "Forty-one days a year is not a flood. It is a schedule.", referring to a number the reader has
  just been prevented from seeing.

**What the reader sees**

Nothing. There is no ellipsis, no gap, no marker. A date, two contents entries and a chart's peak
value are simply absent, and the surrounding sentences still read as complete, so the loss is
undetectable from inside the app.

**Likely cause**

`PDFExtraction.swift:388`. The rule was presumably written for bare page folios, but this fixture's
folios are already caught by the repeated-key test (`:390-391`, `furnitureKey` at `:563-567`
normalises "Page 4 of 31" → "page # of #"), so the number rule is doing no useful work here and only
destroys content.

**Suggested fix**

Make `isPureNumber` a *hint*, not a verdict. Require corroboration before dropping: the line must be
short, at the extreme top or bottom of its page, and either repeat across ≥ `repeatThreshold` pages
or fall in a monotone folio sequence. A number sitting in the middle of a text column, or adjacent to
a line ending in a comma / a wrapped attribution, must be kept.

---

## 2. Table 3.1 is flattened into an unparsable number run, then glued to the next paragraph

**Severity: blocker**

**Evidence**

Truth p16: a four-column, eight-row ruled table (Date / Peak (ft) / Wind at peak / Streets under
water). App `ch04-03.png` renders one continuous justified prose block:

> "Date Peak (ft) Wind at peak Streets under water 4 Nov 1898 9.2 ENE 54 kn Water, Dock, Fell 12 Feb
> 1911 8.7 NE 47 kn Water, Dock 26 Sep 1934 10.4 ESE 61 kn Water, Dock, Fell, Brine … 14 Oct 2019
> 12.3 SE 31 kn All below Union Street **It is tempting, faced with a column of figures like that,
> to feel the argument has been made…**"

Dump lines 198–204 confirm the table and the following paragraph are a single `<paragraph>` block.

**What the reader sees**

Eight rows of tidal data run together with no row or column boundary, so no reading can recover
which wind speed belongs to which date. Then, with no break at all, the author's commentary starts
mid-line — the reader cannot tell where the data stops and the prose resumes. This is the paragraph
that says "It is tempting, faced with a column of figures like that…", and there is no column of
figures, only a smear.

**Likely cause**

`ContentBlockKind` (`:71-80`) declares `.table` but nothing ever produces it (noted in CONTEXT). Cell
text arrives from PDFKit as ordinary lines and falls through `block(for:)` (`:706-751`) to
`.paragraph`; `reflow` (`:593-616`) then concatenates them because no cell line ends a sentence
short.

**Suggested fix**

Two separable pieces of work. Minimum: detect a run of lines with consistent multi-column x-offsets
and emit *one line per row*, preserving row boundaries even without a real table renderer — and
force a paragraph break after the run. Better: actually produce `.table` and give `ColumnLayout`
(`:1226-1325`) a case for it.

---

## 3. Figure 3.2 (bar chart) becomes a number soup with labels detached from values

**Severity: blocker**

**Evidence**

App `ch04-08.png`:

> "Days per year with water above the Kell's Wharf mark days 24.8 11.5 6.10 3.40 1.20 1900s 1920s
> 1940s 1960s 1980s 2000s 2020s Figure 3.2. Decadal mean of days on which observed high water
> reached or exceeded the 1884 mark. …"

Truth p19 shows a labelled bar chart. Five values are listed in *descending* order, the seven decade
labels in *ascending* order, so pairing them is impossible even for a determined reader; two values
are missing entirely (see finding 1); and `6.1` and `3.4` are shown as `6.10` and `3.40` because
they are chart tick labels rendered with trailing zeros.

**What the reader sees**

A line of orphan decimals followed by a line of orphan decade labels, then a figure caption
explaining a figure that is not on screen, then the next paragraph of body prose — all in one
unbroken run.

**Likely cause**

No figure/vector representation in the import path at all (CONTEXT). Chart text lands as body lines.

**Suggested fix**

At minimum, recognise the caption prefix (`Figure N.N.` / `Plate N.`) and use it as a hard block
boundary plus a distinct block kind, so a figure's stray text is at least fenced off from the prose
around it rather than sentence-merged into it. Ideally, drop unattributable chart scaffolding text
(axis ticks) and keep the caption as the figure's stand-in.

---

## 4. Figure 2.1 (timeline) is flattened into prose and buried inside a footnote

**Severity: blocker**

**Evidence**

Truth p12 is a full-page vertical timeline: eight year/event pairs. App `ch03-07.png` / `ch03-08.png`
renders it mid-paragraph, immediately after footnote 5's text:

> "…They are excluded from every reconstruction I am aware of, including my own. **1874 Harbour
> Commission opens the first tide book 1897 Four hundred feet of dry-laid granite seawall 1911 Alma
> Pryor appointed tide clerk 1934 The Michaelmas flood breaches the wall at Fell Street 1953 Pryor
> retires; readings pass to the coastguard station 1961 Tide Office closed; ninety-one boxes go to
> the Custom House 1988 Collection deposited with the Ossipaug County Archive 2019 October flood;
> the archive is carried inland overnight Figure 2.1. A century and a half of Wrenmouth's water…**"

Dump lines 146–152 show all of this inside one `<paragraph>`.

**What the reader sees**

A wall of alternating years and clauses with no punctuation between entries, wedged between a
footnote about Voss's rounding and the next body paragraph. It reads as a typo storm. The year
labels are *not* stripped here (they're followed by text on the same extracted line), which is why
this survives at all — inconsistently with finding 1.

**Suggested fix**

Same as finding 3 — caption-prefix-anchored fencing, plus a `year + text` run detector that emits
one item per event (the existing `.bulletList` chrome would already read well here).

---

## 5. Every tier-2 heading in the book is lost, absorbed into the preceding paragraph

**Severity: blocker**

**Evidence** — six instances, all confirmed on screen or in the dump:

| Heading (fixture `.heading(level: 2, …)`) | Truth page | App |
|---|---|---|
| "A Convenience, Then a Proof" | p6 | `ch02-06.png`: "…an eccentricity of the original builder. **A Convenience, Then a Proof** A mark cut for the convenience of unloading became…" |
| "The Rule of the Wet Thumb" | p11 | `ch03-05.png`: "…the family has always assumed a connection. **The Rule of the Wet Thumb** Pryor's method survives in a single sheet…" |
| "What They Sang About It" | p12 | `ch03-09.png`: "…the shelf went out with the wall it was fixed to. ¶ **What They Sang About It** The Congregational hymnal printed at Wrenmouth in 1902…" |
| "What a Number Leaves Out" | p17 | `ch04-05.png`: "**What a Number Leaves Out** Michaelmas is the flood the town owns…" (run into the paragraph, no break above) |
| "Two Kinds of Knowing" | p23 | dump line 294: "…raised its floor eleven inches in 2021. **Two Kinds of Knowing** Working through the oral histories…" |
| "The Distance Between a Record and Its Place" | p28 | `ch05-05.png`: "…The temperature and humidity are excellent. **The Distance Between a Record and Its Place** An archive is not only its contents…" |

Contrast: all five tier-1 headings ("A Town Built at the Height of Its Cargo", "Forty-Two Years of
Half Inches", "The Record, Such As It Is", "Words for Water That Is Not Weather", "Ninety-One Boxes,
Sixty-Three Saved") are detected correctly and become section titles.

**What the reader sees**

Half the book's section structure is invisible. A sentence ends and a title-cased phrase appears
mid-line, reading like a stray capitalised noun phrase; the reader has to reconstruct that a section
break happened. In the app's chapter/section navigation these sections do not exist at all.

**Likely cause**

`isHeading` at `PDFExtraction.swift:411-419`: `size >= body * 1.4`, or bold and `size >= body * 1.2`.
The tier-2 headings in this fixture are bold but set at (or very near) body size, so neither branch
fires. Tier-1 headings are larger and coloured, hence detected. **Suspected**, but the pattern —
exactly the level-2 headings and no others — is consistent across all six.

**Suggested fix**

Add a bold-at-body-size branch guarded by shape rather than size: a short standalone line (well under
the median line length), bold, title-cased, no terminal punctuation, following a line that ended a
sentence. `PDFFontScan.swift` already supplies the bold trait.

---

## 6. Footnotes: markers glue to the preceding word, and bodies land mid-sentence as body prose

**Severity: blocker** (a sentence is split by unrelated text) / major for the marker cosmetics

**Evidence**

- *Marker.* Truth p3 has a superscript `¹` after "at half tide." App `ch02-01.png`: "…could come
  alongside at half **tide.1** It is now the most litigated measurement…". Same at
  `ch02-05.png` "a total of fourteen **inches.2** She spoke of it", `ch04-04.png` "the borough never
  **justified.7**", `ch04-07.png` "the thing that **failed.9**", `ch05-05.png` "records four hundred
  and **six.14 The material is safer and it 14 Custom House reader registers…**".
- *Body splits a sentence.* Truth p3–p4: "…you could roll a hogshead from a schooner's deck to a
  warehouse floor / *[page break]* / without once lifting it." App `ch02-02.png` → `ch02-03.png`
  renders: "…to a warehouse floor **1 The chisel work is usually credited to Ezra Doane, borough
  mason, … See Wrenmouth Borough Disbursements, 1884, f. 61.**" and then, as a *separate one-line
  paragraph*, "**without once lifting it.**" Dump lines 33–37 confirm.
- *Same again* at `ch05-05.png`: "the Custom House day-book records four hundred and six.14 The
  material is safer and it **14 Custom House reader registers, 2011–2019, WRN-ADMIN/14. … exceeds two
  hundred.** is less used, and the second fact is not a footnote to the first." — the sentence
  "The material is safer and it is less used" is cut in half by 45 words of footnote.
- *Chrome misfires inconsistently.* Footnote 6 renders as a **box card** floating after the chapter's
  final paragraph (`ch03-10.png`, "6 The Wrenmouth Selection, printed by subscription…"). Footnotes 7
  and 9 also get box cards (`ch04-04.png`, `ch04-07.png`) — footnote 7's card additionally swallows
  the Plate II caption. Footnotes 1, 2, 4, 8, 13, 14, 15 get no card at all and read as body prose.
  So the same element type gets three different treatments within one book.

**What the reader sees**

Sentences that stop mid-clause and resume 40 words later after an unannounced digression; numbers
fused to the ends of words ("tide.1", "of.13 13"); and a bordered card at the end of Chapter Two
containing a bibliographic note with no visible relationship to anything.

**Likely cause**

No footnote concept in the import path (CONTEXT). Footnote bodies are extracted as ordinary lines at
the page foot and reflowed into whatever paragraph was open. The box-card inconsistency comes from
`block(for:)` `:649-668` firing on some of these runs and not others, then `coalesce` (`:895-907`)
folding neighbours in.

**Suggested fix**

Detect the footnote zone: a horizontal rule near the page foot plus a run of lines at < body size,
opening with a bare integer that matches a superscript-height digit earlier on the same page. Emit
them as a distinct kind rendered at the end of the *section*, and — crucially — never let them
interrupt the reflow of the body run they physically follow. Keep the superscript marker as a
raised, non-word-joined glyph.

---

## 7. The code block is clipped horizontally — a line of the finding aid is truncated

**Severity: blocker**

**Evidence**

Fixture source (`Tidewater.swift:312`): `CONDITION    Series 3 lost 13/10/2019. Boxes 44-51 unfit for
production.` Dump line 369 has it in full. App `ch05-03.png` renders inside the mono panel:

> `CONDITION Series 3 lost 13/10/2019. Boxes 44−51 unfit for product:`

The line is cut at the panel's right edge; "production." becomes "product:". The `TITLE` line
(`…observation books and papers`) also runs to the very edge.

**What the reader sees**

A truncated word with a stray colon, in a panel that gives no scroll affordance and no ellipsis —
so it looks like the source document says "product:". Given the whole passage argues that "unfit for
production" is "the professional formula for gone", the clipped word is the point of the page.

**Likely cause**

The code-panel layout in `ColumnView.swift:518-570` / `ColumnLayout.swift:1226-1325` uses a
fixed-width mono panel with no wrap and no horizontal scroll. **Suspected** — worth confirming
whether the clip is layout or a truncating text measure.

**Suggested fix**

Soft-wrap code lines with a continuation indent, or shrink the mono size to fit the widest line,
or give the panel horizontal scroll. Never clip silently.

---

## 8. Verse is flattened into prose; line breaks and indents are lost

**Severity: major**

**Evidence**

- Truth p13, the Sarah Loewe hymn, is set as eight indented verse lines. App `ch03-09.png` renders
  two prose paragraphs: "**O Thou that set the bound of sea and bade the proud wave stay, Remember
  them that keep the quay and them that watch the bay.**" / "**For we have built upon the sand and
  called the building good, And Thou hast held it by the hand these hundred years of flood.**"
  Dump lines 163–165.
- Truth p30, the planning-document extract (fixture `.verse`, five lines). App `ch05-07.png` /
  `ch05-08.png`: "**It is not intended that the lower town be defended beyond the point at which
  defence is prudent; nor that it be abandoned before that point; and the Board acknowledges that it
  does not know, and cannot presently discover, where that point lies.**" — set as an ordinary
  indistinguishable body paragraph.

**What the reader sees**

The hymn reads as two run-on sentences with capitals in odd places ("stay, Remember them"). The
planning sentence — which the author explicitly frames as "a single sentence that I think will be
quoted long after the rest is forgotten" — arrives with no visual weight at all: no rule, no indent,
nothing to distinguish it from the paragraph above.

**Likely cause**

`reflow` (`:593-616`) joins any line that does not end a sentence short; verse lines end in commas
or nothing. There is no verse block kind.

**Suggested fix**

Detect a run of short lines (well under median) with a consistent left margin and alternating indent,
inside a region with no justified line. Preserve line boundaries. Even routing these to `.quote`
with hard line breaks would be an improvement.

---

## 9. The nine-term definition list is flattened and arbitrarily grouped

**Severity: major** (not screenshotted — see evidence note)

**Evidence**

Truth p22 sets nine hanging-indent definitions, each with a bold term. Dump lines 261–286 show them
distributed across six `<paragraph>` blocks with no pattern: block 1 holds footnote 10 plus "blue
tide"; block 2 holds "the drain-back" *and* "greening"; block 3 "kell" alone; block 4 "marsh money"
alone; block 5 holds "the sweet line", "wrack week" *and* "to shelf up"; block 6 "going under". Term
and gloss are fused: "blue tide A flood arriving on a clear day, with no wind…".

**What the reader sees**

Nine glossary terms with no visual separation from their definitions, clumped into arbitrary
paragraphs — so the boundary between "…worked in cellars." and "greening The pale bloom of algae…"
is invisible. The chapter's whole point is these nine words.

**Likely cause**

Same `reflow` sentence-end heuristic; `.definitions` has no representation.

**Suggested fix**

Detect hanging-indent runs (first line flush, continuations indented) with a bold lead token; render
as a description list, or at minimum one item per term using the existing list chrome.

---

## 10. Epigraph attributions are body text, glued to the first paragraph of the chapter

**Severity: major**

**Evidence**

Every chapter. The epigraph itself renders correctly as an italic rule-marked quote; the attribution
does not:

- `ch03-01.png` (Chapter Two): "— Observation book 9, entry for 18 August 1929 **Alma Pryor was
  twenty-six when the Harbour Commission appointed her tide clerk…**" — one paragraph.
- `ch04-01.png` (Chapter Three): attribution "— Hollis Vantry, oral history transcript 31 (1979)"
  correctly on its own line, but as plain bold body text, not as an attribution.
- `ch05-01.png` (Chapter Five): "— Ossipaug County Archive, collection description **WRN-TID Nella
  Fowkes was the county archivist for nineteen years…**"
- Mid-chapter quote attributions behave the same: `ch02-07.png` "— Silas Kell … 3 April The
  Commission declined the second mark. It cost money…"; `ch03-04.png` "— Alma Pryor, observation book
  12, 4 October 1931 **What she was describing…**"; `ch04-07.png` "— Amos Teague, testimony to the
  inquest, 29 September 1934 **Teague was right and the record is wrong…**"; `ch05-07.png`
  "— Nella Fowkes, in conversation, February 2023 ⁂ **Wrenmouth's own plan…**".

**What the reader sees**

The person being quoted and the sentence that follows are one continuous line, so "3 April The
Commission declined" and "1931 What she was describing" read as broken grammar. Six times in the
book.

**Likely cause**

`promoteCitations` (`:853-870`) only fires when the citation is the last item of a `.quote` block
whose previous item ended a sentence *and* the citation is ≤ 60 chars (`citationLimit`, `:875`).
Here the attribution arrives as a separate paragraph run because `blockify` (`:762-837`) closes the
quote on its full stop, and the following body sentence has already been reflowed onto the same run
by `reflow` — so by the time `promoteCitations` looks, the item is no longer short and no longer
last.

**Suggested fix**

Promote on the em-dash/en-dash prefix: a line beginning `—`/`–` immediately after a closed quote is an
attribution regardless of length, and must terminate its run so the next paragraph starts clean.

---

## 11. Plate captions render as box cards for photographs that are not there

**Severity: major**

**Evidence**

Five plates. Their treatment is inconsistent:

- Plate I (truth p5) → `ch02-04.png` / `ch02-05.png`: a bordered **box card** containing "Plate I.
  Kell's Wharf at first light, looking north toward the fish house, c. 1911. The bollard is the pale
  post at left; the chiselled line sits just above the photographer's waterline. Photographer
  unknown; glass negative, Ossipaug County Archive." — with no image above it.
- Plate II (truth p17) → `ch04-04.png`: **inside footnote 7's box card**, appended to it: "…that
  nobody can now remove. Plate II. Fell Street on the morning after the Michaelmas flood…"
- Plate V (truth p29) → `ch05-04.png`: plain body prose, glued into the middle of the paragraph
  about Ashlow: "…which is the difficulty." Plate V. The Ashlow store, interior, 2022. …The
  temperature and humidity are excellent. The Distance Between a Record and Its Place An archive is
  not only its contents."
- Plate III (truth p23) and Plate IV (truth p26) → dump lines 292 and 333: plain paragraphs, each
  glued to the following body paragraph.

**What the reader sees**

A card announcing "The bollard is the pale post at left" when there is no picture and no left. Then,
three chapters later, the same kind of text with no card at all, mid-sentence. The reader cannot
tell that a plate existed, only that the prose occasionally describes something invisible.

**Likely cause**

Images have no representation in the import path (CONTEXT); `.caption` is declared at
`ContentBlockKind` `:71-80` but never produced, so caption text falls to `.paragraph` or trips the
box detector at `:649-668`.

**Suggested fix**

Produce `.caption` for runs beginning `Plate <roman>.` / `Figure <n.n>.`, render it distinctly (small,
centred, no card), and — since the image is genuinely missing — consider an explicit "[image not
imported]" placeholder so the reader knows why the caption has no referent. At minimum, always force
a paragraph break before and after.

---

## 12. Callout boxes lose their card; the label becomes shouted inline capitals

**Severity: major**

**Evidence**

Three callouts, all rendered as plain body paragraphs with the label fused to the first sentence:

- Truth p7, a cream card headed "A NOTE ON SOURCES". App `ch02-08.png`: "**A NOTE ON SOURCES** The
  Wrenmouth material is scattered across four repositories and one private garage. …" — no card, no
  tint, no rule; and it runs on into the next body paragraph (see finding 13).
- "ON THE DATUM" (truth p20) → `ch04-09.png`: "**ON THE DATUM** Every height in this book is
  referred to the Wrenmouth borough datum of 1929…", and continues without a break into "The eight
  forgotten floods are listed in the appendix…" — two distinct blocks merged.
- "A NOTE ON NAMES" (truth p25) → dump line 326: same shape.

**What the reader sees**

An aside meant to be set apart reads as body text that suddenly SHOUTS four words and then continues
in a different register — and then merges into the next paragraph, so the aside never visibly ends.
Meanwhile the box-card chrome that *should* be here is being spent on plate captions and footnotes
(findings 6 and 11).

**Likely cause**

The label is set in small caps at body size, so it is not a heading (`isHeading` `:411-419`), and the
box detector (`:649-668`) does not fire on these runs.

**Suggested fix**

Treat a leading all-caps short line as a `box` label. Given `.box` chrome already exists and looks
right (`ColumnView.swift:518-570`), this is largely a routing fix — and it should displace the
mis-targeted box cards elsewhere.

---

## 13. Paragraph breaks are dropped whenever a paragraph's last line is full width

**Severity: major**

**Evidence**

This is the mechanism behind most of the gluing above, but it also merges plain body paragraphs with
each other:

- `ch03-02.png` (Chapter Two): "…the most disciplined observer this coast has ever had. **The work
  itself was tedious in a way that is difficult to convey.**" Truth p9 has these as two indented
  paragraphs. Dump line 106 confirms one block.
- `ch02-03.png`: the whole of "The men who laid out the streets…" and "What changed was not the
  ambition but the arithmetic…" (truth p4, two paragraphs) are one block — dump lines 40–48.
- `ch04-09.png`/`ch04-10.png`: the "ON THE DATUM" callout and "The eight forgotten floods are listed
  in the appendix…" merge across an explicit `.space(8)` separator in the fixture.

**What the reader sees**

Paragraphs of 200+ words with no indent or break where the author put one. In a book whose rhetoric
depends on short paragraphs landing hard ("Both are true. Only one of them is remembered."), the
pacing is lost.

**Likely cause**

`reflow` at `PDFExtraction.swift:593-616`: a paragraph only closes when `endsSentence && t.count <
shortLine` (`shortLine = medianLen * 0.8`). A justified paragraph whose final line happens to fill the
measure never closes.

**Suggested fix**

PDFKit does expose line bounds via the selection API even though the current extractor does not use
them — use the y-gap between consecutive lines (a paragraph gap is measurably larger than leading)
and the first-line indent as the primary break signal, keeping the length heuristic as a fallback.

---

## 14. Hyphen repair destroys genuine hyphens

**Severity: major**

**Evidence**

- Raw line 26 ends "…a squat granite post, waist-" and continues "high, its northern face…" (truth
  p3 confirms the compound "waist-high"). App `ch02-01.png`: "**a squat granite post, waisthigh,**
  its northern face scarred by a century and a half of hawser burn."
- Same defect at `ch05-02.png`: "including the contractor's **daybooks** for the 1897 wall" — fixture
  and truth p27 both have "day-books". (The word is correct elsewhere in the same book:
  `ch02-11.png` "the contractor's **day-books** for the 1897 wall", where it did not break across a
  line.)

**What the reader sees**

Misspelled words in an otherwise clean text. "waisthigh" appears in the book's first sentence.

**Likely cause**

`reflow` `:598-601` — `if current.hasSuffix("-"), let first = t.first, first.isLowercase { drop the
hyphen and join }`. The heading path already knows better: `joinHeading` (`:556-561`) keeps the
hyphen when the continuation is uppercase, but neither path handles a genuinely hyphenated compound
whose second element is lowercase.

**Suggested fix**

Consult a dictionary/lexicon (or a frequency list of hyphenated compounds), or use the simple
heuristic that both fragments are themselves valid words *and* the joined form is not — "waist" +
"high" both real, "waisthigh" not; versus "measure" + "ment". A lookup table of the common cases
would cover most of it.

---

## 15. The drop-cap paragraph is split, leaving an orphan one-line paragraph

**Severity: major**

**Evidence**

Truth p3–p4: Chapter One's opening paragraph runs "…you could roll a hogshead from a schooner's deck
to a warehouse floor / without once lifting it." App `ch02-03.png` shows "**without once lifting
it.**" as a standalone paragraph, on its own, immediately above the "A Town Built at the Height of
Its Cargo" section heading. Dump lines 36–37: it is the last block of section 0.

The drop caps themselves (T, A, A, A, N on truth p3/p9/p15/p21/p27) are simply set as normal capitals
— `ch02-01.png` "The bollard at the head…", `ch03-01.png` "Alma Pryor was twenty-six…". That part is
harmless; the split is not.

**What the reader sees**

A four-word paragraph hanging alone above a heading, and — because the footnote body was inserted
before it (finding 6) — the reader has to reconstruct that it belongs to a sentence that started 60
words and one digression earlier.

**Likely cause**

The drop-cap initial makes the first three lines short and indented; the page break then puts the
tail on the next page, where the footnote body intervenes. `reflow` closes the run at the footnote
and reopens after it.

---

## 16. The contents page is a wall of leader dots with no structure

**Severity: major**

**Evidence**

`ch01-01.png` / `ch01-02.png` render the whole table of contents as a single justified paragraph:

> "· · · · · · · · · · · · · · · · Chapter One: The Line at Kell's Wharf 3 · · · · · · · · · · ·
> Chapter Two: The Ledger Keepers 9 Chapter Three: Eleven Floods and a Habit of Forgetting · · · · ·
> Chapter Four: A Vocabulary of Going Under · · · · · Chapter Five: What the Archive Cannot Hold · ·
> · · ·27"

Dump lines 11–15. Compare truth p2: five clean rows, title left, folio right.

**What the reader sees**

Roughly 70 middle-dot characters interleaved with chapter titles, with the dots rendered in the
same weight and pacing-highlight treatment as words — so the bionic-reading emphasis is applied to
runs of punctuation. Two of the five page numbers are missing (finding 1) and the surviving `27` is
fused to the dots ("· ·27"). It is the ugliest screen in the book and it is the second one the reader
sees.

**Likely cause**

Leader dots are ordinary text runs; nothing strips them, and the ToC has no block kind.

**Suggested fix**

Collapse runs of ≥ 3 leader characters (`·`, `.`, `…`) to nothing, and recognise a
`title <leaders> number` shape as a contents entry — this book already gives the app a chapter list,
so the ToC could reasonably be rendered as navigation or dropped.

---

## 17. The title page: subtitle typed as a pull-quote, author name letter-spaced and glued to the colophon

**Severity: major**

**Evidence**

`ch01-01.png`, under the "Front Matter" chapter heading:

- The subtitle "Wrenmouth, the Sea, and the Ledgers That Watched It Come" is rendered as a
  **block quote** — italic, with the orange left rule. Dump line 6–7 confirms `<quote>`.
- Below it, one paragraph: "**M A R I A N A U S L A N D E R A Freeloader test fixture · generated
  from source, not scanned**". The author's tracked-out name is preserved letter-by-letter, and the
  colophon line from the bottom of the page is concatenated onto it.
- The cover art (truth p1, the coast plate) does not appear at all in the reading view.

**What the reader sees**

The book's subtitle presented as if someone were quoting it, and the author's name rendered as
twenty-one separate one-letter words running straight into a technical footer — with the bionic
emphasis bolding the first half of each single letter, which looks like corruption.

**Likely cause**

Quote opens only on italic (`:827`) and the subtitle is italic. Letter-spacing is not normalised
(`normalize` `:323-336`) — note that the letter-spaced *running heads* ("E L E V E N F L O O D S")
are correctly stripped as furniture, so the machinery to recognise this shape half-exists. Cover
extraction is page-1-only and separate (`CoverExtraction.swift`), so the reading view never shows it.

**Suggested fix**

Collapse runs of single letters separated by single spaces back into words during `normalize`; do not
open a quote on italic alone when the block is on the title page / before the first chapter; break
between the author block and the colophon.

---

## 18. The scene-break asterism renders as a literal glyph mid-sentence

**Severity: minor**

**Evidence**

Fixture `.rule` renders in the PDF as a centred `⁂` (truth p7, between the "A Note on Sources"
callout and "The archive that documents the drowning of Wrenmouth…"). App `ch02-08.png`: "…and any
error in them is mine as well. **⁂** The archive that documents the drowning of Wrenmouth is itself a
casualty of it…" — all one paragraph. Second instance at `ch05-07.png`: "— Nella Fowkes, in
conversation, February 2023 **⁂** Wrenmouth's own plan, adopted by the select board…".

**What the reader sees**

A stray dingbat in the middle of a sentence, and — worse — the section break it was marking is gone,
so two unrelated passages run together.

**Suggested fix**

Recognise a short standalone line of ornament characters (`⁂ * ❋ ‡ § — · · ·`) as a section break;
emit a real separator block and force a paragraph break either side.

---

## 19. The code block's language token leaks as a floating word

**Severity: minor**

**Evidence**

`ch05-03.png`: between the paragraph "…The CONDITION line is the only field that has been amended
since deposit." and the mono panel, a single word sits alone on a line: "**text**". Dump lines
360–361 show a `<paragraph>` containing only "text", immediately before the `<code>` block. This is
the `language: "text"` argument from `Tidewater.swift:315`, rendered by the PDF fixture as a tag
above the listing and then picked up as body prose.

**What the reader sees**

The word "text" hanging by itself above the finding-aid panel, with the pacing cursor stopping on it.

**Suggested fix**

When a short standalone line immediately precedes a detected code run and matches a known language
identifier, consume it as the code block's language rather than emitting it.

---

## 20. The code block's caption is hoisted into the paragraph before it

**Severity: minor**

**Evidence**

Fixture `Tidewater.swift:316` gives the code block a caption. Truth p28 places it below the listing.
App `ch05-03.png` renders it at the *end of the preceding paragraph*: "…and it says it in the same
typeface as everything else. **The finding-aid header for the Wrenmouth Tide Office collection, as it
stood at my last consultation in March 2024. The CONDITION line is the only field that has been
amended since deposit.**" Dump lines 356–359.

**What the reader sees**

A caption describing a listing they have not reached yet, presented as if it were the author's own
sentence.

---

## 21. The already-read trail highlight makes the column look patchy

**Severity: minor**

**Evidence**

Visible on nearly every screenshot — e.g. `ch02-02.png`, where "The town stands on a wedge of glacial
outwash topped by two hundred years of", "dumped", and "ballast, and its highest natural ground, the"
each carry a different warm background box, ending mid-word; `ch04-11.png`, where roughly half the
final paragraph is boxed and half is not, with the boundary falling inside "They / ruined perhaps
four hundred thousand dollars of goods / in aggregate".

**What the reader sees**

A ragged patchwork of translucent boxes over ~40% of the text, with edges that do not align to
sentence or line boundaries. On the dark "warm paper" palette the boxed text sits at noticeably lower
contrast than the unboxed text around it. On the contents page (`ch01-01.png`) the highlight lands on
runs of leader dots.

**Note:** the pacing cursor was never played for these captures, so this is the *resting* appearance
of the trail. Worth checking whether it should be drawn at all when the cursor has not moved.

---

## What works well — please don't regress these

- **Bullet lists.** `ch02-10.png` / `ch02-11.png`: the five "Series 1…Series 5" archive items get
  correct markers, hanging indent and per-item spacing. Matches truth p7 closely.
- **Numbered lists.** `ch03-06.png`: Pryor's six rules, with coloured numerals and hanging indent —
  arguably better than truth p11.
- **Block quotes.** `ch02-07.png`, `ch03-04.png`, `ch04-06.png`, `ch05-06.png`: italic body with an
  orange left rule, correctly scoped to the quote and not one word more. The rule/italic pairing
  reads exactly like the printed page.
- **Chapter titles and the tier-1 heading tier.** All five chapter titles and all five level-1
  headings are correct, correctly scoped as sections, and appear in the app's chapter nav.
- **The mono code panel** (`ch05-03.png`) — modulo the clipping in finding 7, the typeface, tint and
  spacing are right, and the finding-aid reads as a document rather than as prose.
- **Sentence-level text fidelity.** Curly quotes, en/em dashes, "Wren-mouth" → "Wrenmouth" soft-break
  repair, and `⁋`-free ordering: apart from the deletions in finding 1, no sentence in this book is
  scrambled or duplicated.
- **Running heads and folios are stripped cleanly.** "THE LINE AT KELL'S WHARF / Page 4 of 31",
  including the letter-spaced variants ("E L E V E N F L O O D S"), never leak into the body. The
  `furnitureKey` repetition test is doing its job — it's the bare-number shortcut beside it
  (finding 1) that needs to go.
