# Task: the page's heading rhythm

Type: task (AFK)
Status: **closed** 2026-07-26 — done pending taste pass
Blocked by: —

## Question

The user's report (2026-07-26) was one word: **"Formatting."**

Driving the app on screen, the complaint resolves to a single measurable fact about
`ChapterLayoutEngine.build`. Its heading gaps were three bare multipliers of `lineSpacing`
written inline, and at the default 25pt they came out as:

| gap | points |
|---|---|
| above a section title | `lineSpacing` = **14.5** |
| below a section title | `4 + lineSpacing * 0.8` = **15.6** |
| between two ordinary paragraphs | `paragraphSpacing` = **23.2** |

So the one element on the page whose entire job is to *separate* had less air around it
than two consecutive paragraphs of body prose — while being set 1.25× larger. On screen a
section title reads as glued to the paragraph beneath it; *Boiled Frogs* and *Communicate*
in chapter 8 are the clearest examples. The chapter title had the same shape of problem one
size up: 47.5pt type with `lineSpacing * 2` = 29pt under it.

There was also a **kicker gap hardcoded at 14pt**, which is a third of the whole gap at
15pt type and a sixth of it at 27pt — the one spacing on the page that did not scale.

## What has to be decided

1. Whether the numbers are tuned by eye or derived from a stated rule.
2. What the rule is — specifically the relationship between space above a heading, space
   below it, and a paragraph break.
3. Whether anything downstream cares that block y-offsets move.

## Answer

### The rule, stated rather than tuned

Four named properties on `ColumnLayoutSpec`, all derived from `paragraphSpacing`, so the
relationships hold at every font size in the 15–27pt range instead of at 25pt alone:

```swift
var headingSpaceAbove: CGFloat { paragraphSpacing * 1.5 }   // 34.8 at 25pt
var headingSpaceBelow: CGFloat { paragraphSpacing * 0.9 }   // 20.9
var chapterTitleSpaceBelow: CGFloat { paragraphSpacing * 1.8 } // 41.8
var kickerSpaceBelow: CGFloat { lineSpacing * 0.9 }         // 13.1, and now scales
```

Two invariants, and they are the whole ticket:

- **A heading always gets more air than a paragraph break** — it was getting less.
- **Always more above than below.** More above because the break from the previous section
  is the bigger one; more below *only* than a paragraph break, because a heading still
  belongs to the text it introduces. Space below is deliberately the smaller number — a
  heading that floats equidistant between two paragraphs stops belonging to either.

The kicker keeps the page's tightest gap on purpose: the kicker and the chapter title are
one unit.

### The premise that was measured false, and cost the most time

The reported symptom included a chapter title that looked **clipped** — *"A Pragmatic
Philosophy"* wrapping to two lines with the descenders of the second sliced off by a hard
horizontal edge. The obvious theory is that the layout under-measures a wrapped heading:
`wrappedHeight` runs `CTFramesetterSuggestFrameSizeWithConstraints` over an `NSFont`, while
`ColumnBlocksView` renders a SwiftUI `Text` with `.font(.system(design: .serif))` and
constrains **width only** — two independent text stacks, no assertion that they agree, and
`CTFramesetterSuggestFrameSizeWithConstraints` has a reputation for under-reporting.

A throwaway probe measured both paths against each other (`NSHostingView.fittingSize` as
the oracle for what SwiftUI actually draws):

| title | CoreText | SwiftUI |
|---|---|---|
| `Chapter 1 · A Pragmatic Philosophy` (2 lines) | 113.0 | 112.0 |
| `Chapter 4 · Pragmatic Paranoia` (1 line) | 57.0 | 56.0 |
| `Boiled Frogs` (section) | 38.0 | 38.0 |

**They agree.** The measurement was never wrong, and a two-line title re-photographed with
no selection active renders perfectly. The clipping was the **selection menu**: `ColumnView.
menuPosition` placed the capsule 30pt above the selection whenever the selection sat more
than 52pt from the *column top* — a test that knows about the top of the column and nothing
about what is actually above. Select the first word of a chapter and the capsule lands on
the chapter title, and because it is backed by `.ultraThinMaterial` it does not read as
something sitting on top of the title, it reads as the title being sliced through.

Fixed by asking the real question: the capsule may go above only when the band it would
occupy is clear of every title block, otherwise it goes below the selection, which is
always prose. Verified by drag-selecting the first words of chapter 1 — capsule below, title
untouched.

Worth carrying: **the visual symptom named the wrong subsystem.** "The title is clipped"
pointed at heading measurement, which was correct code; the actual defect was in a menu
whose positioning rule had no idea headings existed. Probing before editing is what kept a
correct measurement pass from being "fixed".

### Nothing downstream cares

Positions, note anchors, search hits and checkpoints are all expressed in word *indices*,
never in y — so moving block offsets migrates nothing and invalidates no stored data.
`ChapterLayoutEngine`'s cache is in-memory and keyed on `(chapterID, spec)`; `spec`'s stored
fields are unchanged, so the key is unchanged and a fresh launch simply builds with the new
numbers.

### Verification

macOS `xcodebuild` **BUILD SUCCEEDED**. Verified on screen in the running app against
before/after captures of the same passages: chapter title with real air beneath it,
*Boiled Frogs* breathing on both sides, selection capsule clear of the title.

Still **pending a taste pass** — the ratios (1.5 above / 0.9 below / 1.8 under a chapter
title) are a stated rule, not a measured optimum, and only a reader can say whether 1.5:0.9
is the right amount of drama at the top of a section.

## Not fixed here, seen while looking

- **A section heading rendered inline as body prose.** In chapter 4, *You Can't Write
  Perfect Software* runs straight into `Did that hurt? It shouldn't.` as one paragraph — the
  heuristic never typed it as a heading, so no amount of heading spacing can help it. This
  is the map's existing *"Chapter & section detection by LLM"* fog, now with a concrete
  example on a real page rather than a chapter count.
