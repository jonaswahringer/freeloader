# Prototype: copy the selection — ⌘C and a Copy action

Type: prototype (HITL)
Status: **closed** 2026-07-26 — done pending taste pass
Blocked by: —

## Question

You can select words in the reading column — drag on macOS, long-press-drag on iPad — and
the app will Define them, Explain them, or hang a Note off them. It will not give them to
you. `⌘C` does nothing: there is no `NSPasteboard`/`UIPasteboard` call anywhere in the
project, no `.textSelection(.enabled)`, no `.copyable`, and `FreeloaderApp` declares no
`.commands`, so the standard Edit ▸ Copy item has nothing in the responder chain to talk
to. Every one of the three things the app *can* do with a selection sends it to Claude or
into our own store; nothing lets the reader take a sentence out of the app.

The user reported this as broken behaviour, not a wish (2026-07-26): "when selecting
word(s) / sentences, the ⌘C keystroke does not work. It's important that it does."

Asked for:

1. **⌘C works** on a live selection.
2. **A Copy action in the selection menu**, beside Define / Explain / Note.

## What has to be decided

1. **Where ⌘C is bound.** Ticket 33 bound ⌘F to a hidden zero-size `Button` because this
   app has no menu bar — and left "a real macOS menu bar" as fog on the map. ⌘C is
   different from ⌘F: the system Edit menu *already claims it*, disabled. Whether the fix
   is another hidden button or the app's first `.commands` block is the ticket's real fork,
   and it decides how discoverable every other shortcut in the app becomes.
2. **What string lands on the pasteboard.** The reading column is not text — it is
   individually positioned words. `LayoutWord.plain` per word joined by spaces is what
   Define and Note already do, but the column has been through hyphenation repair, furniture
   stripping, synthetic zero-width heading words (ticket 17), list markers, box labels and
   verbatim code lines (ticket 20). What the reader gets when a selection crosses those is
   undecided, and a paste is verbatim in a way a Define prompt never is.
3. **What the reader sees when it works.** A copy that leaves no trace is indistinguishable
   from the ⌘C that is broken today.
4. **Whether the selection survives** the copy, and whether the menu stays up.

## Answer

Shape set by the user (2026-07-26): *"it's very similar to ticket 33"* — a keystroke and a
button that do the same thing, the way ⌘F and the toolbar magnifying glass do. So ⌘C is
bound locally like every other shortcut here, a fourth **Copy** item joins the selection
menu, and the menu bar stays unbuilt.

### 1. ⌘C reaches us — tested, not assumed

The ticket's stated fork was a coin-flip on a fact, so it was **measured with a throwaway
probe app** rather than reasoned about: a minimal SwiftUI macOS app, no `.commands`, one
zero-size `Button` with `.keyboardShortcut("c", .command)`.

- The probe's Edit menu was enumerated: **Copy is present and `enabled: false`** — exactly
  our situation, confirmed rather than assumed.
- ⌘C posted at the probe **fired the local button**, and so did ⌘J (an unclaimed key) as a
  control. A disabled menu item declines the key equivalent and lets it fall through.

So the hidden-button pattern is correct for ⌘C, and the map's menu-bar fog stays a
*discoverability* question, not a correctness one. The code comment records the fallback if
that ever changes (a `.commands` block replacing `CommandGroup(.pasteboard)`).

**The harness lesson is the part worth carrying.** The first two probe runs both said NOT
FIRED and nearly closed this ticket as "impossible without a menu bar" — both were lies.
`osascript … set frontmost to true` silently failed and `tell application … to activate`
did not stick, so the keystrokes went to the terminal and then to Brave. Verifying
frontmost *before* sending revealed it. The reliable tool is `CGEvent.postToPid(pid)`,
which delivers to one process without stealing focus, without depending on activation, and
without firing stray ⌘-keys into whatever the user happens to have open. **A failed
keystroke test is far more likely to be a misaddressed keystroke than a real finding.**

### 2. Clean prose, and a pre-existing bug it exposed

`ChapterLayout.passageText(in:)` (new `Freeloader/Reading/SelectionText.swift`) is now the
single answer to "what does this selection say", replacing the
`words.map(\.plain).joined(separator: " ")` one-liner **duplicated** in Define/Explain and
in Note. Separator rules: a `.paragraphEnd`/`.sectionEnd`/`.chapterEnd` on the earlier word
gives `\n\n`, a `.code` word on either side gives `\n` (a code word is a whole verbatim
line, not a word in a sentence), otherwise a space. Paragraphing is read off the pacing
engine's already-resolved boundary rather than a second classifier that could disagree with
the cursor.

Dropping synthetic heading words fixed a **bug that pre-dates this ticket**: ticket 17's
zero-width heading stops carry `plain: ""`, so the old join emitted a **stray double space**
for every heading a selection spanned — Define and Note have both been sending that to
Claude and into note excerpts. Nobody would have noticed it in a prompt; a paste makes it
visible, which is how a copy feature earns its keep beyond the pasteboard.

Verified with 7 assertions compiled against the **real** `LayoutWord`/`ChapterLayout` types
(plain sentence, heading dropped, paragraph break, code lines, sentence-end-is-a-space,
out-of-range clamp, heading-only → empty) — all pass.

### 3. The acknowledgement lives on the button, not beside it

The user asked for "a brief 'Copied' caption". Built as the Copy item **morphing in place**
(`doc.on.doc` → `checkmark`, "Copy" → "Copied", 1.1s) rather than as a new floating element,
because the menu is guaranteed to be on screen whenever a copy can happen: a settled
selection with no modal open is exactly the condition that shows the menu *and* the
condition that arms ⌘C. So the keystroke path gets the same acknowledgement the button path
does, with no second surface on a page designed around restraint. The wider "Copied" label
is reserved in a `ZStack`, so acknowledging never resizes the capsule under the cursor.

### 4. Copy is the one selection action that does not consume the selection

Define/Explain open a modal and clear the selection; Note hides the menu. Copy leaves the
wash lit, the menu up and playback untouched — it does not take the reader off the page,
and having just copied a sentence is a common moment to also want to Note it. Copy sits
**last** in the menu: the first three send the passage somewhere, copy takes it out of the
app. It is also the one item not gated on `book != nil` — the sample chapter's prose is
selectable and copying it needs nowhere to persist.

### Incidental

- `body` was already at the type-checker's limit: a second `.background { }` tipped it into
  *"unable to type-check this expression in reasonable time"*. Both hidden-binding planes
  now live in one `hiddenShortcuts` view. Worth knowing before the next feature adds a
  modifier to this body.
- The menu's edge clamp (`ColumnView.menuPosition`) grew by roughly one item, 128→174 /
  95→134.
- iPad gets the button only — there is no ⌘C on a touch keyboard, the same reason ticket 33
  put Find in the toolbar.

### Verification

macOS `xcodebuild` **BUILD SUCCEEDED**; the staged tree (HEAD + only this ticket's hunks,
isolated from a concurrent session's in-flight edits to the same file) typechecks clean on
its own. **Not seen running by an agent** — no screenshots on this Mac, and driving a real
drag-selection was out of reach — so the taste pass is the acceptance test: select a
sentence, press ⌘C, paste it somewhere.
