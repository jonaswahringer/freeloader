# Prototype: the discussion sidebar — one book-ordered record of the exchange

Type: prototype (HITL)
Status: **closed** 2026-07-27 — built and verified live on macOS
Blocked by: 40 (the quiz kind cannot be shown until `QuizAttempt` exists)

## Question

The user (2026-07-26): *"Improve the 'discussion' history thread on the sidebar, which is
displayed as either chronologically or in book-order (default) and contains
'defines'/'explains'/'retention'/'quiz'"* and *"Save Retention & Quiz (Q+A) in the
'discussion' tab."*

Two asks, one surface. This ticket owns both: the sidebar, and the merged record behind it.

### What exists today, and what is wrong with it

**It is a popover, not a sidebar.** `ThreadHistoryList` (`ThreadHistory.swift:9-86`) is
hosted in a toolbar `.popover` (`ReadingView.swift:1357-1378`), fixed `width: 340`,
`maxHeight: 420`. A popover is a thing you dismiss to use the page; a record of what you
asked *about the page* wants to sit beside it.

**It is reverse-chronological, with no alternative.** `ReadingView.swift:1354`:
`(book?.threads ?? []).sorted { $0.createdAt > $1.createdAt }`. No grouping, no chapter
headers. For a book you have read over two weeks, "newest first" is the least useful of the
two orders — the reader's mental index is the book, not the calendar.

**It shows one of the four kinds.** Only `DiscussionThread` — defines and explains. And:

- `RetentionResult` exists, stores the reader's verbatim answer plus Claude's verdict and
  feedback (`Models.swift:191-221`), and **has never been displayed anywhere**. `grep
  retentionResults` returns exactly two lines: the cascade (`Models.swift:43`) and the
  once-per-section gate (`ReadingView.swift:1970`). The reader writes an answer, reads one
  kind paragraph, and it is gone forever.
- Quiz attempts do not exist yet — ticket 40 creates them. Hence the block.

**A row does not say where in the book it is.** It shows the kind, a relative timestamp, the
quoted selection, and the first answer (`ThreadHistory.swift:45-85`). No chapter. Contrast
`NotesList`, which is handed a `chapterTitles: [Int: String]` map for exactly this
(`NotesList.swift:14`, `:91`, supplied at `ReadingView.swift:1659-1662`).

### Settled with the user (grilling, 2026-07-26)

1. **Four kinds: defines, explains, retention, quiz. Notes stay separate.** The sidebar is
   the record of the exchange *with Claude* — what you asked, and what you were asked. Notes
   are the reader's own writing and keep their own popover and their own jump. The accepted
   cost: two book-anchored lists whose row design and ordering can drift apart. (Rejected:
   folding notes in as a fifth kind and retiring the notes popover — the stronger answer to
   the fog entry, but it drags note editing and deletion into this ticket; and notes as a
   filter chip.)
2. **Book order is the default; chronological is the alternate.** Both, with a control.
3. **Tap reopens the modal, position untouched — exactly ticket 08's behaviour.** A separate,
   smaller affordance on the row does the jump. (Rejected: tap-jumps-and-expands-inline,
   which would have made the sidebar the first surface to show a Claude exchange without
   scrimming the page — attractive, and explicitly not chosen: reopening a thread must keep
   working the way it does, including follow-ups on the resumed CLI session.)
