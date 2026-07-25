# Prototype: reading-modes switcher & the first persisted reading preferences

Type: **prototype** (HITL)
Status: **claimed** 2026-07-26 — in progress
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
