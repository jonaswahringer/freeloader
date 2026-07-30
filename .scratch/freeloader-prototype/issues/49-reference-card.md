# Prototype: the reference card — jump to the source, or open it

Type: prototype (HITL)
Status: open — **unblocked 2026-07-30**, and it absorbed 48's remaining half
Blocked by: — ([48](48-citation-words-typed.md) closed; see "What 48 handed over" below)

## Question

The user (2026-07-27): *"We need to provide a way to click on references, probably through a
pop-up modal, that allows to open the resource directly, or jump to the source."*

The app can define a word, explain a passage, quiz you on a section and walk you back five
checkpoints — and when the prose says `[Bro95, McC95, DL99]`, the three works it is standing on
are three opaque tokens. The book itself answers them, 200 pages away, in an appendix the reader
would have to leave the page to go find and then find their way back from.

## Settled with the user (grilling, 2026-07-27)

1. **"Open the resource directly" means a web search or a real URL** — not a Claude-written
   précis, not an attempt to open a copy the reader doesn't have. The referenced work is usually
   a print book that is not on this machine and not on the shelf. This makes the ticket **the
   first outbound door in the app**: there is no `NSWorkspace.open`, no `WKWebView`, no `Link`
   anywhere in `Freeloader/` today. (Rejected: a Claude lane, which would have been a second
   Define/Explain wearing a different hat; and library-matching, which is one book wide.)
2. **Scope is bracketed citation keys and bare URLs in the prose.** Footnote/endnote markers and
   prose cross-references to this book ("see the sections on communication", "Chapter 4") were
   both considered and left out — they are in the map's fog, not out of scope.
3. **The gesture is a fifth item in the selection menu, not a click.** Select the citation and a
   *Source* item appears beside Define / Explain / Note / Copy, only when the selection resolves
   to a reference. This costs zero new gestures and leaves single-click meaning what it has meant
   since ticket 05 — move the pacing cursor (`ColumnView.swift:300`, `ReadingView.swift:924`).
   (Rejected: click-to-open, which would carve holes in the scrub surface; hover-reveal, which
   has no iPad answer; and cursor-arrival, which every modal on this map has refused — nothing
   here interrupts reading uninvited.)

## What 48 handed over (2026-07-30)

[Ticket 48](48-citation-words-typed.md) was to type citations and URLs so they stopped
stealing a sentence's emphasis, and this ticket was to hang the reader-facing feature off the
role it created. **The emphasis defect was measured false** — a digit-bearing token resolves
`.numeric`, which scores it as *common* and closed-class, so it has been vetoed from the
highlight competition since ticket 25; and a URL's salience is 0 because ticket 26's second
revision ignores rarity for unresolved words. So there is nothing to fix and no reason for a
separate typing ticket: the predicate has exactly one consumer, which is this one.

Four things come across:

1. **Decisions 1 and 2 of 48 are unanswered and are now this ticket's** — one `.reference`
   role or two (`citation` / `url`), and whether a multi-key bracket is split within a token
   (`[Bro95,McC95]` arrives as one) or accepted at whole-token granularity.
2. **A `.reference` role must be admitted to ticket 42's sentence walk, not excluded from
   it.** 48's acceptance asked for the opposite, reasoning by analogy with `.code` and
   `.attribution` — but those are whole *blocks*, and a citation sits *inside* a sentence.
   `sentenceRange` breaks its walk on the first non-`.body` word
   (`ColumnLayout.swift:673, 685`), so a mid-sentence role would truncate the paused wash at
   the citation. The same applies to `LayoutWord.magnifies` (`:455`), which would leave one
   token flat while the words either side of it swell.
3. **`WordFeatureStore.normalize` is not usable for resolution.** It strips inner punctuation
   entirely, so `www.pragmaticprogrammer.com` becomes `wwwpragmaticprogrammercom`. Work off
   the raw token, as `BookSearch` had to (ticket 35).
