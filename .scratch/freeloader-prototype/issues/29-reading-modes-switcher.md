# Prototype: reading-modes switcher & the first persisted reading preferences

Type: **prototype** (HITL)
Status: **closed** 2026-07-26 — done pending taste pass
Blocked by: 25

## Question

Emphasis is the app's most opinionated design decision and there is currently **no way to
turn it off**. The user wants a mode switcher — decided at charting as **three-way**:

- **Plain** — serif page, no bolding at all. The control condition, and the honest answer
  for a reader who finds emphasis noisy.
- **Classic** — today's uniform prefix bolding (`Bionic.prefixCount`,
  `ChapterBuilder.swift:22-32`), preserved deliberately as the thing the new work is
  measured against.
- **Meaning** — ticket 25's frequency-weighted emphasis, and
  [ticket 26](26-phrase-level-salience.md)'s phrase-level salience when it lands.

Its second job is to be the **A/B rig for judging tickets 25 and 26**. Nobody can say
whether meaning-weighted emphasis is better by looking at one build; flipping the same
paragraph between three modes settles it in seconds. That's a reason to land this close
behind ticket 25.

### What to decide

1. **Where does the control live?** The reading toolbar already has a WPM popover
   (`ReadingView.swift:1047`) and an "Aa" popover (`:1140`). A segmented control inside "Aa"
   is the low-ceremony option and groups it with the other typography setting; its own
   toolbar item is more discoverable but adds chrome to a surface that has stayed
   deliberately quiet.
2. **This is the app's first real preference, and there is no place to put it.** Grep-confirmed:
   **no `@AppStorage` anywhere in the app**, no `Settings` scene in `FreeloaderApp.swift`, no
   settings screen. The only persisted user choice is `ReadingPosition.wordsPerMinute`
   (`Models/Models.swift:103-118`), tucked into a per-book model. So decide the store:
   `@AppStorage`, a SwiftData preferences entity, or extending `ReadingPosition`. And decide
   **global vs per-book** — WPM is per-book today, and emphasis mode plausibly should be too
   (a dense textbook and a novel may want different answers), but a global default with a
   per-book override is more machinery than a prototype needs.
3. **Fold in the font-size bug while you're here.** `fontSize` is `@State ... = 25`
   (`ReadingView.swift:177`) and resets on every open — the same missing store. Ticket 27
   also needs it persisted to pre-warm the right layout, so whichever ticket lands first
   should own it; say explicitly in the resolution which one did.
4. **Scope check: does this create a Settings scene?** There's a latent argument for one —
   `ClaudeService`'s error string tells the user to "set its path in Settings"
   (`Claude/ClaudeService.swift:33`) and `ClaudeBinaryPath` (`:91`) has no UI at all. That's
   a real gap, but it is *not* this ticket unless it's nearly free; note it as fog otherwise.

### The technical constraint that shapes the feel

A mode flip is **not** cheap, and pretending otherwise will produce a janky control. Bold
length changes glyph widths, so both the bionic build and the CoreText measurement have to
redo:

- `ChapterBuilder`'s cache keys on `(chapterID, fontSize, dark)`
  (`ChapterBuilder.swift:224-228`) — mode becomes a fourth key component, tripling the
  distinct entries against an LRU of 24 (`:233`).
- `ChapterLayoutEngine` keys on `(chapterID, ColumnLayoutSpec)` with an LRU of **6**
  (`ColumnLayout.swift:442`) and re-measures every word through `boldPrefixEnd`
  (`ColumnLayout.swift:527`).

So a flip costs the same as a font-size change — the lag ticket 12 was filed about. Decide
whether that's acceptable (it's a rare, deliberate action), whether the other modes get
pre-warmed in the background, or whether the flip animates in a way that covers the rebuild.
The cursor position, scroll position and any active selection **must** survive it; landing
back at the top of the chapter would make the control unusable as an A/B rig.

Also coordinate with [ticket 27](27-prepare-first-chapter.md): the import-time pre-warm must
warm the reader's *current* mode, not a hardcoded one.

### Acceptance

The user flips between the three modes on the same paragraph, decides which one they
actually want to read in, and the app remembers it. A concrete secondary outcome: a verdict
on ticket 25 that isn't guesswork.

---

## Resolution (2026-07-26, commit 907540d) — done pending taste pass

Three-way switcher built and persisted. The A/B rig exists; the verdict on tickets 25/26
is now the human's to give.

### The decisions

