# PDF extraction: what to do instead of guessing

*Decision document, 2026-07-26. Supersedes the option-survey half of
[`pdf-extraction-research.md`](pdf-extraction-research.md); builds on
[`pdfkit-font-loss-measured.md`](pdfkit-font-loss-measured.md).*

The question was: replace or improve the PDF interpretation step, preferably with something
platform-agnostic that handles metadata and formatting properly.

The answer this document argues for is **no replacement**. The formatting information the
pipeline has been guessing at is already in the file, already reachable on Apple's own stack,
on both macOS and iPadOS, with no third-party dependency — and I measured a working
implementation of it during this research. Every third-party option was evaluated against
that baseline, and none of them beats it on the failure that actually hurts.

---

## 1. Recommendation

**Read per-run font identity from the page content stream with `CGPDFScanner`, and attach it
to the text PDFKit already extracts.** Keep PDFKit as the text source. Do not adopt a new
parsing library.

Measured, on this machine, against four real books:

| | the-pragmatic-programmer | pragmatic-thinking | Hooked | Concrete Mathematics |
|---|---|---|---|---|
| pages | 352 | 280 | 137 | 670 |
| faces PDFKit reports | **2** | **1** | **1** | **1** |
| faces the file declares | **29** | 18 | 4 | 33 |
| whole-book scan + decode | **0.21 s** | 0.17 s | 0.16 s | 0.27 s |
| PDFKit chars given a style | **99 %** | 96 % | 99 % | 88 % |
| italic recovered | 5.7 % of text | 4.0 % | 5.9 % | 0.2 % |
| monospace recovered | 5.7 % | 0.2 % | 0 % (none in book) | 0.1 % |
| bold recovered | 1.9 % | 1.7 % | 1.5 % | 0.2 % |

The cost is **0.2 s on a 352-page book** against a 3–7 s budget — about 4 % of it. Probe
sources: `/tmp/pdfprobe/probe{,2,3,4,5,6}.swift` (ephemeral — the appendix carries enough to
rebuild them).

This is not a proposal to reimplement PDF parsing. It is roughly **300 lines**: a content-stream
scan, a `/ToUnicode` CMap parser, and a merge onto the existing `ExtractedLine` stream.

### First step

Add a `PDFFontMap` type that, for one page, returns `[(range, FontStyle)]` and nothing else.
Verify it against the numbers in the table above before touching `PDFExtraction.linesFrom`.
Then change exactly one thing: populate `ExtractedLine.bold/mono/italic` from it instead of
from `NSFont`. **Every downstream heuristic stays as written** — that is the point of the
design, and section 4 explains why.

---

## 2. What was actually broken

`PDFExtraction.swift` reads style from `PDFPage.attributedString`'s `.font` attribute and
classifies it by name (`isBold`, `isMono`, `isItalic`, lines 289–316). Those functions are
correct. They are being fed fabricated input.

On `the-pragmatic-programmer.pdf`, `attributedString` reports **`Helvetica` for 90,099 of
90,292 characters** and `Helvetica-Bold` for the other 193. Helvetica is not even the body
face of that book. The page `/Resources /Font` dictionaries declare **29 distinct faces**,
all subset-embedded, including:

```
POIPOB+Bookman-Light          Flags=6      Serif|Symbolic          <- body
POIPOC+Bookman-LightItalic    Flags=70     Serif|Symbolic|Italic   ItalicAngle=-10
POIPOD+BookmanMdITC           Flags=4      Symbolic     StemV=126  <- headings
POIPMO+Bookman-Demi           Flags=262150 Serif|Symbolic|ForceBold
POJGFM+LucidaTypewriter       Flags=4      Symbolic                <- code
POJOJB+LucidaTypewriterBold   Flags=6
POKBBM+LucidaTypewriterOblique Flags=68    Symbolic|Italic
```

So the `isItalic`/`isMono` name checks would fire perfectly on `Bookman-LightItalic` and
`LucidaTypewriter`. They never see those strings.

This is the root cause of three things already in the tree:

- **Ticket 32** bolted an LLM pass onto quote detection because italic scored 0. The italic
  face was there the whole time — 4.6 % of the book's characters.
