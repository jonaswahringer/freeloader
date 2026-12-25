# Freeloader for the Boox

An Android reader for e-ink: pages without animation, turned by tap or page button.
It opens books in [format v1](../../docs/book-format-v1.md), Markdown and HTML, and
goes back to the same words after a restart or a change of text size. There are no AI features yet.

- **Install it:** [INSTALL.md](INSTALL.md)
- **The device and Onyx's rules:** [docs/system/boox-go-7.md](../../docs/system/boox-go-7.md)

## How it is put together

```
packages/core      book format and import
packages/reader    what goes on which page, and where the reader is   ← tested in Node
apps/boox/src      draws pages, stores books                          ← React Native
apps/boox/modules  page-keys: passes on the device's buttons          ← Kotlin
```

1. `chapterPieces` cuts a chapter into pieces: titles, paragraphs, list entries, code lines.
2. `ChapterMeasurer` sets them off screen and reports where Android breaks the lines.
3. `paginate` fills pages with those lines. `PageView` draws one page.
4. The next and previous chapters are laid out ahead.

**The position** is a block and an offset in its text, never a page number. It is saved
in SQLite on every turn.

## Build the APK

Needs Node 22.18, JDK 17 and an Android SDK with platform 37.0, build tools 37.0.0,
NDK 27.1.12297006 and CMake 3.22.1. Gradle downloads the rest, about 3 GB.

```sh
npm ci                                     # in the repository's root
export JAVA_HOME=… ANDROID_HOME=…
npm run apk -w @freeloader/boox            # writes apps/boox/out/freeloader.apk
```

The first build creates a signing key in `~/.config/freeloader/android`. **Keep that folder:**
Android installs an update only if it has the same key. `FREELOADER_KEYS` names another folder.

## Check on a device or emulator

`npm run device-cases -w @freeloader/boox` writes ten test books. Then start one of these
in place of `index.ts`; each shows its result and logs it.

| Entry | Question | Emulator, 25 December 2026 |
| --- | --- | --- |
| `device-check/hermes.tsx` | Does the core make the same books in Hermes as in Node, byte for byte? | 10 of 10 the same |
| `device-check/pages.tsx` | Is every page as high as planned, at three text sizes, so that no line is cut off? | 833 of 833 |

## Not built

- Raised letters are small but stay on the line, so 2ⁿ reads like 2n. Raised numbers are fine.
- PDF import on the device. It would need MuPDF as a native library.
- Links and note markers can't be followed; pictures aren't part of the book format.
- Removing a book from the library, and opening a file from another app.
