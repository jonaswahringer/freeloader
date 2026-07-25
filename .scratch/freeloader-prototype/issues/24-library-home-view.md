# Prototype: make the library feel like a shelf, not a file list

Type: prototype (HITL)
Status: done pending taste pass (2026-07-25)
Blocked by: —

Surfaced during the ticket-11 walkthrough (2026-07-25): the user's verdict on the
home screen is *"it looks very boring."* Graduates the map's long-standing
"Library/onboarding polish beyond a minimal book list" fog.

## Question

Every pillar of this app lives behind a screen that looks like nothing. The
library (`Freeloader/ContentView.swift`) is a stock SwiftUI `List` with the
system `navigationTitle("Freeloader")`, rows of `.headline` title + secondary
"Author · N chapters", a trailing trash button, and a stock
`ContentUnavailableView` when empty. It follows the system light/dark scheme and
uses zero of the design language the reading view spent ticket 04 establishing —
warm-paper page (amber seed 38°, dark by default), serif ink, the amber brand
accent. The one deliberate touch is the wiki progress ring. The app announces
itself as a reading instrument the moment you open a book, and as a generic
document browser one screen earlier.

Design and build the home screen this app deserves. It is the first thing seen
every launch and the only screen a reader passes through repeatedly, so it sets
the tone for everything after it.

**1. Establish the visual identity.** Decide first whether the library wears the
warm-paper language (continuity — opening a book is a zoom, not a scene change)
or deliberately contrasts with it (the page is for reading, the shelf is for
choosing). Everything else follows from that call. `ReadingPalette`
(`Reading/ReadingView.swift`) already exposes `paper`/`paperGlow`/`ink`/
`inkFaded`/`brand`; if the library adopts it, decide whether the palette moves
somewhere shared or the library just imports it.

**2. Give a book a face.** A row is currently a string. The obvious candidate is
the PDF's own cover — **and there is a hard constraint here**: `Book` stores only
`sourceFileName` (a bare filename, not a URL or security-scoped bookmark), and
`PDFImporter` releases security-scoped access when the import returns. The
original PDF is *not reachable later*. So a cover thumbnail must be rendered
during import (PDFKit `PDFPage.thumbnail(of:for:)`, page 1) and stored — decide
where (SwiftData blob with `.externalStorage`, or alongside the wiki dir at
`AppSupport/Freeloader/`, which already exists per-book). Existing books cannot
be back-filled without the reader re-picking the file, so decide the fallback
identity too: a generated cover (title set in the serif face over a
per-book-stable warm hue) may look *better* than a scanned cover and could even
be the primary treatment, making the whole extraction question moot. Worth
prototyping both before committing to storage work.

**3. Say something true about each book.** Everything below already exists in the
model and none of it is on screen except the chapter count:

- `readingPosition` — `chapterIndex`/`wordIndex`/`updatedAt`/`wordsPerMinute`:
  progress, and *when* it was last touched. Progress is the big one; note the
  honest form is a question — "34%", "Chapter 4 of 11", or a mute amber hairline
  in the row (which would rhyme with the reading view's progress hairline).
- `notes`, `threads`, `retentionResults` — evidence of work done in this book,
  and a way back into notes/threads without opening the reader.
- `addedAt` — "added Tuesday" vs the current reverse-chronological sort with no
  visible dates.
- Wiki state — the ring already whispers while generating and vanishes silently
  when done; the map's wiki fog wants a "notes ready" moment, and this row is
  where it would land (coordinate, don't absorb — the wiki-UX fog is separate).

Resist a stat dump. Decide what a reader actually needs to choose a book.

**4. Decide the layout and the sort.** List vs cover grid vs a "continue
reading" hero over a quieter list — and check the answer against scale in both
directions: the real library is 3 books today (walkthrough asset), so a grid must
not look barren, and 30 must not look like a spreadsheet. Reverse-`addedAt` is
the current sort; last-read may be the truer one once progress is visible.

**5. Fix the empty state and the arrival.** `ContentUnavailableView` with "No
Books Yet / Import a PDF to start reading" is where a first-run reader meets this
app. Also in scope: the import affordance (a stock `+` toolbar button), the
`ProgressView("Importing…")` material blob that covers the screen during a 3–7s
import, and whether the window has any business being called "Freeloader" in the
system title style.

**6. Keep what was just built working.** The trailing trash button + confirmation
dialog landed during the walkthrough session and is uncommitted; the walkthrough
already flags an open taste question — *is a trash button in every row too loud,
should it be hover/selection-only?* — answer it here rather than separately.
iPad swipe-to-delete funnels through the same confirmation and must survive.

Decisions to resolve in the prototype:

- Continuity or contrast with the reading page (question 1) — everything hangs
  off this.
- Real cover art vs generated covers vs no covers at all, and whether the storage
  work in question 2 is worth it given no existing book can be back-filled.
- Which single progress representation earns its place, and whether a
  "continue reading" affordance on this screen duplicates or replaces ticket 16's
  resume modal (it should not be possible to answer "continue?" twice in a row).
- Whether row-level entry points into notes/threads belong here or stay inside
  the reader.
- What the empty state should be beyond a shrug.

Both platforms must build and the layout must hold on iPad (macOS-first as ever).
Consult `/frontend-design` and `/ios-taste` for the taste pass, `/ios-animations`
if the shelf gets motion. Related: 04 (design language), 06 (import pipeline and
the minimal list this replaces), 16 (resume modal overlap), 07 (wiki ring).

## Answer (2026-07-25)

Built. Both platforms compile; the macOS app launches clean against the user's
real store. **Nothing here has been seen by a human** — the agent has no Screen
Recording or Accessibility permission on this Mac, so every layout and feel
judgement below is unverified and the taste pass is the acceptance test.

### The three forks, answered by the user up front

1. **Contrast, not continuity.** The shelf is cool (`LibraryPalette`, seed 218°)
   and the reading page stays warm (`ReadingPalette`, 38°).
2. **Hybrid covers** — the real cover when we can be confident it *is* the
   cover, otherwise a subject icon derived from the book's wiki.
3. **Continue-reading hero + list.**

### The concept those answers produced

> 0.5s: a cool slate field with **one warm book card** glowing near the top.

Contrast is doing a specific job, not just being different: the field is cool so
that *everything warm on the screen is a book*. Generated covers sit in the
amber family (22°–52°, straddling the page's 38°), so a shelf of them reads as
the warmth of the reading page seen from outside, and the eye finds the book
with no reading required. The accent stays amber in both rooms — it is the app's
one accent and it means the same thing in each: your place in the text.

Nine times out of ten the reader is here to get back into the book they are
already inside, so the primary action *is* the design: the hero card carries
cover, title, place and a whole-card tap that resumes; everything else is a
quiet column underneath.

### What shipped

New `Freeloader/Library/`:

- **`LibraryPalette.swift`** — cool shelf field (gradient, card, ink, hairline),
  amber accent re-exported from `ReadingPalette`.
- **`BookSubject.swift`** — ten subjects, each with an SF Symbol, plus the free
  keyword classifier.
- **`SubjectClassifier.swift`** — the two-tier icon decision (below).
- **`BookCoverView.swift`** — real cover or generated warm panel + subject icon,
  shared 0.66 aspect, plus `CoverImageCache` so PNG decode never lands on the
  scroll path (the class of mistake ticket 22 spent a profiler run undoing).
- **`LibraryView.swift`** — the shelf. `ContentView` is now a 3-line shell.

Elsewhere: `Book` gained `coverImageData` (external storage), `subjectRaw`,
`subjectSource`; `PDFImporter` captures the cover; `CoverExtraction` is new;
`ReadingView` gained `resumeAnswered`.

### Decisions the ticket asked for

**Progress is chapter-granular** — "Chapter 4 of 11" plus a hairline bar. Not a
percentage: word-accurate progress means flattening every section's blocks
(`BookSection.text` is computed, not stored) for every book on screen — a
full-library string join on the shelf's render path — and a percentage derived
from a chapter index is fake precision. The text carries the fact, the hairline
echoes it graphically.

**The hero does not duplicate ticket 16's resume modal.** Continuing from the
hero passes `resumeAnswered: true` into `ReadingView`, and `restore()` lands the
saved position directly instead of asking "continue?" a second time three
seconds later. Opening a book from the *list* still gets the prompt — that
reader hasn't answered anything.

**Sort:** hero = most recently read book, or the newest import when nothing has
been opened; the list is last-activity descending. The hero is excluded from the
list so no book appears twice.

**Trash button (the walkthrough's open question): hover-reveal on macOS.** A
trash can in every row is loud on a screen whose whole job is to be calm.
Hover is where row actions live on macOS; iPad keeps swipe-to-delete and both
platforms gained a context menu, so no path was lost. The confirmation dialog is
unchanged.

**A `List`, not the `LazyVStack` this layout wants** — swipe-to-delete on iPad
rides on it and losing that would be a regression. The stock chrome is turned
all the way down instead (clear row backgrounds, hidden separators, hidden
scroll background).

**Empty state** is a skeleton of the shelf it's about to become — three dashed
cover slots, a serif line, one prominent Import button, and an honest footnote
that scanned PDFs aren't supported. **Import** is no longer a material blob over
the whole screen: it's a placeholder card at the top of the shelf naming the
file with an indeterminate amber bar.

### Cover recognition — measured, and wrong the first time

The gate had to be conservative because `Book` keeps only a bare
`sourceFileName` and `PDFImporter` drops security-scoped access on return: the
PDF is unreachable afterwards, so it's capture-at-import or never.

The **first cut** demanded ink ≥ 0.55 of the page, or a large saturated area, on
the reasoning that covers are full-bleed and colourful. Rendering page 1 of all
nine books in `~/localdocs/books` and *looking at them* showed it rejecting
**4 of 9 genuine covers**, including every white-field O'Reilly one. The
reasoning was fine; the thresholds were fiction.

Re-calibrated against measurements of page 0 vs pages 1–4 of all nine books
(throwaway CLI harness, the technique tickets 06 and 20 used):

| | ink | words |
|---|---|---|
| covers (n=9, page 0 in every book, confirmed by eye) | 0.24 – 1.00 | 0 – 20 |
| title / front-matter pages | 0.01 – 0.10 | 4 – 46 |
| body-text pages | 0.02 – 0.20 | 106 – 914 |

Neither signal alone separates them — a dense mathematics page reaches ink 0.20,
brushing the lightest cover at 0.24, and a title page has as few words as a
cover. **Ink ≥ 0.22 AND ≤ 60 words AND luminance spread ≥ 0.06** (the last kills
solid-colour pages) leaves a wide gap and takes **9 of 9** covers with no false
accept on any measured non-cover page. The rendered PNG was read back and
verified upright and correctly proportioned.

Note the honest limit: "100% sure" isn't achievable from a PDF, and page 0 was
the real cover in 9/9 of *these* books — a corpus of commercially produced
technical PDFs. The gate is tuned to fail toward the generated cover, which
looks deliberate.

### Subject icons — two tiers

1. **Keyword pass** (`BookSubject.heuristic`) — free, instant, cross-platform,
   runs the moment a book appears so no book sits there faceless. Verified on 14
   titles; 13 sensible. One bug found and fixed: substring matching filed
   *"Sapiens: A Brief History of Humankind"* under **software**, because
   "s-**api**-ens" contains `api`. Matching is now word-prefix based (`program`
   still catches programmer; `api` no longer catches Sapiens), multi-word
   keywords stay substrings. *"Into Thin Air"* still lands on `.general` — a
   title-only heuristic genuinely cannot know, and a plain book glyph is more
   honest than a wrong icon.
2. **Wiki read** — one `haiku` call per book, *ever*, once that book's wiki has
   summary files to read; structured output constrained to the ten subject ids,
   read-only tools, 120s timeout, written back with `subjectSource == "wiki"` so
   it is never asked again. The wiki knows what a book is about; titles often
   don't. On iPad this never runs and the keyword guess stands.

**Cost note:** the user's three existing books all have wikis, so the next
launch spends **three haiku calls, once**. Verified the `-summary.md` filter
matches the real on-disk names, so tier 2 will actually fire.

### Migration

Three new properties, all optional, so SwiftData's lightweight migration handles
them — **verified, not assumed**: the store was backed up to
`/tmp/freeloader-store-backup.store*` and the freshly built app launched against
the user's real library without a `ModelContainer` fatalError. Existing books
keep their data and simply have no `coverImageData`; they **cannot be
back-filled** with real covers without a re-import, and will wear generated
subject covers until then. That is the expected steady state, not a bug.

### Verification

- `xcodebuild -scheme Freeloader -destination 'platform=macOS' build` and
  `xcodebuild -scheme Freeloader -sdk iphonesimulator -arch arm64 build
  EXCLUDED_SOURCE_FILE_NAMES='*.xcassets'` both succeed.
- macOS app launched against the real store, ran 12s, **clean log**. The first
  launch was *not* clean and caught a real defect: `defaultMinListRowHeight` of
  `0` makes AppKit log `"Negative values for setRowHeight: not allowed"` on
  every row; it is now 1. Launches used the `ClaudeBinaryPath` quota guard,
  removed afterwards.
- Cover gate: 9/9 real books, calibrated against 45 measured pages, output PNG
  visually confirmed.
- Subject heuristic: 14 titles, one bug found and fixed.
- **Not verified: anything visual.** No screenshot, no accessibility tree.

### What to taste-test

1. **The 0.5-second test.** Cool field, one warm card. Does the hero actually
   dominate, or does the header/list compete with it?
2. **Contrast vs continuity** — you picked contrast. Now that both rooms exist,
   does entering a book feel like arriving, or like a jarring change of app?
   The shelf's 218° can be warmed toward the page in one constant if it's too
   cold.
3. **Covers.** Your three books show *generated* covers (imported before this
   existed). Import a fresh PDF to see a real one — the same book twice, old and
   new, is the sharpest comparison. Is the real cover better than the generated
   panel, or is the generated set more coherent as a shelf?
4. **Subject icons** — first launch shows keyword guesses; they may change to
   wiki-informed ones a moment later. Is a silent swap unsettling?
5. **"Chapter 4 of 11"** — enough to know where you are, or do you want a
   percentage even knowing it's chapter-rounded?
6. **Hover trash** — discoverable enough on macOS now that it hides, or too
   hidden? Context menu is the backup on both platforms; iPad swipe still works.
7. **Hero Continue** — landing straight in the text with no resume prompt: right
   call, or do you miss the confirmation?
8. **List chrome** — macOS `List` may still paint a selection highlight behind a
   row on click/keyboard focus that fights the cards. Watch for it.
9. Empty state and the import placeholder card (delete everything, or import a
   scanned PDF to see the failure alert survive the redesign).

## Taste-pass fixes

**1. The blue selection bar (2026-07-25, user-reported with a screenshot).**
Taste-item 8 turned out to be real and ugly: clicking the hero painted a
full-bleed system-blue selection bar straight through the card's rounded
corners and out to both window edges.

Cause: `NavigationLink` inside a `List` opts its row into AppKit's table
selection. No row-background or button-style modifier reaches that highlight —
it is drawn by the table, underneath and beyond the row's own content.

Fix: navigation is now driven explicitly (`@State path: NavigationPath`, plain
`Button`s appending to it, same `navigationDestination`). A Button doesn't
participate in table selection, so the shelf gets to draw its own feedback
instead — the hero's border warms to amber on hover, and rows get a faint card
fill. Row insets dropped by 10 on each side so that fill has room while the
content still lines up with the hero.

This is the second time `List` has charged for the swipe-to-delete it provides.
If a third thing needs fighting, reconsider `LazyVStack` + a custom swipe.