4. **Three stores, one view-level entry type.** `DiscussionThread` and `RetentionResult` stay
   exactly as they are, ticket 40's `QuizAttempt` joins them, and the sidebar merges all
   three into an in-memory enum carrying a common `(chapter, section, word)` anchor for
   sorting. No migration of live data, and each kind keeps the payload it actually has — a
   transcript, a graded answer, a scored set — rather than a lowest-common-denominator row.
   (Rejected: one unified `DiscussionEntry` @Model with a kind discriminator, which sorts and
   queries cleanest but costs a real migration of the user's store.)

### What the codebase already decides for you

- **The anchors for book order already exist on threads.** `DiscussionThread.chapterIndex`,
  `sectionIndex`, `wordIndex` (`Models.swift:157-160`), written at creation in
  `openDiscussion` (`ReadingView.swift:1436-1442`) with `wordIndex` normalised to
  **section-relative** by subtracting the section's first non-heading word. They are `Int?`
  for migration safety, so the sort needs a nil fallback: `(chapterIndex ?? .max,
  sectionIndex ?? 0, wordIndex ?? 0)` — the same tuple `Note` carries (`Models.swift:232-235`)
  and the same one `NoteJump` and `SearchLanding` already jump on.
- **`RetentionResult` has only `(chapterIndex, sectionIndex)`** — both non-optional, no word
  offset. So retention entries sort to a section, not to a spot inside it. It also does not
  store **the question it asked**, which is a static two-variant template
  (`RetentionController.gradingQuestion`, `RetentionModal.swift:95-99`). A sidebar entry that
  says "Q:" needs the question from somewhere; reconstructing it from the template is
  possible today and becomes a lie the moment the wording changes.
- **The search panel is the house pattern for a real side panel**, and it is deliberately
  *not* an overlay: an `HStack` sibling that takes width from the reading column
  (`ReadingView.swift:436-441`), fixed `SearchTunables.panelWidth = 330`
  (`BookSearch.swift:59`), `.transition(.move(edge: .trailing))`, shelf gradient with a
  leading hairline (`SearchPanel.swift:48-57`). Ticket 33's reason for it applies verbatim
  here: the page must stay lit, because the page is what the record is *about*.
- **Reopening a thread is already built and load-bearing.** `reopen(thread)`
  (`ReadingView.swift:1475-1492`) re-assembles context from the stored indices and resumes
  the persisted CLI session (`sessionID`, `Models.swift:154`), with a one-shot fresh-context
  retry if the session is stale. Follow-ups days later work because of this. Do not
  re-implement it.
- **The kind is a raw string**, `"define" | "explain"` (`Models.swift:150`), compared against
  literals in four places (`DiscussionController.swift:64`, `DiscussionModal.swift:103`,
  `ThreadHistory.swift:51`, `ReadingView.swift:1401`/`1435`). Four kinds in one list is the
  moment that wants a real type.
- **The opening question is not stored as a message** (`DiscussionController.swift:60-67`) —
  `kind` + `selectedText` reconstitute it, and transcripts start with the answer. A unified
  "Q + A" row has to know this.
- **The jump primitive exists twice already**: `jump(to note:)`
  (`ReadingView.swift:1679-1696`) and `jump(to hit:)` (`:2142-2164`). Both pause, drop a
  ticket 19 checkpoint as the way home, and animate the landing. Row 3's jump affordance is
  a third caller, not a third implementation.

### Open decisions

1. **Sidebar or panel — and does it share the search panel's slot?** Two 330pt panels open
   at once in a reading column is not obviously wanted, and the body is currently one `HStack`
   with one panel in it. One slot with two possible occupants, or genuinely independent?
2. **What the four kinds look like as one list.** Today's row is kicker + quoted selection +
   first-answer preview. A retention entry has no selection — it has a section, a question, an
   answer and a verdict. A quiz entry has three questions and a score. Finding the one row
   shape that carries all four without becoming four unrelated cards stacked in a column is
   the design work in this ticket. Kind is currently signalled by an uppercase word; the
   search panel uses SF Symbols for its kinds (`SearchPanel.swift:189-206`).
3. **What book order does with the anchors it hasn't got.** Threads may have nil indices (old
   rows); retention has no `wordIndex`; the two orders interleave four kinds. Does an entry
   with no anchor sort to the end, or does book order simply hide it? And does book order
   *group* under chapter headers (which would answer "no chapter on the row" for free) or
   just sort?
4. **Whether the order control is a toggle, a segmented control, or a menu** — and whether the
   choice persists. `ReadingPosition` is where the first real preference landed (ticket 29,
   `Models.swift:102-142`), and the map already carries "a settings surface at all" as fog.
5. **Where retention's question text comes from.** Store it on `RetentionResult` going
   forward (new optional field, migration-safe, nothing to backfill), or render from the
   template and accept that old rows show today's wording? Storing it is the honest one and
   costs one field.
6. **Deletion, per kind.** Threads have "Delete Discussion" in a context menu
   (`ThreadHistory.swift:76`). Does deleting a retention result mean the section can be asked
   again — because the once-per-section gate reads exactly that table
   (`ReadingView.swift:1969-1974`)? That is a real behaviour, possibly a *feature* (the only
   way to re-take a check-in), and it needs to be intended rather than discovered.
7. **The re-take route.** Because `promptOncePerSection` means a boundary never asks twice,
   this sidebar is the only surface from which a quiz can be taken again — see ticket 40
   decision 8. Decide whether a retention entry offers "check me again" too.
8. **Scale.** 340×420 held a handful of threads. Four kinds over a 227k-word book is a list
   that needs to be scrolled and possibly filtered — and ticket 33 already learned to state
   its cap out loud rather than scroll forever.
