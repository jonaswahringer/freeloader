# Open decisions

The shell for the Mac app is decided. MuPDF stays for now, and the license is decided
before a build is shared.
Versions were checked on 25 December 2026.

## 1. Shell for the Mac app: decided on 25 December 2026

**Decision: React Native / Expo on every platform, with react-native-macos on
the Mac.** The Mac app has to feel native. It need not be written in Swift, but
parts of it may be where the native feel needs them.

Electron is out. So is running an iPad app on the Mac.

### The first test: go, with conditions

A [test app](../../apps/mac/README.md) was built on 25 December 2026. The
[report](mac-test.md) has the evidence. In short:

- **PDF import works** through MuPDF's C library in a native module. All four test PDFs match
  in full. mupdf.js can't run in Hermes, which has no WebAssembly.
- **The reading text needs a native text view.** React Native's own stops a selection at the end
  of a paragraph and is too slow in long chapters.
- **The repo carries two React Native versions,** 0.83 for the Mac and 0.88 for the Boox. Bun
  installs them side by side.
- **Still open:** focus stream and the other decorated reading modes weren't tried, and some
  points need [Jonas's hands](mac-test.md#for-jonas-to-try).

### What the first test had to prove

The results are in the [report](mac-test.md#what-was-to-be-proven).

**It works**

1. A PDF opens from Finder, by double-click and by "Open With".
2. The app reads and writes the library folder, also after a restart.
3. `TestPDFs/01-tidewater-literary.pdf` imports through the core in the app, and
   all 119 parts match the expected output.
4. One answer streams from the relay. Closing it stops the process.
5. The Expo modules we need work on macOS, or each has a named replacement.
6. The Mac and Boox apps build from one repo and share the core.
7. The Swift parts are listed, with the reason for each.

**It feels native**

These checks are a proposal. Every one has to pass, compared side by side with a
Mac app from Apple such as Preview or TextEdit.

| Area | Passes if |
|---|---|
| **Menus** | The real menu bar has App, File, Edit, View, Window and Help. Items that can't be used are greyed out. A right-click on text opens a native context menu |
| **Shortcuts** | ⌘O, ⌘W, ⌘Q, ⌘C, ⌘A, ⌘F, ⌘M and ⌘, do what they do elsewhere, and the menus show them. Tab moves the focus, and Escape closes cards |
| **Windows** | Two books can be open in two windows. Resizing reflows the text without blank areas. Full screen and tiling work. Size and position return after a restart |
| **Text selection** | Dragging selects across paragraphs. Double-click selects a word, triple-click a paragraph, and Shift-click extends. The system highlight colour is used. Copy gives the exact text. Look Up works. The selection gives the core the right block id and offset |
| **Trackpad scrolling** | A long chapter scrolls with the system's momentum and bounce, follows the user's scroll direction, and shows no blank areas or visible stutter in a fast fling |
| **Dark mode** | The app follows the system setting while it runs, without a restart. Text, menus, cards and selection all stay readable |

If a check fails in React Native, a native Swift part for it is allowed. The test
fails if PDF import doesn't work, or if a check still fails with a Swift part.

## 2. License of this repository

**Decision on 25 December 2026: keep MuPDF for now, and choose the license before sharing a build.**
Sharing means giving a built app to anyone else, also for free: sending the APK, a test program or
a store. Until then no license file is added.

**Situation.** The repository is public and has no license file. PDF import uses
MuPDF, which is licensed under the AGPL, version 3 or later. MuPDF isn't copied
into the repository; it is downloaded when building. Three places use it: `packages/pdf-mupdf`
on the computer, `apps/boox/modules/mupdf` and `apps/mac/modules/pdf-engine`. So **the APK for
the Boox and the Mac test app contain MuPDF**.

**What it means, as far as we can tell without a lawyer:**

- Building the app for your own devices is fine.
- Giving a built app that contains MuPDF to anyone else means giving them the
  whole app's source under the AGPL. Naming MuPDF isn't enough.
- Selling the app is allowed, but buyers get the source too and may pass it on.
- An online service that uses MuPDF: Artifex, who make it, ask for the
  [whole app's source](https://artifex.com/licensing) there as well.
- Outside contributions need an agreement first, if a closed version is to stay possible.
- Without a license file nobody else may reuse this code. That isn't a breach by
  itself, but it doesn't fit with handing out a build.

| Option | Effect |
|---|---|
| **Leave it as it is** (chosen for now) | Fine while the app stays on your own devices |
| **License the repository under the AGPL** | You can share builds. Others can use the code under the same terms |
| **Buy a commercial MuPDF license** | You can share builds under any terms, for a fee. Artifex publishes no prices |
| **Change the engine** | PDFium has a permissive license, so a closed app is possible. Only the adapters change, but they have to be written and scored again |

**When a build is to be shared:** pick the AGPL if the app may be open source. If it should stay
closed, ask Artifex for a price and compare it with the work of changing to PDFium.
