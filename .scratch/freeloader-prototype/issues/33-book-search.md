# Prototype: find in book — Cmd+F across the whole book

Type: prototype (HITL)
Status: **closed** 2026-07-26 — done pending taste pass (commit aa44b0c)
Blocked by: —

## Question

The reading surface can pace you word by word, define a word, explain a passage, quiz you
on a section and walk you back through five checkpoints — and there is **no way to find a
word you already read**. Cmd+F is unbound app-wide, `.searchable` appears nowhere, the
shelf has no filter, and there is no text-matching code anywhere in the project. For a
tool whose pitch is ADHD reading, "I know they said this three chapters ago" is the most
ordinary thing a reader wants and the one thing the app cannot do.

The user flagged this as **very important** (2026-07-26).

### Scope, set with the user (grilling, 2026-07-26)

1. **Whole book.** Not the current chapter (cheap, but can't answer the question you'd
   actually ask), not the whole library (own surface, own navigation — fog).
2. **Field + results list.** A scrollable list of matches, each a snippet in context with
   its chapter, scanned and picked. Not blind next/next/next stepping — 47 matches across
   227k words is the wrong shape for a ‹ › pair.
3. **A real jump, with a checkpoint home.** Picking a result moves the cursor for real —
   paused, animated, exactly like a note jump — and drops a [ticket 19](19-checkpoint-back-navigation.md)
   checkpoint so the left arrow walks you back. Search becomes a navigation act like every
   other one, and nothing new has to be invented to undo it. Rejected: peek-and-restore
   (you can't decide to stay and read on, which is often the point) and land-and-play
   (steals the pacing cursor before you've read the line you came for).
4. **Haystack: body prose + every block kind + headings.** Paragraphs, boxes, quotes, code,
   lists — all in the same `blocks` array, so all free. Headings match too and rank above
   body hits: typing a chapter name is the fastest way to move around a book. **Notes and
   the wiki are out** — a third and fourth store, and "why isn't my Define/Explain thread
   here" makes them their own ticket.
5. **Substring, live as you type.** `entrop` finds *entropy*, *entropic*, *Entropy*; case-
   and punctuation-insensitive; multi-word phrases match across tokens. Results refresh as
   you type. Whole-word-only was rejected for punishing the half-remembered term — which is
   precisely this reader's situation.
6. **A side panel, page stays lit.** The one overlay in this app that is *not* a scrimmed
   card. Resume/Note/Retention/Define all dim the page behind parchment; this must not,
   because the page **is** the answer — you want to watch the column move as you move
   through results, and keep the panel open while you read the hit.

### What the codebase already decides for you

Recon, 2026-07-26 — these are facts, not open questions:

- **`LayoutWord.plain` is already a flat, ordered, index-aligned token array with frames**
  (`ColumnLayout.swift:322`). In-chapter matching is a linear scan and nothing more.
- **Cross-chapter search cannot use layouts.** `ChapterLayoutEngine` has capacity 6; laying
  out 16 chapters to search them is prohibitive. Search `BookSection.blocks` directly and
  convert a hit to a column index *at landing time*, via the `sectionStart` scan
  (`ReadingView.swift:1440-1453`) or `approxBodyWordsBefore` (`ResumeModal.swift:71`).
- **There are three different word-index spaces** — column (includes synthetic heading
  words), section-relative body, and pre-layout approximate. Getting these confused is the
  bug this ticket is most likely to ship. `Note`/`DiscussionThread` already live in the
  second; search results must too, or they'll drift on re-layout.
- **Heading text is not in `words[].plain`** (heading words are synthetic, `plain == ""`);
  titles live in `LayoutBlock.kind` / the section model. Heading matches are a separate scan.
- **A code "word" is a whole source line** (`Bionic.buildCodeLine`), so a hit inside code
  locates to line granularity.
- **Tokens carry attached punctuation** and the split is whitespace-only, so phrase
  matching joins `words[i...j].plain` with `" "` — the same reconstruction `openDiscussion`
  and `openNoteComposer` already do.
- **`WordFeatureStore.normalize(_:)`** (`WordFeatures.swift:211`) is the existing token
  folder — lowercase, strip outer non-alphanumerics, keep inner `'’-`. Reuse it or match it.
- **The highlight goes in as a wash layer, not a glyph change.** `ColumnLineView`'s
  `==` deliberately ignores selection and notes because their washes are separate layers
  (`ColumnView.swift:495`); repainting `word.text` per match would undo
  [ticket 21](21-smooth-scroll-performance.md)/[22](22-scroll-jank-measured.md)'s whole
  invalidation architecture. Copy the note-underline pattern.
- **Amber is taken three times over** — cursor, selection and note underline are all in the
  0.1056 hue family. A search wash needs to break hue or it will be unreadable.
- **The field must join `plainKeysActive`** (`ReadingView.swift:1026`) or arrow keys and
  Space will fight your typing.
- **There is no menu bar.** `FreeloaderApp` has no `.commands` block at all, so Cmd+F binds
  locally in the reading view like the arrow keys do. A real Find menu is fog.

### Open decisions

1. **How the corpus gets built, and when.** Whole-book scan off-main on panel open, or a
   cached index that survives closing the panel? 227k words is the top end. The house idiom
   is an actor with an LRU (`ChapterBuilder`, `ChapterLayoutEngine`) and `Task.detached`
   for the pure work; `.task(id:)` on a cheap `Equatable` key
   (`noteAnchorKey`/`recomputeNoteRanges`) is the precedent for keeping recompute off the
   render path. Whether search rebuilds per keystroke or scans a built corpus per keystroke
   is the choice — measure before assuming the second is needed.
2. **Ranking, and what a result row shows.** Headings above body is settled; within body,
   reading order or something else? A row needs enough context to pick between 47 of them —
   how wide is the snippet, and does it show the chapter, the section, or both?
3. **What "current match" looks like on the page.** Every match gets a wash; the one you've
   landed on presumably reads differently (mirroring the cursor capsule — one positioned
   shape off one word id — rather than the note layer). Decide whether the landed match
   *becomes* the cursor or sits beside it.
4. **Playback and the panel.** Setting a selection already pauses (`ReadingView.swift:916`).
   Does opening search pause too, does it hold, and what happens on close — resume where
   you were, or stay where search left you?
5. **Escape, close, and what survives.** Esc closes; does the query survive a re-open within
   the session? Does the wash linger after the panel closes so you can still see the other
   hits, or does closing clear the page?
6. **The empty and the too-many cases.** Zero matches, one match (auto-jump?), and 400
   matches for `the` — the last one is the honest common case and the list has to say
   something better than scrolling forever.
7. **iPad.** No Cmd+F on a touch keyboard. Does the panel get an affordance in the toolbar,
   or is this macOS-only for the prototype? (The toolbar already carries chapter/notes/history.)

Acceptance is the human, mid-chapter, remembering a term from earlier, hitting Cmd+F,
picking it out of the list, reading the hit, and pressing left arrow to land back exactly
where they were reading.

Related: 19 (checkpoints — the way back), 16 (the landing animation), 13/14 (the column and
its scroll), 21/22 (why the highlight is a wash layer), 20 (the block kinds being searched),
10 (notes — the nearest existing jump, and the anchor index space to match).
Collision watch: [ticket 32](32-llm-structure-pass.md) is in flight in `ColumnLayout.swift`
and `ColumnView.swift`.

---

## Answer (2026-07-26, commit aa44b0c)

Built as scoped. `Freeloader/Reading/BookSearch.swift` (corpus, matcher,
controller), `SearchPanel.swift` (the surface), a Search extension on
`ReadingView` (keys and landing), and one wash layer in `ColumnView`.

### What measurement changed

**Decision 1 — "measure before assuming" — and the measurement said stop
optimising.** Over *The Pragmatic Programmer* (11 chapters, 237 sections,
~99K words) the whole index builds in **17ms** and a query costs **1–20ms**.
So there is no per-term index, no incremental narrowing, no cached result
set: the corpus is scanned in full on every settled keystroke, because the
scan is cheaper than any structure that would avoid it. Phrase queries are
*faster* than single-word ones (1–2ms vs ~20ms) — `hasSuffix` rejects almost
every token immediately, where `contains` must actually search each one.

The one thing that measurement did *not* excuse is lowercasing: the corpus
keeps a pre-lowered copy of every token, because folding 99K tokens per
keystroke is exactly the cost the numbers above don't include.

### The invariant this ticket really rests on, and how it was checked

Hits are expressed in the **section-relative body-word** space (the one
`Note` uses), never the column space — resolving to a column index would
mean laying every chapter out, and `ChapterLayoutEngine` caches six. That
buys the feature for free but converts it into a correctness problem: the
tokenizer here must reproduce the column's word sequence **exactly**, or
every cross-chapter landing drifts by a few words in a way no one would
trace back to search.

It is verified, not asserted. A harness compiled the real app sources and
used the actual `ChapterLayoutEngine` output as oracle against real blocks
from the live store:

- **304 landings** across 14 queries, resolved exactly as `applySearch`
  does — **zero mislanded**.
- The layout's own body-word count (**10,976**) equals the index's token
  count for the same sections, and `columnWords = 10,987` is that plus the
  11 synthetic heading words — the arithmetic closes.
- The per-token matcher was differentially tested against a naive
  joined-string substring search over 18 queries × 29 real sections:
  **1,058 hits, zero disagreements.** The clever matcher is provably the
  slow obvious one.

`ContentBlock.approxWordCount` was **rejected as an oracle** on inspection:
it counts list markers and box labels, which are decorations in the layout
and never words, and splits on all whitespace where the column splits only
on the literal space. It mirrors `flatten`, not the column. Anything built
on it would have been quietly wrong.

### Decisions taken while building

2. **Ranking / rows.** Headings first (all of them, uncapped — they're few),
   then body hits in reading order. A row shows its section title, or the
   chapter title for a heading hit, with the matched run at full ink against
   quieted context. Chapter titles are matched from their own table rather
   than from the sections loop, so a chapter whose sections are all empty is
   still findable by name.
3. **The landed match needed no new visual channel.** Every match wears a
   cool wash; the one landed on wears the **amber cursor**, because landing
   *moves the cursor there*. The obvious third treatment would have been
   redundant with a thing the page already does.
4. **Opening search pauses**, exactly as setting a selection does — looking
   away shouldn't let the cursor walk on unattended. Closing does **not**
   resume and does **not** restore: the reader went to that hit on purpose.
5. **Esc closes; the query and the built corpus survive** a close/reopen
   within the session. The wash clears with the panel — it belongs to the
   open search, not to the page.
6. **The too-many case is stated, not hidden.** `the` really does match
   6,382 times; the list shows the first 200 and says so. The full count is
   why the scan deliberately continues past the cap.
7. **iPad is answered, not deferred**: there is no ⌘F on a touch keyboard,
   so Find is a toolbar item beside chapter/notes/history. ⌘F binds locally
   on a hidden button the way the arrow keys already do, because the app has
   no menu bar at all — see the fog entry.

### Two bugs found by review, both cross-ticket

- A **cancelled index build** (reader closes the panel mid-build) reset the
  built flag but left the actor holding the chapters it had already added —
  reopening would have added them again and shown every hit twice.
- The panel's narrower column was being written into
  **`ReadingViewportMemory`**. Quitting with search open would have
  pre-warmed the next launch at a width the app never renders at — throwing
  away ticket 27's warm on the one path that exists for it. The page now
  only remembers the width of an unobstructed column.

### Not verified

Build-verified and logic-verified, **not seen**. An agent cannot screenshot
this app (recorded in memory), so the panel's proportions, the cool wash
against warm paper, and whether the results list reads at a glance are the
human's acceptance test. The stated one: mid-chapter, remember a term from
earlier, ⌘F, pick it from the list, read the hit, press left arrow, land
back exactly where you were.