4. **There is no book on the shelf to demonstrate this on.** The shelf turned over between
   2026-07-27 and 2026-07-30: *The Pragmatic Programmer*, the source of every number in the
   section below, is gone and its PDF is not on this machine. Across the four fixture books
   now imported there are **zero** bracketed citation keys and **one** URL. `Tools/PDFFixtures`
   is the way to get a corpus — but it is deterministic on purpose and the pdf-fidelity
   audit's baselines are pinned to the current four PDFs, so this wants a **fifth fixture
   book** carrying a bibliography, inline keys and bare URLs, not an edit to an existing one.
   That fixture is the first piece of work in this ticket.

## Measured before filing (2026-07-27, against the live store — see caveat above)

The premise was measured before the ticket was written, per tickets 37 and 38. **The
bibliography survives import, and resolution is not the risk.**

- *The Pragmatic Programmer* keeps `Appendix A › Bibliography` as a real section: **61 blocks**,
  9,014 characters, entries like
  `[Bro95] Frederick P. Brooks, Jr. The Mythical Man Month: Essays on Software Engineering. Addison-Wesley, Reading, MA, anniversary edition, 1995.`
- **46 of the 47 distinct inline keys resolve** to an entry with a naive `[Key]`-prefix scan —
  **97.9%**. The one miss is `FS97`.
- One book on the shelf, so **n=1**. A book whose bibliography is numbered, or that has none at
  all, is unobserved.

**What is damaged, and is the actual work:** only **40 of 61** blocks begin with a key.

- `BIBLIOGRAPHY 275 [Bra95] Marshall Brain. Win32 System Services…` — a running header the
  furniture strip missed, glued to the entry.
- `[BBM96] [Ber96] V. Basili, L. Briand, and W. L. Melo…` — **two keys merged into one block**,
  and Bernstein's actual text orphaned into the following block. So `[Ber96]` resolves to
  Basili's entry: a *wrong* answer, which is worse than no answer. This is very likely why
  `FS97` misses too.
- **18 of the 61 blocks are typed `quote`** by ticket 32's structure pass — bibliography entries
  have hanging indents, which read as pull-quotes. They are not quotes, and ticket 49 is the
  first thing that cares.

## What the codebase already decides for you

- **`SearchLanding` is the jump.** `ReadingView.swift:2371` `jump(to hit: SearchHit)` →
  `SearchLanding(chapterIndex:sectionIndex:wordIndex:)` (`:2268`) → `applySearch(_:in:)`
  (`:2398`). Anything that can name a `(chapter, section, section-relative word)` triple gets the
  checkpoint drop, the pause, the animated landing and the viewport ride for free. Ticket 33
  established that reusing ticket 19's checkpoint is what stops a jump being a **one-way door** —
  the reader presses ← and is home. That applies here exactly.
- **The selection menu is a plain capsule of `item(...)` calls** (`SelectionMenu.swift:32-49`,
  `enum SelectionAction` at `:10`), dispatched by `handleSelectionAction(_:)`
  (`ReadingView.swift:1580`). A fifth case is small. What is *not* small: every existing item is
  unconditional, so a conditionally-present item is new behaviour for that menu, and the menu is
  width-sensitive (`widestLabel:`).
- **Two chromes, and only one panel slot.** Warm scrimmed parchment card — `DiscussionModal`
  (`:42` scrim, `:64-96` panel), `NoteComposer`, `ResumeModal`, `RetentionModal`. Cool side panel
  taking width — `SearchPanel`, `DiscussionSidebar`, mutually exclusive from both sides
  (`ReadingView.swift:490-513`) because ticket 41 shipped a real two-panel bug. A third occupant
  of that slot would need the same guard; a parchment card would not.
- **`ReadingView.body` is at the type-checker ceiling** (tickets 34 and 36 both hit it). Fold any
  new plane into an existing `@ViewBuilder` var — do not chain another `.background`.
- **Ticket 48 gives you the role.** Which words are citations and which are URLs is answered
  before this ticket starts; do not re-derive it.
- **The bibliography is reachable but unmarked.** Chapter splitting keys on
  `^(chapter|part|appendix)\b` (`PDFExtraction.swift:438`); there is no back-matter concept and
  nothing flags a section as *the bibliography*. Finding it is a search problem, not a schema one.
- **macOS only.** `ClaudeService` already returns `.unavailableOnPlatform` on iPadOS; a URL door
  is the opposite — `UIApplication.open` exists on iPad and `NSWorkspace` doesn't. The two
  platforms need different code for the one thing this ticket adds.