- **`looksLikeCode`** (line 606) is a size-plus-punctuation-density fallback invented because
  the monospace font name vanished. `LucidaTypewriter` covers 4.0 % of characters and is
  exactly identifiable.
- **Ticket 37**'s glued headings come from `isHeading` keying on size alone. `Bookman-Demi` /
  `BookmanMdITC` against a `Bookman-Light` body is a categorical signal, not a threshold.

### Does PDFKit substitute at parse time or at API time? — API time.

This matters, because if the loss were at parse time no Apple-stack fix would exist.

The evidence says the loss is confined to the text-extraction API surface:

1. **PDFKit renders these books correctly — verified, not assumed.** I rendered page 40 with
   `PDFPage.draw(with:to:)` and inspected the output. The sentence *"Don't let it stop
   there."* draws in genuine **Bookman-LightItalic**, and the body around it in
   **Bookman-Light** — not Helvetica, not a synthesised oblique. That is the exact run
   `CGPDFScanner` attributes to `/F4 → POIPOC+Bookman-LightItalic`, and the exact run
   `attributedString` calls `Helvetica`. Rendering goes through the embedded `FontFile3`
   programs, so the embedded font is unquestionably resolved inside PDFKit.
2. **The font programs are intact in the file.** Every face above has an embedded
   `FontFile`/`FontFile2`/`FontFile3` stream and, in most books, a `/ToUnicode` CMap.
3. **The substitution is uniform and lossy in a way parsing would not be.** 29 faces collapse
   to 2, and the 2 survivors are the standard-14 names `Helvetica`/`Helvetica-Bold` — the
   signature of a fallback path, not of a failed parse.

`PDFPage.attributedString` returns `NSFont`/`UIFont` objects. Those types can only name fonts
*installed on the system*. A subset-embedded `POIPOC+Bookman-LightItalic` has no `NSFont`
representation, so PDFKit maps it to the nearest installable face and, in doing so, drops
italic and monospace on the floor. **There is no PDFKit API that returns the real face** —
`attributedString`, `PDFSelection.attributedString` and `string` all sit on top of the same
substituted run model. The information is one layer down, in Core Graphics.

---

## 3. The mechanism, and what it costs

`CGPDFContentStreamCreateWithPage` + `CGPDFScannerCreate` walk the page's raw operator
stream. Registering callbacks for `Tf` (set font), `Tj`/`TJ`/`'`/`"` (show text) gives the
current font resource name at every text-showing operation.
`CGPDFContentStreamGetResource(cs, "Font", name)` resolves that name against the page's
`/Resources /Font` — and correctly follows Form XObject resource scoping, which hand-walking
`CGPDFPage.dictionary` does not. From the font dictionary you get:

| field | what it gives | reliability (measured) |
|---|---|---|
| `/BaseFont` | the real PostScript name, subset prefix and all | **the primary signal** — carries `Italic`, `Oblique`, `Bold`, `Demi`, `Typewriter`, `Mono`, `Courier` |
| `/FontDescriptor /Flags` bit 7 (`Italic`) | italic flag | good; set on every italic face in all 4 books |
| `/FontDescriptor /ItalicAngle` | non-zero ⇒ italic | good; corroborates `Flags` |
| `/FontDescriptor /Flags` bit 19 (`ForceBold`) | bold | good, but **absent on some genuinely bold faces** (`BookmanMdITC`) — needs the name check too |
| `/FontDescriptor /Flags` bit 1 (`FixedPitch`) | monospace | **unreliable** — not set on `LucidaTypewriter`, which is monospace. Name check is the real signal |
| `/FontDescriptor /StemV` | stem width | **do not use.** I tried `StemV >= 120 ⇒ bold` and it marked 82.6 % of *pragmatic-thinking* bold (`URWBookmanL-Ligh` has StemV 128). Dropping it gave a plausible 1.7 % |

Available on macOS and iOS since forever; `CGPDFScanner` is in Core Graphics, which is in the
iOS SDK. **This is the only option in this document that runs on iPadOS.**

### The two real gotchas

