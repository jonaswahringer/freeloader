# PDFKit is not losing the fonts — it never shows them

*Measured 2026-07-26 against `/Users/jonasw/localdocs/books/swe/the-pragmatic-programmer.pdf`
(352 pages), sampling every 7th page (51 pages). Probe source: `/tmp/fontprobe/main.swift`.*

Ticket 20 recorded that "PDFKit font substitution loses mono/italic names on some books",
and every structural heuristic since has been built around that loss — quote detection
scored **0** until ticket 32 bolted an LLM onto it, and code detection still needs a
size-plus-punctuation fallback. This probe asks whether the information is actually *gone*.

It is not. It is in the file, and `PDFPage.attributedString` simply does not report it.

## What PDFKit reports

| chars | font |
|---|---|
| 90,099 | `Helvetica` |
| 193 | `Helvetica-Bold` |

Two faces. Note that `Helvetica` is not even the body face of this book.

## What the PDF itself declares

Read straight off each page's `/Resources /Font` dictionary via CoreGraphics
(`CGPDFDictionaryGetDictionary` → `BaseFont`), **17 distinct faces**:

| pages | BaseFont |
|---|---|
| 51 | `Helvetica` |
| 47 | `POIPOB+Bookman-Light` |
| 39 | `POIPOC+Bookman-LightItalic` |
| 29 | `POIPOD+BookmanMdITC` |
| 18 | `POJGFM+LucidaTypewriter` |
| 16 | `POJFAM+Helvetica-Bold` |
| 10 | `POIPMO+Bookman-Demi` |
| 10 | `POJFBO+Helvetica` |
| 9 | `POJOJB+LucidaTypewriterBold` |
| 9 | `POKBBM+LucidaTypewriterOblique` |
| 2 | `POMMAL+Helvetica`, `POKFFJ+Bookman-LightItalic`, `POKFFI+Bookman-Light` |
| 1 | `POPADF+Helvetica-Bold`, `POJAKN+TimesNewRoman,Italic`, `POMMAK+Helvetica-Bold`, `POIPMP+Bookman-DemiItalic` |

## The verdict

| | declared by the PDF | visible to PDFKit |
|---|---|---|
| italic faces | **5** | **0** |
| monospace faces | **3** | **0** |
| distinct faces | **17** | **2** |

The italic faces are `Bookman-LightItalic`, `Bookman-DemiItalic`, `TimesNewRoman,Italic` and
`LucidaTypewriterOblique`. The monospace faces are `LucidaTypewriter`,
`LucidaTypewriterBold` and `LucidaTypewriterOblique`. Every one of them is subset-embedded
(the `POIPOB+` style prefixes are standard subset tags), so this is not a case of a
non-embedded font the renderer had to guess at — the book ships its own faces and names
them.

## What this means for the extraction question

**The structural signal ticket 20 went looking for is present in the file and reachable on
Apple's own stack, on both macOS and iPadOS, with no third-party dependency.** That reframes
"replace PDFKit" as "stop asking PDFKit for something it doesn't return":

- **Quotes** could be detected deterministically from an italic face, instead of by an LLM
  pass. Ticket 32 exists because this signal was believed to be gone.
- **Code** could be detected exactly from `LucidaTypewriter*`, instead of by the size +
  punctuation fallback ticket 20 had to invent.
- **Headings** could key on the face (`Bookman-Demi` / `BookmanMdITC` against a
  `Bookman-Light` body) rather than on size alone — which is the heuristic that glued
  chapter 4's heading to its paragraph (ticket 37).

## What this probe does NOT prove — read before acting

Knowing which faces a **page** declares is not the same as knowing which face each **text
run** uses. Attributing runs to faces means scanning the page content stream and tracking
the current font across `Tf` / `Tj` / `TJ` / `'` / `"` operators — `CGPDFScanner` and
`CGPDFContentStreamRef`, both available on macOS and iOS. That is the real work, and this
probe has not done it.

So the honest claim is bounded: **the information exists and PDFKit discards it.** Whether a
content-stream scanner reproduces the current pipeline's text order, hyphenation repair and
furniture stripping cheaply enough is a separate question, and the 3–7 second whole-book
extraction budget is the bar it has to clear.

---

## Follow-up: the content-stream scan, timed independently (2026-07-26)

The research doc's recommendation rests on one number — what a whole-book
`CGPDFScanner` content-stream scan costs against the pipeline's 3–7s budget. Measured
here with an independent probe (`/tmp/scanprobe/main.swift`) that tracks the current
face across `Tf` and attributes every text-showing operator to it:

| book | pages | whole-book scan | text-showing ops | faces seen |
|---|---|---|---|---|
| the-pragmatic-programmer | 352 | **0.063 s** | 19,785 | 29 |
| pragmatic-thinking-and-learning | 280 | **0.096 s** | 20,087 | 18 |

Comfortably inside budget — two orders of magnitude under it. (This is a floor: it does
not decode text through `/ToUnicode`, which the research doc identifies as the real
work.) Percentages here are per-*run*, not per-character, so they are not comparable to
the research doc's figures.

### The catch the timing run exposed: face NAMES are not a reliable italic test

Book 1 reports 8.2% italic runs and 14.7% monospace. Book 2 reported **0.0% italic** —
and that is wrong. Its second-largest face is `WUXVBP+URWBookmanL-LighItal` with 1,105
runs. The substring test `contains("italic")` misses it, because the PostScript name
abbreviates to `LighItal`.

So recovering the face is necessary but not sufficient: the abbreviations are open-ended
(`LighItal`, `Oblique`, `-It`, `-Ital`, `BookmanMdITC`) and a name-matching rule will
keep silently under-reporting exactly the way PDFKit did — with the same failure
signature ticket 20 misdiagnosed, a detector scoring zero on a book that is full of the
thing.

**The robust signal is the font descriptor, not the name**: `/FontDescriptor` carries
`/ItalicAngle` (non-zero ⇒ italic) and a `/Flags` bitfield whose bit 7 is *Italic* and
bit 1 *FixedPitch*. Any implementation should read those and treat the name only as a
fallback. Note the research doc separately measured `/Flags`' `FixedPitch` bit as
unreliable for monospace (`LucidaTypewriter` does not set it) — so the two signals fail
in different places, and a real detector needs both plus the name.
