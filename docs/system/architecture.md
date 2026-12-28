# Architecture in three pictures

As of 25 December 2026. The [C4 model](https://c4model.com) names the levels: the system, its
containers, and the parts of one of them.

- **Blue:** built. **Grey:** outside. **Dashed arrow:** planned.
- **In brackets:** the technology.

## 1. The system and what it depends on

![A reader uses Freeloader, which imports books and websites and asks Claude Code](architecture/context.svg)

## 2. The apps and the relay

![The Swift app in use today, the Boox app, the Mac test app, and the AI relay](architecture/containers.svg)

- **The Swift app** is in use and will be retired once the new apps can import its library.
- **The Boox app** reads and keeps books, and converts PDFs itself. It has no notes and no AI yet.
- **The Mac app** is a [test app](mac-test.md) so far. It opens files and remembers the place, but has no library.
- **The relay** runs on Bun. No app uses it yet.

## 3. The shared core

![Three importers feed one book format; MuPDF sits behind the PDF importer](architecture/core.svg)

- **It runs in Bun and in Hermes,** the JavaScript engine of the apps. It uses the functions of neither.
- **PDFs are read by one library, MuPDF.** On the computer that goes through mupdf.js. Hermes has no
  WebAssembly, so each app has a native module instead: [Boox](../../apps/boox/modules/mupdf),
  [Mac](../../apps/mac/modules/pdf-engine). One module for both is
  [a proposal](redesign.md#proposal-one-native-module-instead-of-two).

## Change a picture

Edit [`architecture/draw.py`](architecture/draw.py), then run `python3 docs/system/architecture/draw.py`.