**1. `CGPDFStringCopyTextString` does not apply the font's `/ToUnicode` CMap.** On *Hooked*
(Type0 / Identity-H fonts) the raw show-op text came out as `" V X E V H T X H Q W"` where
the page says `"subsequent"` — a constant glyph-index offset. My text join scored **0 %** on
that book. Parsing `/ToUnicode` myself (`beginbfchar` / `beginbfrange`, ~120 lines) took it to
**99 %**. This is required, not optional; it is the single largest piece of work in the
proposal.

**2. TeX books have no `/ToUnicode` at all.** *Concrete Mathematics* uses Computer Modern
Type1 faces (`CMR`, `CMMI`, `CMTT`, `CMSY`) with custom encodings and no CMap, so coverage
caps at **88 %**. The missing 12 % is almost entirely math symbols, whose style does not
matter for prose structuring. Note also that CM names need their own table — `CMTI` is
italic, `CMTT` is monospace, `CMBX` is bold, and none of those strings contain the words.
Acceptable degradation; worth a diagnostic line.

### Why a text-order join, and not geometry

Two ways to attach scanner-derived style to PDFKit's text:

- **Text join** (what I measured): normalize ligatures, walk both character streams with a
  bounded resync window. 99 / 96 / 99 / 88 % coverage, **0.13 s per book**, and it degrades
  gracefully — an unmatched run just keeps the default style.
- **Geometry join**: track the text matrix in the scanner, match against
  `PDFPage.characterBounds(at:)`. More robust in principle, and it would also give indentation
  and column detection. But `characterBounds` over a whole book costs **1.6 s (352 pp) to
  7.6 s (670 pp)** — the big book alone would blow the budget — and it means emulating
  `Tm`/`Td`/`TD`/`T*`/`Tz`/`Ts`/`cm`/`q`/`Q`.

Start with the text join. `characterBounds` is worth knowing about — note that the existing
research doc's claim that "`attributedString` has no geometry" is **wrong**, PDFKit does
expose per-character boxes — but it should be opt-in, per-page, for the things that actually
need geometry (section 6).

---

## 4. Why this is a small change

The proposal replaces *one input* and leaves the pipeline shape alone. Specifically:

- Text order, hyphenation repair, furniture stripping, reflow, list/box/quote detection,
  block coalescing — **all unchanged**, because the text still comes from PDFKit verbatim.
  The scanner never becomes the text source.
- The coordinator's open question — "does a content-stream scan reproduce the current
  pipeline's text order, hyphenation repair and header/footer stripping?" — **does not
  arise**, by construction. Nothing downstream of `linesFrom` can tell the difference except
  that `bold`/`mono`/`italic` are now true.
- The scanner pass is *additive and abortable*. If it fails on a given book, `ExtractedLine`
  keeps today's values and the book imports exactly as it does now.

That containment is the main argument for this option over every other one in this document.
Everything else on the list is a new dependency, a new failure surface, a new build story, and
in most cases a platform regression on iPad.

---

## 5. The option survey

### 5a. Apple's own stack

