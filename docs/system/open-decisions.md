# Open decisions

Two decisions are waiting for Jonas. Nothing built so far depends on either.
Versions were checked on 25 December 2026.

## 1. Which shell for the Mac app

The core and the relay are done and don't care which shell runs them. No spike
has been built.

| | react-native-macos + Expo modules | Electron + react-native-web | iPad app on the Mac |
|---|---|---|---|
| **State today** | `react-native-macos` 0.83.2; React Native itself is at 0.89.1 | Electron 45.8.2 and react-native-web 0.22.0, both current | Comes with an iOS build, which isn't planned |
| **How it feels** | Native controls and menus | A web view with native menus and dialogs | An iPad app in a window |
| **PDF import** | mupdf.js needs WebAssembly. Hermes announced support in 2026, but we found no proof that it is on in a stable React Native release. Otherwise it needs MuPDF's C library behind a Swift module and an adapter for the engine port | The mupdf.js adapter in this repo runs as it is | Same native module as react-native-macos |
| **Markdown, HTML, book format** | Runs as it is | Runs as it is | Runs as it is |
| **Shared with the Boox app** | Screens and core, but two React Native versions in one repo | Core, and screens through react-native-web; Expo native modules need web replacements | Screens and core |
| **What a spike has to settle** | Does mupdf.js run in Hermes? Do the Expo modules we need work? How much Swift is left? Can one repo hold two React Native versions? | Do the reading screens feel right in a web view? Is text selection good enough? | Files, menus and shortcuts, the weak spots of this path |

**A spike passes if** it opens a PDF from Finder, reads and writes the library
folder, has a menu bar with shortcuts, imports `TestPDFs/01-tidewater-literary.pdf`
through the core, and streams one answer from the relay.

**Recommendation:** decide first whether a native feel is a hard requirement.

- If it isn't, take Electron: PDF import and everything else in this repo runs
  there unchanged.
- If it is, spike react-native-macos first, starting with MuPDF,
  because that is the part most likely to fail.

## 2. License of this repository

**Situation.** The repository is public and has no license file. PDF import uses
MuPDF, which is licensed under the AGPL, version 3 or later. MuPDF isn't copied
into the repository; `npm install` fetches it. Only `packages/pdf-mupdf` imports
it, and `packages/fidelity` uses that package to score.

**What it means, as far as we can tell without a lawyer:**

- Building the app for your own devices is fine.
- Giving a built app that contains MuPDF to anyone else means giving them the
  whole app's source under the AGPL.
- Without a license file nobody else may reuse this code. That isn't a breach by
  itself, but it doesn't fit with handing out a build.

| Option | Effect |
|---|---|
| **Leave it as it is** | Fine while the app stays on your own devices |
| **License the repository under the AGPL** | You can share builds. Others can use the code under the same terms |
| **Buy a commercial MuPDF license** | You can share builds under any terms, for a fee |
| **Change the engine** | PDFium has a permissive license. Only the adapter changes, but it has to be written and scored again |

**Recommendation:** leave it until you want to give the app to someone. Then pick
the AGPL, unless you want to keep the source closed. No license file was added.
