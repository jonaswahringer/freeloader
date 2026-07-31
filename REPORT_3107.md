# App verification report — 31 July 2026

## Outcome

The live macOS pass is now complete enough to confirm four UI bugs and one search gap. The three Tidewater apparatus fixes work in the running app.

The current uncommitted tree builds successfully. I tested the debug build at `build/ui-verify/Build/Products/Debug/Freeloader.app` with newly imported copies of Tidewater and The Kitchen Sink. Existing library copies were not used to judge importer changes because they keep their old saved structure.

## Confirmed bugs

### 1. Long code lines are clipped

**Severity: High**

In the newly imported Kitchen Sink fixture, open **Chapter Three: Code, Tables and Numbers** and scroll to **Listing 3.2**. At the normal 960 px window width, the longest Python line runs past the right edge of its panel. The reader clips the rest of the line and offers no wrapping or horizontal scrolling.

The chapter introduction says that the whole listing shrinks until its widest line fits the measure. The rendered listing does not meet that promise. Part of the code cannot be read.

A long monospace line in **Chapter One: Type Specimens** has the same problem. Listing 3.2 becomes readable in a roughly 1365 px-wide window, so this is a responsive threshold failure rather than damaged source text.

**Expected:** Every code line remains readable through fitting, wrapping, or horizontal scrolling.

**Actual:** The right side of long lines is cut off.

### 2. The appearance popover opens outside the visible window

**Severity: Medium**

Open a book and press the round `Aa` button at the bottom-right. The button changes state, and the accessibility tree contains the text-size slider and emphasis choices, but no popover appears on screen.

The Notes popover, opened from the top toolbar, appears normally. This comparison rules out a general screenshot or popover problem. The `Aa` popover is anchored too close to the lower-right window edge and appears outside the visible area.

**Expected:** The appearance controls open above or beside the `Aa` button.

**Actual:** Sighted users cannot see or use the controls.

### 3. The library theme changes without user input

**Severity: Medium**

The library first appeared in a light theme. Opening the dark reader and returning to the library changed the whole library to dark. Completing a later PDF import changed it back to light. I did not use a theme control during either transition.

**Expected:** The library keeps a stable appearance unless the user or system changes it.

**Actual:** Reader and import navigation can change the library theme abruptly.

### 4. Printed chapter numbers disagree with the status counter

**Severity: Low**

The Tidewater page heading says **Chapter One: The Line at Kell’s Wharf**, while the status control says **Ch 2 of 6**. The same pattern appears in The Kitchen Sink: **Chapter One: Type Specimens** is **Ch 2 of 5**.

The chapter menu explains the arithmetic: the counter includes Front Matter as chapter 1. The wording still reads as a contradiction because the printed book and the app use different numbering systems on the same screen.

**Expected:** Use a neutral position such as `Section 2 of 6`, or exclude Front Matter from the chapter count.

**Actual:** “Chapter One” and “Ch 2” appear together.

## Search gap

Searching Tidewater for `A NOTE ON SOURCES` returns **No matches**, although that label is visible in the reader. Searching for text inside the callout finds and opens the correct block. Whole-book search also finds normal chapter titles.

This suggests that callout labels are not included in the search index. The content is reachable, but readers cannot find it by its visible heading.

## Tidewater apparatus verification

All three reported defects pass in the running app after re-import:

- `A NOTE ON SOURCES` stays attached to its bordered callout and no longer enters the body paragraph.
- `fourteen inches.²` uses a real superscript reference. The note appears below a short rule in smaller, quieter type, with `²` in the gutter.
- `PLATE I.` appears as an amber kicker directly above its smaller legend. It no longer looks like a generic bordered card.

Search navigation successfully opened the callout, plate legend, and surrounding footnote text. The reader retained its position when moving between search results and closing the search panel.

## Other checks

| Area | Result |
| --- | --- |
| Current macOS build | Passed |
| Native PDF import | Passed |
| Tidewater extraction and apparatus | Passed after re-import |
| Chapter menu and direct chapter changes | Passed, with numbering inconsistency |
| Whole-book search | Passed for titles and body text; callout labels are missing |
| Search-result navigation | Passed |
| Resume prompt | Passed |
| Start and pause reading pace | Passed |
| Notes empty state | Passed |
| Text-size control | Changes the text size through accessibility, but its popover is not visible |
| Kitchen Sink code blocks | Short blocks pass; long lines are clipped |
| Old Kitchen Sink contents page | Not counted as a bug because it used stale imported structure |
| Ferrite glossary and code styling | Passed a spot check on the existing copy |
| Thermal Drift | Resume, references, and pacing passed on the existing import; no fresh import |
| Wide-window layout | Code line becomes readable at roughly 1365 px; normal-width clipping remains |
| Narrow-window drag | Automation could not reliably set an exact width |
| iPad layout | Not built because the required iOS simulator platform is missing |

## Collections and HTML import follow-up

The shelf now supports recursive collections. Books are leaves; collections can contain
books or other collections. Users can create a root collection or subcollection, move items
through path-labelled menus, return them to the root, and navigate with breadcrumbs and a
directional zoom transition. The model rejects moves that would create a cycle. Deleting a
collection preserves its contents by moving them to the parent or root.

HTML import is also wired end to end for static book sites. The AOSA mapping is now:

- `AOSA` is a library collection.
- Each volume is a shelf book.
- Each linked article is a chapter.
- Each article `<h2>` is a reading section.

The deterministic AOSA fixture passed its parser and persistence probe. It covers buy links,
duplicate author links, fragments, off-site links, direct article import, nested quote markup,
and every supported content block. In the running app, importing from a local HTTP fixture
inside `SWE` created `SWE / AOSA / AOSA Volume 2`. The volume opened and correctly rendered
its title, section heading, prose, quote, bullet and numbered lists, code panel, figure
caption, and flattened table.

A read-only crawl of the current public AOSA site also passed. It parsed four volume books
with 27, 26, 13, and 23 chapters. The last count is useful evidence that the importer follows
the live table rather than a hard-coded snapshot: the earlier ticket research had found only
one same-host chapter for *500 Lines or Less*.

The live pass found one placement defect: an import started inside `SWE` initially created
`AOSA` at the library root. This is fixed. Import jobs now remember the collection where they
started, including PDF and Markdown imports that finish after the user navigates elsewhere.

The existing on-disk library opened with the new collection schema and did not fall back to
temporary storage. A fresh rebuild and repeat verification also passed on 2026-07-31 at
`build/rebuild-verify/Build/Products/Debug/Freeloader.app`. The Markdown, HTML, and collection
probes were recompiled from the same source before they passed.

The verification left test data on the shelf: a `SWE` collection, a nested two-volume AOSA
fixture, and an earlier root AOSA fixture from the placement-bug reproduction.

## Release note

The apparatus changes remain uncommitted. Books already in the library must be re-imported to show the new block structure. The apparatus work itself is visually sound on macOS, but the clipped code, invisible appearance controls, and unstable library theme should be fixed before release.
