# Findings log

*Draft 1, 2026-11-17, at `86bc88f`. See [README](README.md#evidence-levels) for what Live, Checked and Read mean. Nothing here is Live yet.*

Severity reflects harm to the reader. **High** means lost place, lost data, a crash, or a blocked Claude slot. **Medium** means wrong behavior the reader can work around. **Low** means rough edges. Money doesn't count toward severity (decision D-4).

**Parked.** Per decision D-3, reader playback findings stay logged but aren't being worked on: F-01, F-03, F-06, F-09, F-10, B-01, U-01, U-02 and U-05.

## Bugs

| ID | Finding | Area · state / transition | Sev | Evidence | Where |
|---|---|---|---|---|---|
| F-01 | **Keep Reading does nothing at a chapter end.** It sets playing directly instead of going through Play, so the "go to next chapter" branch is skipped. The cursor sits on the last word and stops. | Reader · Check-in → Playing | High | Checked | `Reading/ReadingView.swift:2987-2998` vs `:1122-1140` |
| F-02 | **Stop and Close don't stop the Claude process.** A queued call still starts later, and a running one keeps its slot until it exits or times out. Two Stops block the next Define for up to 90 s. | Claude · WaitingForSlot / Running, no Cancelled | High | Checked | `Claude/ClaudeService.swift:200-215, 286-296` |
| F-03 | **The Layout picker drops the reader at the chapter top.** ⌘⇧F re-lands on the cursor; the picker in the type popover doesn't. | Reader · Page ⇄ Focus stream | High | Read | `Reading/ReadingView.swift:1996` vs `:1539-1547` |
| F-04 | **Deleting a book doesn't stop its wiki build.** The chain keeps calling sonnet and writes the deleted book's folder back to disk. | Lifecycle · Kept → Deleted while Enriching | High | Checked (delete side); Read (chain side) | `Library/LibraryView.swift:1038-1052`, `Claude/WikiGenerator.swift:84, 213-221` |
| F-05 | **Opening a second preview deletes the first, and Back lands on the deleted book.** A crash is likely. | Lifecycle · Preview → Discarded | High | Read | `Library/LibraryView.swift:1121, 1169`, `Reading/PreviewShelfButton.swift:136` |
| F-06 | **After most pauses, scrolling no longer moves the reading position.** Holds, selection, search and jumps leave the centering flag on. The saved position doesn't follow the reader until they press Play again. | Reader · Idle + scroll settles | High | Read | `Reading/ReadingView.swift:964, 1320-1325` |
| F-07 | **The quiz budget leaks.** A set counts only after it decodes cleanly. Closing mid-generation, failures and malformed sets are free, so retries can call sonnet with no limit. | Retention · Quiz generating | High | Checked | `Retention/QuizController.swift:186-200` |
| F-08 | **Structure rewrites don't reach what's on screen.** Build, layout and search caches are keyed by chapter id, not content. | Import ↔ Reader · after refine | Medium | Read | `Reading/ChapterBuilder.swift:735`, `Reading/ColumnLayout.swift:943`, `Import/StructurePass.swift:681` |
| F-09 | **A stuck landing blocks checkpoints and scroll adoption for the rest of the session.** There are five separate "pending jump" optionals; one sticks if the chapter changes before its layout arrives. | Reader · Landing | Medium | Read | `Reading/ReadingView.swift:375-442, 618, 1325` |
| F-10 | **Tick race.** A scrub during the tick's sleep makes the old word's hold, and possibly a check-in for the wrong section, fire on the new cursor. | Reader · Playing tick | Medium | Read | `Reading/ReadingView.swift:1046-1065` |
| F-11 | **Toolbar stays live behind modal cards.** Find takes focus from a note or answer field; the Chapters menu can switch chapter under an open check-in. | Reader · Overlays | Medium | Read | `Reading/ReadingView.swift:3036, 3263` |
| F-12 | **Resizing piles up full-chapter layout passes.** No in-flight dedupe; the detached task ignores cancellation. | Reader · Layout | Medium | Read | `Reading/ColumnLayout.swift:959` |
| F-13 | **Failed wiki chapters retry on every launch, forever.** Each costs two sonnet calls. | Lifecycle · PartlyEnriched → Enriching | Medium | Read | `Claude/WikiGenerator.swift:163, 196` |
| F-14 | **Empty threads pile up.** A thread is saved before its first answer; reopening one silently pays for the opening question again. | Discussion · Opening | Medium | Read | `Reading/ReadingView.swift:2242` |
| F-15 | **The stale-session fallback fires on any process failure** (doubling cost) and misses real lost sessions reported as JSON errors. The fresh call carries none of the earlier conversation. | Discussion · Thinking | Medium | Read | `Discussion/DiscussionController.swift:120` |
| F-16 | **Logged-out users are offered Claude features.** Gates check only that the binary exists, so a check-in answer is written and then fails. Define/Explain is never gated. | Claude · Unavailable | Medium | Read | `Reading/ReadingView.swift:2942`, `Reading/ColumnView.swift:203` |
| F-17 | **Preview vs final save race on close.** Discard and the last position save both run on disappear, in no set order. | Lifecycle · Preview → Discarded | Medium | Read | `Reading/PreviewShelfButton.swift:136`, `Reading/ReadingView.swift:606` |
| F-18 | **A folder of PDFs fails as "no Markdown files".** Any folder is treated as Markdown. | Import · format choice | Medium | Read | `Import/MarkdownImporter.swift:37-38` |
| F-19 | **Cancel during typesetting leaves the book on the shelf**, though the card still says Cancel. | Import · Preparing after save | Medium | Read | `Import/BookPreparer.swift:381-398` |
| F-20 | **No duplicate check for PDF or Markdown.** Re-importing a large PDF does the full extraction again, adds a second book and starts a second wiki build. | Import · Saving | Medium | Read | `Import/StructuredBookPersistence.swift:18` |
| F-21 | **The record panel label says "Most recent 300" but shows the first 300 by book order.** | Discussion · Record panel | Low | Read | `Discussion/DiscussionSidebar.swift:57, 125` |
| F-22 | **Claude features spend money on unkept previews** (check-ins, Define), against the stated preview policy. | Lifecycle · Preview | Low | Read | `Reading/ReadingView.swift:2939` vs `:3063` |

## Parsing

P-01 to P-12 live in [import-pipeline.md §7](import-pipeline.md#7-parsing-findings). The top three:

- **P-01 (High, Checked):** the repeated-text furniture rule deletes real short lines such as `}`, "Tip" and equation numbers.
- **P-02 (High, Read):** HTML nested lists lose their outer items.
- **P-11 (Medium, Data):** re-imports rebuild the wiki; about 26% of wiki calls were rebuilds.

## Bottlenecks

| ID | Finding | When the reader feels it | Evidence | Where |
|---|---|---|---|---|
| B-01 | Whole reader body re-evaluates on every word tick: chapters re-sorted several times, every note walked, menu actions rebuilt | While playing | Read | `Reading/ReadingView.swift:511, 569, 1567, 2341` |
| B-02 | Page vs focus-stream inference scans every block of the book on the main thread at each reader init, and the result is never saved | Opening a book | Read | `Reading/ReadingView.swift:483`, `Reading/PresentationModeInference.swift:23` |
| B-03 | Saving a parsed book runs entirely on main and isn't measured; the "saving" stage timer starts after it ends | End of import | Read | `Import/BookPreparer.swift:277` |
| B-04 | Library-wide scans (wiki work-set, structure, subjects) run on main whenever the book count changes | After every import or delete | Read | `Library/LibraryView.swift:195-217` |
| B-05 | Every Claude call starts the CLI cold and waits for the full reply; no streaming | Every Define, every grade | Checked | `Claude/ClaudeService.swift:245-260` |
| B-06 | One serial wiki chain for the whole library; a new book waits behind every older backlog | After importing | Read | `Claude/WikiGenerator.swift:84` |

## UX friction

| ID | Finding | Evidence |
|---|---|---|
| U-01 | Resuming is inconsistent: only a check-in offers Keep Reading; Define, notes and search leave the reader paused with no prompt | Read |
| U-02 | Pausing is inconsistent: panels pause, popovers and Copy don't | Read |
| U-03 | Focus stream quietly drops selection, notes, Define and search highlights; the ↑/↓ chevrons stay enabled and do nothing | Read |
| U-04 | Dead controls in the type popover: Emphasis is enabled under Technical, which forces plain text; the size slider doesn't show the rendered size | Read |
| U-05 | Mixed shortcuts: bare ←/→/Space on the page, ⌘⌥←/→ and ⌘P in the menu, `-`/`=` for pace, ⌘+/− for size | Read |
| U-06 | Gestures with no visible hint: double-click to select, ⌘-click links, tap a heading to ignite it | Read |
| U-07 | It's easy to lose your saved place: clicking the resume card's backdrop counts as declining, and opening another chapter then overwrites the saved place | Read |
| U-08 | There's no sign of progress while Claude thinks: dots, then a seconds counter after 8 s | Read |
| U-09 | The wiki has no "ready" moment and a failed build says "a restart will retry" with no retry button | Read |
| U-10 | Three overlapping list surfaces: Notes popover, Record panel (macOS), History popover (iPad). Notes are missing from the Record panel | Read |
| U-11 | The Chrome handoff leaves a dead `freeloader://` tab and fails on index pages ("Open a single article") | Read |
| U-12 | Collections can't be renamed or dragged; link import and New Collection have no menu command or empty-shelf button | Read |

## Already known

`REPORT_3107.md` (31 July) lists four UI bugs found live, including clipped long code lines and an `Aa` popover that opens off-screen. They aren't repeated here until we confirm whether they're still open.