1. **Where the control lives: inside the "Aa" popover**, as a second group below Text Size,
   separated by a divider — the ticket's own low-ceremony option. It *is* a typography
   setting, and the reading surface has stayed deliberately quiet; a fourth floating
   control would be the loudest thing on a page whose whole design is restraint. Each mode
   carries a one-line description under the picker (`ReadingMode.help`), and the caption
   row reserves its height so flipping modes doesn't resize the popover under the pointer
   mid-comparison — which would make the rig annoying exactly when it is being used.
2. **Store: `ReadingPosition.readingMode`, per book.** Not `@AppStorage` (unprecedented
   here) and not `UserDefaults` — `ReadingViewportMemory`'s own doc comment already draws
   the line this repo uses: UserDefaults is for *cache hints* that nothing shows and
   nobody sets, `ReadingPosition` is for per-book preferences the reader chooses, next to
   `wordsPerMinute` and `fontSize`. Per-book also happens to be right for the rig: mode
   comparison is only meaningful within one book's prose. Stored as the raw string so an
   unrecognised future value degrades to the default instead of failing to decode.
   A global default with per-book override stays fog — nobody has yet wanted a second
   book to disagree.
3. **The font-size bug was ticket 27's**, as the ticket allowed for — `fontSize` already
   lives on `ReadingPosition` and is seeded in `ReadingView.init`. This ticket added
   `readingMode` alongside it, following that path hop for hop rather than inventing one.
4. **No Settings scene.** Not nearly free, and nothing here needed it. `ClaudeBinaryPath`
   having no UI stays fog, where the map already records it.

### The flip cost, which turned out to be the easy part

The ticket predicted a mode flip would cost a full rebuild and re-measure. It does — and
it did not need any special handling, because **mode enters `ColumnLayoutSpec`**, which
means a flip is byte-for-byte the same event as a font-size change: `layoutSpec` changes →
`pipelineRequest` changes → `runPipeline` rebuilds and re-lays out → `present(column)`
restores the cursor. Cursor, scroll offset and selection survive a flip for free, via the
machinery tickets 13/14/16 already built for resizing. No new animation, no covering
transition, nothing pre-warmed speculatively.

That `ColumnLayoutSpec` placement is load-bearing rather than tidy. `ChapterLayoutEngine`
keys on `(chapterID, spec)`, and a chapter id says nothing about emphasis — so had mode
lived beside the spec instead of inside it, a Meaning build would have been handed the
widths measured for Classic, and every glyph after the first bold run would sit wrong.
Same reasoning put mode into `ChapterBuilder.Key`.

**LRU capacities deliberately unchanged.** Mode makes both key spaces nominally 3× larger,
but the A/B case costs 3 entries at one size against a build cache of 24 and a layout
cache of 6. Only sweeping the type slider *within* each mode would thrash, and that is not
a thing anyone does; raising the capacity would trade real memory (a built chapter is an
AttributedString over tens of thousands of words) against a case that does not occur.

### Two things that fell out rather than being built

- **Plain was nearly free, because of ticket 26.** Since the measurer now consumes the
  settled bold split instead of re-deriving it, zeroing that split *is* the entire
  implementation — nothing downstream can put a bold run back. The refactor 26 did for
  correctness paid for a feature.
- **One real bug it exposed:** with no bold head, the tail's faded ink (which exists only
  to contrast *with* an anchor) had nothing to contrast against, so Plain rendered the
  whole page at 62% ink — dim, not neutral. The tail now takes full ink whenever there is
  no anchor, which also fixes wordless tokens in the other two modes.

### Removed: `EmphasisTunables.meaningWeighted`

It was ticket 25's stand-in for this switcher and is now a second switch for the same
thing. Left in place it would have been a trap: setting it false would make the mode
picker silently lie, showing "Meaning" while rendering Classic. One switch.

### Verification

- macOS build green; all three modes exercised through the real code path (all 35 app
  sources compiled into a CLI driver). The same word gets **0 / 6 / 8** bold characters
  across Plain / Classic / Meaning — which is the concrete demonstration that mode had to
  enter the cache keys, not a stylistic claim.
- **SwiftData migration verified live against the user's real store** (backed up to
  `/tmp/store-backup/` first): `ZREADINGMODE VARCHAR` added, 2 books / 474 sections / 22
  chapters intact, existing positions preserved with NULL → `ReadingMode.fallback`, no
  `fatalError` on load. Launched behind the `ClaudeBinaryPath` quota guard, removed after.
- **Not verified visually** — an agent cannot screenshot this app. Whether the segmented
  control sits well in the popover, and which mode the reader actually wants, is the
  acceptance test.

### What this unblocks

The map has carried "done pending taste pass" on tickets 25 and 26 with no way to judge
them side by side. That is now one popover away, on the same paragraph, with position
preserved across the flip.