## Open decisions

1. **Where the reference index lives, and when it is built.** Ticket 33's finding is the one to
   beat: it indexed 99K words in **17ms** and concluded there was no case for a per-term index at
   all. A bibliography is 61 blocks. Build it lazily on first Source action, per book, off-main —
   almost certainly enough. The alternative (persisting a resolved map at import) costs a
   migration and a re-import for the book already on the shelf. Measure before choosing.
2. **What the card shows, and how much of the entry.** The whole entry is one or two lines of
   dense bibliographic prose. Show it verbatim, or parse it into title / author / year and risk
   parsing 61 differently-shaped strings? Verbatim is honest and cannot be wrong; parsed is what
   makes a good web query. Possibly: show verbatim, query from a parse, and let the parse fail
   softly.
3. **What the outbound URL actually is** — a search for the entry text, or a literal URL when the
   entry contains one. Some entries do: `Appendix A › Internet Resources` is nothing but URLs, and
   65 URL tokens exist book-wide. Prefer a literal URL, fall back to a search, is the obvious
   shape. Which engine is a real choice and should be stated, not defaulted silently.
4. **What a *bare URL* selection offers.** It needs no resolution and no bibliography — Source
   opens it. Whether it also gets a card (showing the URL, so the reader sees where they are
   going before leaving the app) or opens immediately is a taste question, and "immediately" has
   a bad property: a click that silently launches a browser is the least reversible thing in this
   app. Lean toward the card.
5. **Two actions or one.** Jump-to-source and open-on-the-web are both offered from the card. For
   a bare URL only one exists. For a citation whose entry cannot be found, only the web one does
   — and *that* case needs a decision: no card at all, a card that says so, or no Source item in
   the menu in the first place (which makes the menu item itself the signal that a reference is
   resolvable).
6. **How wrong resolutions are handled.** `[Ber96]` currently resolves to Basili's entry because
   two entries merged. A confidently wrong bibliography entry is worse than an honest miss, and
   the reader has no way to tell. Options: require the entry to *start* with the key (which
   demotes `[Ber96]` to unresolved — correct), repair the merged blocks, or extend ticket 32's
   pass with a bibliography-entry verdict. The first is cheap and safe; the last is the real fix
   and may be a separate ticket.
7. **Whether the bibliography section should stop being 18 quotes.** Purely visual today, and
   arguably ticket 32's bug rather than this ticket's. But if the reader is now *sent* there by a
   jump, they land on a page that renders wrong — which is the same argument ticket 39 made about
   search rows: a destination is judged when something starts pointing at it.
8. **Whether the citation is visibly a reference before you select it.** The gesture is menu-based,
   so nothing forces an affordance — but a reader who does not know citations are live will never
   select one. Ticket 48 is already changing how these tokens are inked, so the two decisions
   touch. Amber is spent five times over (ticket 42); the cool 218° shelf hue is the precedent
   for breaking hue when a new intent needs one.
9. **Ticket 42 interaction.** The paused-sentence wash lights the sentence under the cursor, and a
   selection suppresses it. A citation selection is a selection, so this should fall out — confirm.

## Acceptance

The human: reading chapter 1, reaching *"see the sections on communication [Bro95, McC95,
DL99]"*, selecting `Bro95`, seeing Brooks' entry, opening *The Mythical Man-Month* in a browser
— and separately, jumping to the bibliography entry and pressing ← to land back exactly where
they were reading, which is the half that makes it usable rather than a novelty.

Skills: `/prototype`, `/frontend-design`, `/ios-taste`, `/ios-animations` (per the map's Notes).

Related: 48 (the role this hangs off — blocking), 33 (the jump primitive, the checkpoint that
stops it being one-way, and "measure before you index"), 19 (the checkpoint stack the ← relies
on), 08 (`DiscussionModal`, the card template), 34 (the selection menu this extends, and the
`body` type-checker ceiling), 41 (the single panel slot and its two-sided guard), 32 (the pass
that mistyped the bibliography, and the place a real repair would live), 39 (a destination gets
judged once something points at it), 42 (the wash under a selection).