9. **iPad.** The history popover works there today; a 330pt panel taken out of the reading
   column does not, on the same terms. Ticket 33 answered this with a toolbar item; this needs
   its own answer.

Acceptance is the human, mid-book, opening the record and reading back down it in book order
— seeing the word they looked up in chapter 2, the answer they wrote at the end of chapter 3,
and the quiz they took after it — then reopening one and asking a follow-up.

Skills: `/frontend-design`, `/ios-taste` (per the map's Notes).

Related: 08 (the threads, the modal, `reopen`, the popover being replaced), 09 (the retention
results being surfaced for the first time), 40 (`QuizAttempt` — the block), 10 (notes: the
list that stays separate, and the `chapterTitles` convention), 33 (the side-panel pattern and
its stated reason), 19 (the checkpoint the jump affordance drops).
Collision watch: `Models.swift`, `ReadingView.swift` — shared with ticket 40. Sequential, not
parallel.

---

## Answer

Built and verified live (commit `bd1afd2`).

### The open decisions, as resolved

1. **One slot, two occupants.** The record takes the search panel's place rather than opening
   beside it — two 330pt panels out of one reading column is not something anyone wants. It
   is enforced from *both* sides: opening the record closes search, and ⌘F closes the record.
   The second half was a real bug in the first build, found by asking what ⌘F does with the
   panel already open. Ticket 27's pre-warm width rule gained the same guard for the same
   reason: the record narrows the column exactly as search does, so a width measured with it
   open must not be remembered.
2. **One row shape, because all four kinds are the same thing underneath** — something was
   asked, something came back. Glyph + kind + chapter kicker + verdict badge, then the
   question line, then what came back. The kicker is deliberately **ticket 39's** convention,
   landed hours earlier: the app's two book-anchored lists should read as the same list twice.
3. **Sort, don't group.** Chapter headers would repeat what every row's kicker already says,
   and heading hits' cross-book first-ranking (search) plus four interleaved kinds make
   grouping incoherent. Unanchored entries read `· UNPLACED` and sort to the end — an entry
   whose place is unknown is not at the book's beginning.
4. **Two words, not a segmented control**, at 330pt; session-only. A list order is a momentary
   question ("what did I just do" vs "where was I"), not a standing preference, and there is
   no settings surface to keep it in.
5. **The question is now stored** on `RetentionResult` (new optional field, nothing to
   backfill). Rendering from the template is honest exactly until the wording changes.
6. **Deletion is per kind, and intended rather than discovered.** Deleting a retention result
   *is* how a section gets to ask again — the once-per-section gate reads that table — so the
   menu item says so out loud. Quiz attempts are **not** deletable: they are ticket 40's
   five-set budget, and deleting one refunds a Claude call.
7. **The re-take route is ruled out of this ticket** and left as fog. Taking a quiz from
   outside a boundary needs the pause/HOLD semantics designed for a surface that has none of
   them, which is a question, not an omission.
8. **Capped at 300 with an honest line** ("Most recent 300 of N"), ticket 33's rule.
9. **iPad keeps the popover** (`#if os(macOS)`): the panel buys its width from the reading
   column, which is a fair trade on a Mac and not on an iPad. **Known gap:** the two surfaces
   have not converged — the iPad popover still shows threads only, so retention and quiz
   entries are macOS-only for now. That is the honest state, not a design.

### Verified live

- The panel opens beside the lit page, taking width from the column — the search-panel
  pattern, not an overlay.
- Both kinds present in the store rendered correctly in **book order**: the quiz attempt with
  its `MOSTLY THERE` verdict badge and the `mar` define thread, both kickered
  `CHAPTER 1 · A PRAGMATIC PHILOSOPHY` — **the first time a retention-family artifact has ever
  been displayed in this app.**
- The order control flips to `RECENT` and the list reorders (define first, being newer).
- **Tapping the thread row reopened ticket 08's modal** with the stored transcript and a live
  "Ask a follow-up…" field on the resumed session, panel still open behind it, reading
  position untouched at 39%. That is this ticket's stated acceptance.
- One defect found by looking rather than reasoning and fixed: the verdict badge ran
  underneath the jump arrow, because the arrow is an overlay (a plain-styled Button inside a
  Button is not reliably tappable) and the row was not reserving its corner.

**Not verified:** the jump affordance's landing, and the delete menus. Both are thin callers
of primitives already load-bearing elsewhere (`apply(_:in:)` + `dropCheckpoint`, and
`modelContext.delete`).

Status: **closed** 2026-07-27 — built, verified live on macOS; iPad still on the old popover.