| Option | Licence | Embedding | On-device | Fixes |
|---|---|---|---|---|
| **PDFKit `attributedString`** (today) | system | none | yes | — this *is* the problem |
| **`CGPDFScanner` / `CGPDFContentStreamRef`** | system | none — Core Graphics | yes, macOS + **iPadOS** | **(1) fully.** (4) partly, via categorical heading faces |
| **`PDFPage.characterBounds(at:)`** | system | none | yes | (3) and (4) — geometry for columns, indentation, heading/body separation. Costs 1.3–7.6 s/book |
| **Vision `RecognizeDocumentsRequest`** | system | none | yes | (2)(3)(4) — returns a hierarchical `DocumentObservation` with text, tables, lists, paragraphs. **But it is macOS/iPadOS 26+**, above the deployment targets. `#available`-gated future upgrade, not available today ([WWDC25 session 272](https://developer.apple.com/videos/play/wwdc2025/272/)) |

### 5b. Native C/C++ libraries

The licence split here is decisive and worth stating up front: **PDFium is permissive,
MuPDF and Poppler are not.**

| Library | Licence | Closed-source OK | Per-run font name? | Embedding | iPadOS |
|---|---|---|---|---|---|
| **PDFium** | BSD-3-Clause + Apache-2.0 ([LICENSE](https://pdfium.googlesource.com/pdfium/+/refs/heads/main/LICENSE)) | **yes** | **yes** — `FPDFText_GetFontInfo` | C API, prebuilt binaries exist | **yes** |
| **MuPDF** | **AGPL-3.0** or paid Artifex commercial ([Artifex](https://artifex.com/licensing)) | **NO** without paying | yes — `fz_stext_char` carries font + flags | C API | yes |
| **Poppler** | **GPL-2.0 / GPL-3.0** ([Wikipedia](https://en.wikipedia.org/wiki/Poppler_(software))) | **NO** | yes — `pdffonts`, `pdftotext -bbox-layout` | C++ / CLI tools | no |
| **pdf.js** | Apache-2.0 | yes | indirect — `getTextContent()` `fontName` is an internal id resolved via `commonObjs` | JavaScriptCore or WKWebView | yes, awkwardly |
| **PDFBox** | Apache-2.0 | yes | yes | **JVM** | no |
| **Apryse / Foxit / Nutrient** | commercial, per-seat or per-app | yes, if you pay | yes | native SDKs incl. iOS | yes |

**PDFium is the only credible third-party option**, and it is worth being precise about what
it would buy. `FPDFText_GetFontInfo` is documented as *"Get the font name and flags of a
particular character… buffer — A buffer receiving the font name… flags — Optional pointer to
an int receiving the font flags"*, with the flags interpreted per PDF spec §5.7.1 Font
Descriptor Flags
([`fpdf_text.h`](https://pdfium.googlesource.com/pdfium/+/refs/heads/main/public/fpdf_text.h)).
Companions: `FPDFText_GetFontWeight`, `FPDFText_GetFontSize`, `FPDFText_GetCharBox`,
`FPDFText_GetLooseCharBox`, `FPDFText_GetMatrix`, `FPDFText_GetTextRenderMode`.

That is **the same information section 3 already extracts** — real font name plus descriptor
flags — with the advantage that PDFium does the text decoding, character segmentation and
geometry for you, so no `/ToUnicode` parser and no join step. Against that: a binary
dependency in the app bundle, a C interop layer, and a supply chain. Prebuilt binaries from
[`bblanchon/pdfium-binaries`](https://github.com/bblanchon/pdfium-binaries) (MIT build
scripts) do cover macOS arm64/x64/universal and **iOS device arm64, simulator arm64/x64 and
Catalyst**, built weekly since 2017 — so the iPad story is real, unlike every ML option.
Building from source without them means depot_tools + gn/ninja, which is a serious
undertaking.

**Verdict on PDFium: viable, but it does not beat option 1.** It solves the same failure at
the cost of a dependency, and the two are not additive. It is the right fallback *if* the
`CGPDFScanner` approach turns out to break on some class of book the four test books did not
cover — chiefly the 88 % TeX case. Keep it on the shelf; do not reach for it first.

**MuPDF and Poppler are licence-excluded, plainly.** MuPDF is dual-licensed AGPL-3.0 or
commercial, and Artifex is explicit that *"if you link MuPDF into your own software, the
entirety of that software must be licensed under the GNU AGPL"* — the commercial licence
exists precisely so that *"your application can remain closed source."* Poppler is GPL-2.0/3.0
with the same consequence for linking. Shelling out to a separately-installed `pdftotext`
binary is a different legal question, but it is not something a shipped Mac app can rely on
and it does not exist on iPad. Note that this also excludes **PyMuPDF** and **PyMuPDF4LLM**,
which inherit MuPDF's AGPL — technically the best per-run font APIs in the Python ecosystem,
and unusable here.

**pdf.js** is Apache-2.0 and would technically run under JavaScriptCore or a hidden
`WKWebView` on both platforms, and its `getTextContent()` does expose font identity — but
indirectly, as an internal id you resolve through `page.commonObjs`. Running a JS PDF parser
over a 350-page book inside a SwiftUI app to recover information Core Graphics hands you
directly is not a serious trade.

### 5c. Local ML document pipelines

None of these fixes failure (1). That is not a guess — Docling's `Formatting` model
(bold/italic/underline) is constructed only by its DOCX, HTML, Markdown, ODT, JATS, BoxNote,
WebVTT and LaTeX backends; **no PDF backend emits it**. Layout models rasterise the page and
never see the font dictionary. Failure (1) is a text-layer problem, and these tools work above
the text layer.

| Tool | Code licence | Weights licence | Closed-source OK | Runtime | iPadOS | Fixes |
|---|---|---|---|---|---|---|
| **Docling** (IBM) [LICENSE](https://raw.githubusercontent.com/docling-project/docling/main/LICENSE) | MIT | Apache-2.0 / CDLA-Permissive-2.0 ([models](https://huggingface.co/ds4sd/docling-models), [heron](https://huggingface.co/ds4sd/docling-layout-heron)) | **yes** | Python + **PyTorch** | **no** | (2)(3)(4). Not (1) |
| **docling.rs** [repo](https://github.com/docling-project/docling.rs) | MIT | same | **yes** | Rust + ONNX + PDFium, no Python | unproven | (2)(3)(4). Not (1) |
| **Marker** [LICENSE](https://raw.githubusercontent.com/datalab-to/marker/master/LICENSE) | Apache-2.0 | **modified AI Pubs OpenRAIL-M** ([text](https://raw.githubusercontent.com/datalab-to/surya/master/MODEL_LICENSE)) | **NO** | Python + PyTorch | no | irrelevant — see below |
| **Surya** | Apache-2.0 | same OpenRAIL-M | **NO** | Python + PyTorch | no | ~9 s/page on Apple Silicon anyway |
| **Unstructured** [LICENSE](https://raw.githubusercontent.com/Unstructured-IO/unstructured/main/LICENSE.md) | Apache-2.0 | Apache-2.0 | yes | Python + ONNX + Tesseract | no | (3)(4); (2) only partly — flat element stream, `Title` carries no level |
| **GROBID** [repo](https://github.com/grobidOrg/grobid) | Apache-2.0 | Apache-2.0 | yes | **JVM 21 + JNI**, runs as a service | no | wrong domain — scholarly IMRaD articles, TEI XML. No chapter model. **Don't pursue** |
| **MinerU** [LICENSE](https://github.com/opendatalab/MinerU/blob/master/LICENSE.md) | MinerU OSL (Apache-2.0 + terms) | permissive since the AGPL purge | probably (thresholds: 100 M MAU / $20 M monthly revenue) | Python + PyTorch/vLLM | no | (2)(3)(4) |
| **pdfplumber** [repo](https://github.com/jsvine/pdfplumber) | MIT | none | yes | pure Python, **no ML** | no | **(1)** — per-char `fontname`. See note |
| **PyMuPDF / PyMuPDF4LLM** | **AGPL-3.0** | — | **NO** without an Artifex licence | Python | no | would fix (1), foreclosed by licence |
| **Chunkr** [LICENSE](https://raw.githubusercontent.com/lumina-ai-inc/chunkr/main/LICENSE) | **AGPL-3.0** | — | **NO** | Docker stack | no | — |
| **olmOCR** | Apache-2.0 | Apache-2.0 ([model](https://huggingface.co/allenai/olmOCR-2-7B-1025)) | licence yes | **≥12 GB VRAM**, 8 B params | no | not shippable |
| **Nougat** (Meta) | MIT | **CC-BY-NC** | **NO** | Python | no | — |
| **Dolphin** (ByteDance) | Qwen **Research** licence in repo `LICENSE` | non-commercial | **NO** | Python + GPU | no | — |
| **Zerox** | MIT | — | code yes, but it **uploads every page to OpenAI/Anthropic/Bedrock** | Node + API keys | no | violates no-API-keys by construction |
| **PaddleOCR-VL** | Apache-2.0 | Apache-2.0 | yes | 1 B VLM | no | ~2 GB BF16, not interactive on CPU |
| **DeepSeek-OCR** | MIT | MIT | yes | GPU VLM | no | same |
| **docTR** (Mindee) | Apache-2.0 | *unverified* | likely | Python + TF/Torch | no | OCR-first |

**Strike immediately:** anything Marker- or Surya-derived, and anything AGPL. The OpenRAIL-M
weights licence is disqualifying on three independent grounds — a $5 M revenue/funding gate, a
non-compete clause covering products that compete with Datalab's document extraction, and a
§8 share-alike that reaches **the model's output**, i.e. would purport to license the app's
extracted book text under RAIL-M.

**pdfplumber is the interesting entry**, not as a dependency (it is Python) but as
confirmation: it is MIT, has no ML at all, and its whole per-character `fontname`/`size`
signal is precisely what section 3 recovers natively. It is the reference implementation for
the recommendation, not an alternative to it.

**Docling is the strongest ML option** and the only one with permissive licences on both code
and weights. Its `HeadingHierarchyModel` explicitly targets failure (2): its own docstring
notes that the layout model emits `SECTION_HEADER` without a level so the hierarchy flattens,
then recovers levels from (1) PDF bookmarks, (2) numbering (`PART I → 1. → 1.1 → (a)`),
(3) font-size proxy — **and signals 2 and 3 still run when there is no outline**, which is
exactly this project's case. Measured 1.26 s/page average on an M3 Max
([arXiv 2408.09869](https://arxiv.org/html/2408.09869v4)) — that is **~7 minutes for a
352-page book**, against today's 3–7 seconds. And it is a Python + PyTorch process, so it
cannot ship inside the app and cannot touch iPadOS.

`docling.rs` is the only route that could theoretically ship: official `docling-project` org,
MIT, Rust, ONNX + PDFium, "no Python at runtime", CoreML execution provider, int8 layout model
at **68.5 MB**. But it was created **2026-06-27**, has 19 stars, reports **5/14 strict
conformance** against Python Docling on its own fixtures, ships **no C FFI crate**, its
prebuilt PDFium is **Linux x64 only**, and nobody has demonstrated an `aarch64-apple-ios`
build. That is a research project, not a dependency.

### 5d. Hosted APIs — all rejected on constraints

**Every service surveyed requires an API key and uploads the user's book.** None ships an
embeddable offline SDK for macOS or iPadOS. The "on-prem" options that exist (Azure
disconnected containers, Mathpix on-prem, LlamaParse BYOC, Reducto/Extend/Chunkr/Aryn
enterprise) are all **x64 Linux server deployments** — Docker or Kubernetes, 8+ cores,
16–24 GB RAM, annual commitments. None can be linked into a Swift binary. On iPadOS the
failure is absolute.

Stating it plainly, as asked: **adopting any of these would break the local-first, no-server,
no-API-key constraint outright.** They are listed for reference, not as candidates.

| Service | Font style per run? | Structure without outline? | Cost / 300-page book | Offline? |
|---|---|---|---|---|
| **Adobe PDF Extract** | **yes, best in class** — `Font: {name, family_name, italic, monospaced, weight, embedded, subset}` read from the font program ([schema](https://medium.com/adobetech/adobe-pdf-extract-api-output-demystified-ff69841c4ed3)) | yes — `//Document/H1` paths | ~60 transactions; free tier 500/mo ⇒ ~8 books/mo. Paid rate unpublished | **no**, explicitly ([Adobe](https://community.adobe.com/t5/document-services-apis-discussions/adobe-pdf-extract-api-sdk/td-p/12635965)) |
| **Azure AI Document Intelligence** | partial — `fontStyle: italic` + `similarFontFamily` (a *visual guess*, not the real name); **no monospace flag** ([add-ons](https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/concept/add-on-capabilities?view=doc-intel-4.0.0)) | yes — `sections` + `sectionHeading` roles | $3.00 layout + $1.80 font add-on | container path only: x64 Linux Docker, 16 GB RAM, expiring key-provisioned licence, **$8,640/yr floor** |
| **LlamaParse** | no font metadata | yes (markdown) | $0.38–$16.88 | self-host is Kubernetes, enterprise-gated |
| **Mathpix** | no | yes | $1.50 | on-prem is an AMI/server |
| **Aryn DocParse** | no | yes | $0.60 | partitioner model is **Apache-2.0 and runs locally** — Python/PyTorch, no Swift path |
| PDF.co / Reducto / Extend / Chunkr cloud / Upstage / Google Document AI / AWS Textract | — | — | $3.00–$7.50 typical | no |

Two things worth keeping from this section. **Adobe's `Font` object is the target schema** —
`name` + `italic` + `monospaced` + `weight` per element, read from the embedded font program
rather than guessed from pixels. That is exactly what section 3 recovers locally, and it
independently confirms the information is present in the file and merely being dropped.
And **both Adobe and Azure infer heading hierarchy with no PDF outline**, which confirms
failure (2) is solvable from layout signal alone.

---

## 6. What this does *not* fix

Being honest about the boundary of the recommendation:

**Failure (1) — per-run italic/monospace.** Fixed. 99 % coverage on three of four test books,
88 % on a TeX book. This is the whole case for the proposal.

**Failure (2) — chapter/section structure.** *Improved, not solved.* Headings become
detectable by *face* rather than by size threshold — `Bookman-Demi`/`BookmanMdITC` against a
`Bookman-Light` body is categorical, and that is a materially better signal than
`size >= bodySize * 1.4`. But mapping faces to a *hierarchy* (chapter vs section vs
subsection) still needs the size tiers, the numbering patterns and the printed TOC. The
ticket-32 LLM pass remains the right tool for hierarchy; it should just stop being the tool
for *quotes*.

**Failure (3) — figures, tables, multi-column reading order.** *Not fixed.* A content-stream
scanner sees text-showing operators; it does not do layout analysis. This is where a
third-party library or an ML pipeline would genuinely earn its place, and where I am least
able to recommend anything under the constraints:

- Multi-column reading order is the tractable half. `characterBounds(at:)` gives per-character
  boxes; a column detector is an x-coordinate histogram plus a per-column reading pass. That
  is real work but it is local, dependency-free, and it also yields indentation (which
  `normalize` currently preserves only by accident for mono lines) and the y-gap signal that
  would fix failure (4) properly.
- Tables and figures are the intractable half. Doing them well means a layout model. Docling
  is the licence-clean answer and cannot ship. The honest position is that
  `ContentBlockKind.table` and `.caption` stay placeholder cases for now, exactly as ticket 20
  scoped them.

**Failure (4) — heading glued to the following paragraph.** *Partly fixed.* A face change at
the boundary is a hard signal where a size ratio was a soft one. A y-gap from
`characterBounds` would be harder still.

---

## 7. Ranking

| Rank | Option | Verdict |
|---|---|---|
| **1** | **`CGPDFScanner` font overlay on PDFKit** | ~300 lines, 0.2 s/book, no dependency, works on iPadOS, fixes (1) outright and helps (2) and (4). Contained: one input changes, nothing downstream moves |
| **2** | **`characterBounds` geometry pass** | Same zero-dependency story. Fixes column order, indentation and (4) properly. Costs 1.3–7.6 s/book so it must be opt-in. Do it after #1, only if columns actually bite |
| **3** | **Vision `RecognizeDocumentsRequest`** | The right long-term answer for (2)(3)(4) and it is Apple-native and on-device — but macOS/iPadOS **26+**. Revisit when the deployment floor rises |
| 4 | PDFium | Best third-party option if one is ever needed — permissive licence, real font API. But it buys almost nothing over #1 while adding a binary dependency. See 5b |
| 5 | Docling / docling.rs | The only licence-clean ML answer for (3). Python version cannot ship and is ~7 min/book; Rust port is one month old with no iOS build. Watch, don't adopt |
| — | MuPDF, Poppler, Chunkr, PyMuPDF | **Licence-excluded** (AGPL / GPL) for a closed-source app |
| — | Marker, Surya, Nougat, Dolphin | **Licence-excluded** (non-commercial / OpenRAIL-M output share-alike) |
| — | All hosted APIs | **Constraint-excluded** — API key, upload, no offline SDK, no iPadOS story |

---

## 8. Honest gaps

- **Four books is a small corpus**, and three of them are Pragmatic Bookshelf / trade
  non-fiction. The 88 % TeX result suggests the weak case is academic PDFs; a scanned-book or
  a two-column paper would probably do worse and neither was tested.
- **I did not implement the geometry join**, only measured what `characterBounds` costs. The
  claim that it would fix column order is reasoned, not measured.
- **I did not verify the ticket-37 glued-heading fix end to end** — the argument that a face
  change is a better boundary signal than a size ratio is sound but untested on that specific
  failure.
- **The `/ToUnicode` parser I wrote is minimal** — `bfchar`, `bfrange`, and the array form of
  `bfrange`. It has not been tested against surrogate pairs or multi-character destinations
  beyond the simple case.
- Three items I could not verify from primary sources: whether poppler is a hard dependency of
  Unstructured's `hi_res` strategy; whether anyone has ever built ONNX Runtime + PDFium via
  Rust for `aarch64-apple-ios`; and the maintenance state of the existing third-party **Swift
  wrappers for PDFium** (`PDFiumSwift` and similar) — since PDFium is ranked 4th and not
  recommended, I did not chase them. If PDFium is ever picked up, that survey is the first
  thing to do, along with PDFium's tagged-PDF `fpdf_structtree.h` surface, which I did not
  evaluate and which could bear on failure (2) for PDFs that *do* carry a structure tree.

---

## Appendix: the mechanism, in outline

Enough to reproduce the measurements. This is the shape of the ~300 lines, not a drop-in.

```swift
// 1. Resolve a font resource name to its real identity.
//    CGPDFContentStreamGetResource honours Form XObject resource scoping,
//    which walking CGPDFPage.dictionary by hand does not.
let obj = CGPDFContentStreamGetResource(contentStream, "Font", name)   // e.g. "F4"
var fontDict: CGPDFDictionaryRef?
CGPDFObjectGetValue(obj, .dictionary, &fontDict)

var base: UnsafePointer<Int8>?
CGPDFDictionaryGetName(fontDict, "BaseFont", &base)   // "POIPOC+Bookman-LightItalic"

// FontDescriptor lives one level down for Type0 (via /DescendantFonts[0]).
// /Flags bit 7 = Italic, bit 19 = ForceBold, bit 1 = FixedPitch (unreliable).
// /ItalicAngle != 0 corroborates italic. Do NOT use /StemV.

// 2. Scan the content stream, tracking the current font.
let cs = CGPDFContentStreamCreateWithPage(cgPage)
let table = CGPDFOperatorTableCreate()!
CGPDFOperatorTableSetCallback(table, "Tf", onSetFont)      // pops size, then name
for op in ["Tj", "TJ", "'", "\""] {
    CGPDFOperatorTableSetCallback(table, op, onShowText)
}
let scanner = CGPDFScannerCreate(cs, table, info)
CGPDFScannerScan(scanner)

// 3. Decode show-op bytes through the font's /ToUnicode CMap.
//    REQUIRED — CGPDFStringCopyTextString does NOT apply it. Without this,
//    Type0/Identity-H books decode to shifted glyph codes and the join scores 0%.
//    Parse `beginbfchar`/`endbfchar` and `beginbfrange`/`endbfrange` (incl. the
//    array form) out of the CMap stream. Cache per font resource per page.

// 4. Join onto PDFKit's text: normalize ligatures on both sides, drop whitespace,
//    two-pointer walk with a bounded resync window (~120 chars, 6-char anchor).
//    Unmatched characters keep the default style — degrade, never fail.
```

Style classification, calibrated against the four books:

```swift
let name = baseFont.split(separator: "+").last ?? baseFont   // strip subset tag
let n = name.lowercased()

italic = flags & (1 << 6) != 0 || italicAngle != 0
      || n.contains("italic") || n.contains("oblique") || n.hasPrefix("cmti")

bold   = flags & (1 << 18) != 0                              // ForceBold
      || n.contains("bold") || n.contains("demi") || n.contains("black")
      || n.hasPrefix("cmbx")                                 // NOT StemV

mono   = flags & 1 != 0                                      // FixedPitch, often absent
      || n.contains("mono") || n.contains("courier") || n.contains("typewriter")
      || n.contains("consol") || n.hasPrefix("cmtt")
```

Note the name check carries the load for monospace — `LucidaTypewriter` does **not** set the
`FixedPitch` flag — and `BookmanMdITC` is a bold-weight face that sets neither `ForceBold` nor
a bold-ish name, so some headings will still need the size tier. Neither is a reason to prefer
a different library: `FPDFText_GetFontInfo` would hand back the same name and the same flags.
