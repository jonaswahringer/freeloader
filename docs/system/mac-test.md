# Test: Freeloader for Mac in react-native-macos

**Go, with conditions.** The core works in a Mac app built with React Native, all
four test PDFs match in full, and the app feels native where it was tested. The
reading text has to be a native view, though. React Native's own text isn't good
enough for a reader.

Tested on 25 December 2026 on a Mac mini with Apple silicon and macOS 26.6. The app is in
[`apps/mac`](../../apps/mac/README.md). It is a test app, not the finished Mac app.

> **Since the test, the same day:** the repo moved from npm to [Bun](../../packages/README.md#where-bun-runs-and-where-not).
> The app was built and checked again with it: [result](#built-again-with-bun). The rest of this page is as measured with npm.

## Conditions for a go

1. **Native text view.** The reading column stays an `NSTextView`. All decisions about
   style stay in TypeScript.
2. **Native MuPDF.** mupdf.js can't run in Hermes. The C library is built into the app. The Boox
   has its own module; [one for both](redesign.md#proposal-one-native-module-instead-of-two) is proposed.
3. **Two React Native versions in one repo,** until react-native-macos catches up. The
   Mac is on 0.83, the Boox on 0.88.
4. **Decorated reading modes get their own short test first.** Focus stream, bold word
   beginnings and highlights are drawn word by word in the Swift app. They aren't in
   this test, and they are the biggest open risk.
5. **Jonas tries it by hand:** see [below](#for-jonas-to-try).

## What a real textbook showed

Jonas opened a 500-page textbook made with LaTeX in the test app. The window and the
import worked, but the text was badly parsed. The faults were in the shared importer, not in
the Mac app, and the four test PDFs don't contain such pages.

- **Fixed:** running heads and page numbers inside the text, chapters split into
  "Chapter 1" and "Introduction", torn lists, broken accents, words from inside drawings,
  a mixed-up table of contents, and footnotes from another chapter.
- **Fixed since: figures and formulas.** They are drawn as vector pictures, sharp at every text
  size, and formulas follow dark mode. 148 of the book's 149 figures and all 629 formulas that
  stand on lines of their own are there.
- **Fixed since: code listings.** They were torn into single lines without indentation. Now the
  book has 155 listings instead of 1,961 pieces, indented as printed.
- **Slow:** the book, 20 MB, takes about 19 s to open, on every start: 14 s before it had
  pictures. Hermes runs the import three times slower than Bun. A library that keeps the
  imported book would spare it; opening the converted book takes one second.

## What was to be proven

| Point | Result | Evidence |
| --- | --- | --- |
| A PDF opens from Finder | **Proven** by the route Finder uses; the double-click itself is for Jonas | Started through macOS's `open` with the PDF: the window shows it after 1.4 s |
| Reads and writes the library folder, also after a restart | **Partly.** There is no library folder yet | The app reads any file and writes its own data. After a restart the same books are open, at the same line |
| `01-tidewater-literary.pdf` imports in the app, 119 parts match | **Proven** | 119 of 119, and the other three too: 163, 175 and 82 |
| One answer streams from the relay, closing it stops the process | **Proven** with the relay's stand-in for Claude, not with Claude | Answer came in three pieces; the process was gone after cancelling |
| Expo modules work on macOS or have a replacement | **Proven** for what the test needs | [Table](#expo-modules) |
| Mac and Boox build from one repo and share the core | **Partly.** The Boox app was type-checked and its tests pass; its APK was not rebuilt | No package of the Boox app was removed or changed version |
| Swift parts listed with reasons | **Done** | [Table](#native-code) |

In the app every imported book, from PDF, Markdown and HTML, is identical to the one Node makes.

## Does it feel native?

"Works" means with React Native alone. The Swift column comes from its code and its menus, not from a full test by hand.

| Point | Rating | Evidence | Swift app |
| --- | --- | --- | --- |
| **Menu bar** | Works with native code | App, File, Edit, View, Go, Window and Help. Unusable items are grey. macOS added Services, tiling and Emoji by itself | The same, with SwiftUI's menus |
| **Shortcuts** | Works with native code | ⌘O ⌘N ⌘W ⌘F ⌘A ⌘M, ⌘+, ⌘], ⌃⌘F pressed and seen to work. **⌘, is missing:** the test app has no settings | Also has no ⌘, |
| **Context menu** | Works with native code | Look Up, Translate, Search, Copy, Share, Speech | Its own menu for a selection |
| **Windows** | Works with native code | Two and three books at once. On resizing, the first line on screen stays. Full screen and back. Size, place, order and reading position return after a restart | The same, but resizing wasn't compared |
| **Open dialog** | Works with native code | ⌘O shows the system's panel. `expo-document-picker` has no macOS version | Works |
| **Opening by drag** | Works | A file dropped on the start screen or on an open book opens | Works |
| **Text selection and copy** | Works with native code | [Picture](mac-test/selection.jpg). Drag across paragraphs, double-click, triple-click, Shift-click, ⌘A. The copied text is exact | Own selection, word by word; no system selection |
| **Look Up** | Works with native code | In the context menu. The pop-up itself couldn't be photographed: for Jonas | Missing in the text |
| **Find in the chapter** | Works with native code | [Picture](mac-test/find.jpg). The system's find bar; Escape closes it | Own search through the whole book |
| **Scrolling a long chapter** | Works with native code | See [measurements](#measurements). Momentum and bounce come from `NSScrollView`; how it feels is for Jonas | Not comparable: it scrolls in its own way |
| **Dark mode** | Works | [Picture](mac-test/dark.jpg). Follows while the app runs, also in the text | Works |
| **Accent colour** | Works | [Picture](mac-test/accent.jpg), with orange set for one start | Uses its own gold |
| **Text size** | Works | ⌘+ ⌘- ⌘0. macOS has no system-wide text size that every app has to follow, as iOS has | ⌘+ ⌘- |
| **Keyboard focus** | Works in part | The text has the focus at once. A chapter row takes focus and opens with Space. Tab skips the rows, as it skips every ordinary button until "Keyboard navigation" is on in System Settings. Lists in Apple's apps can also be reached without it and use the arrow keys. **That needs a little native code** | Not compared |

### React Native alone, for the text

The test app could also draw the chapter with React Native's own text, to compare. The native
view won, so the other one was removed.

| | Native text view | React Native's text |
| --- | --- | --- |
| Selection | Across the whole chapter | Stops at the end of a paragraph |
| Find in the text | Yes | No |
| Raised footnote numbers | Yes | No |
| Fast scrolling in a long chapter | Always in time | 284 of 414 steps too slow |

## Measurements

Release build. The Swift app was measured as a scratch copy with an empty library
and without Claude. It does far more, so compare only the first rows.

| | Test app | Swift app |
| --- | --- | --- |
| Start, until the window shows | 0.45 to 0.56 s | 0.51 to 0.53 s |
| First start after a build | 0.9 to 2.1 s | 1.05 s |
| Memory, empty window | 24 MB | 27 to 29 MB |
| Size of the app | 35 MB | 15 MB |
| Build from nothing, with `npm ci` | 4 min 26 s, and 3.7 GB of disk space | 34 s, and 0.15 GB |
| Memory with one Markdown book | 31 MB | – |
| Memory with one PDF | 90 to 120 MB | 83 MB |

| Import in the app | Time |
| --- | --- |
| Tidewater, 2.5 MB PDF | 0.7 s; 1.2 s before the hash was native |
| The other test PDFs | 0.3 to 0.8 s |
| README of this repo | 0.01 s |
| A 500-page textbook, 20 MB PDF | **19 s** with its 777 pictures; memory then is 630 MB |
| One chapter of 750 kB | **4.8 s,** in Node 0.3 s |

**Why imports are slow.** Hermes runs JavaScript without a compiler, so parsing is slow. The
SHA-256 hash of a PDF is native by now; in JavaScript it took 6 s for the textbook.

**Scrolling the 750 kB chapter,** as work on the main thread for each of 60 steps a
second. The limit is 16.7 ms.

| Speed | | Usual | Worst | Over the limit |
| --- | --- | --- | --- | --- |
| 3,000 points a second | Native text view | 3.4 ms | 5.1 ms | 0 of 285 |
| | React Native's text | 5.0 ms | 12.2 ms | 0 of 285 |
| 12,000 points a second | Native text view | 4.9 ms | 6.8 ms | 0 of 456 |
| | React Native's text | 19.0 ms | 36.6 ms | 284 of 414 |

The steps were sent by a program, with the screen off. Real frames on a screen weren't measured.

## Native code

| Part | Lines | Why React Native isn't enough | Behind |
| --- | --- | --- | --- |
| `mac-shell`, Swift | 373 | It has no menu bar, no second window, no open dialog, no restoring of windows | `macShell`, `useMenuCommands`, `useOpenFile` |
| `chapter-text`, Swift | 283 | Its text can't be selected across paragraphs, has no find, and is too slow in long chapters | `<ChapterText>` |
| `pdf-engine`, C and Swift | 251 | Hermes can't run mupdf.js | The core's `PdfEngine` port |
| `AppDelegate`, Swift | 53 | Every React Native app needs one | – |

That is **960 lines**, beside 668 lines of TypeScript for the app. The driver
for the checks, 354 lines, isn't part of the app.

### Why mupdf.js doesn't run in the app

Tried with the Hermes that comes with React Native 0.83:

- `WebAssembly` doesn't exist in it. The request, [hermes #429](https://github.com/facebook/hermes/issues/429), is open.
- Its compiler refuses `await` outside a function, which mupdf.js uses.

The app uses the same MuPDF version, 1.28.6, with the same switches, so both read a page alike.
MuPDF is under the AGPL. The license is chosen before a build is shared: see
[open decisions](open-decisions.md#2-license-of-this-repository).

## Versions

Checked on 25 December 2026.

| Package | Newest | Used on the Mac | Source |
| --- | --- | --- | --- |
| react-native-macos | 0.83.2, 11 December 2026 | 0.83.2 | [npm](https://www.npmjs.com/package/react-native-macos) |
| react-native | 0.89.1 | 0.83.10, the only one react-native-macos 0.83.2 accepts | [npm](https://www.npmjs.com/package/react-native) |
| Expo SDK | 58 | 55, the one with React Native 0.83.10 | [Expo's versions](https://docs.expo.dev/versions/latest/) |

- react-native-macos 0.84 to 0.87 exist only as open pull requests: [issue 3098](https://github.com/microsoft/react-native-macos/issues/3098).
- Expo says that of the extra platforms only macOS and tvOS are supported for modules:
  [Expo's page](https://docs.expo.dev/modules/additional-platform-support/). It doesn't list which packages.

### Expo modules

| Module | On macOS |
| --- | --- |
| expo, expo-modules-core, expo-file-system, expo-sqlite, expo-asset, expo-font | Built and ran |
| expo-linking, expo-crypto | Say they support it; not tried |
| expo-constants | Builds, but held up the start for 35 s here: it asks for the computer's network name and waits. **Left out** |
| expo-document-picker | No macOS version. Replaced by our own open dialog |
| expo-secure-store, expo-haptics, expo-localization | No macOS version. The app doesn't need them today |
| expo-clipboard | Not in SDK 55. The native text view copies by itself |

### Workarounds in the build

- Expo 55 and react-native-macos both declare `UIApplication`. A setting in the `Podfile`
  settles it. Expo fixed this in SDK 58.
- Metro has to be told that `react-native` means `react-native-macos` here, and which copy of a
  few Expo packages is the Mac's: `metro.config.js`.
- Load `expo` before `expo-file-system`. Otherwise React Native's own `URL` drops every part
  of a path after the first, and creating a file with `overwrite` can **replace the folder**.
  This happened in a check, in a temporary folder.

### Open bugs that would reach the full app

All in react-native-macos: [text field colours are ignored, #3256](https://github.com/microsoft/react-native-macos/issues/3256),
[lists with clipped rows leave blanks, #3257](https://github.com/microsoft/react-native-macos/issues/3257),
[native animations never finish, #3260](https://github.com/microsoft/react-native-macos/issues/3260),
[no `Modal`, and a crash on resizing, #3155](https://github.com/microsoft/react-native-macos/issues/3155),
[long text fields don't scroll, #2905](https://github.com/microsoft/react-native-macos/issues/2905).
None showed up in the test, which uses no text fields, animations or dialogs. Notes, chat and quiz will.

## Effort for the full Mac app

A rough guess. The unit is this test: about 1,600 lines, one agent working for part of
a day. The Swift app has 31,000 lines, 6,200 of them a word list and 6,100 the import that the
core already replaces.

| Work | Units |
| --- | --- |
| Test of focus stream, bold beginnings and highlights in the native text view | 1 |
| Library: folder, collections, covers, moving the books over | 2 |
| Reading: tables, code, formulas, links, notes at the side, search through the book | 3 |
| Reading modes, once the test has passed | 2 to 3 |
| Chat about a passage and notes, with text fields that feel native | 2 |
| Quiz and repetition | 1 to 2 |
| Settings, keyboard use of lists, VoiceOver, polish by hand | 1 to 2 |
| Updates of react-native-macos and Expo | 1 a year or more |

**12 to 15 units** without the updates. Much of the TypeScript can serve the Boox too.
Playback is left out, because it is parked.

## For Jonas to try

These need hands, eyes or a system setting:

1. Double-click a PDF in Finder after "Open With › Freeloader Test".
2. Fling through a long chapter on the trackpad. Does it feel like Preview?
3. Press on a word with force, or choose Look Up. Does the dictionary show at the word?
4. Turn on Keyboard navigation in System Settings and press Tab. Do the chapters get the focus?
5. Change light and dark, and the accent colour, in System Settings while the app is open.
6. Tile two windows side by side.
7. Compare all of it with Preview or TextEdit.

## Built again with Bun

On 25 December 2026, after the repo had moved from npm to Bun 1.4.2:

- **Same app:** it builds and starts, and opens Tidewater from macOS's `open` in 0.5 s.
- **Same books:** 10 of 10 files come out as on the computer. The four test PDFs match in full.
- **Same versions:** every installed package that the build uses has the version it had with npm.
- **Node is needed for one step,** `pod install`. Xcode's own steps run on Bun.

## How it was checked

`bun run --cwd apps/mac check-import` runs the imports and the relay in the built app.
`apps/mac/device-check/drive.sh` starts the app with a small driver inside, which sends it keys, clicks and
files and draws its window into a picture. It uses no screen recording and no permission, so
blurred areas look plain in the pictures.
