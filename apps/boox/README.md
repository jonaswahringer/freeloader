# Freeloader for the Boox

An Android reader for e-ink: pages without animation, turned by tap or page button.
It opens PDF, Markdown and HTML files and books in [format v2](../../docs/book-format.md), and
goes back to the same words after a restart or a change of text size. There are no AI features yet.

- **Install it:** [INSTALL.md](INSTALL.md)
- **The device and Onyx's rules:** [docs/system/boox-go-7.md](../../docs/system/boox-go-7.md)

## How it is put together

```
packages/core      book format and import
packages/reader    what goes on which page, and where the reader is   ← tested on the computer
apps/boox/src      draws pages, stores books                          ← React Native
apps/boox/modules  page-keys: passes on the device's buttons          ← Kotlin
                   mupdf: reads PDFs for the core
                   opened-file: takes files from "Open with"
```

1. `chapterPieces` cuts a chapter into pieces: titles, paragraphs, list entries, code lines.
2. `ChapterMeasurer` sets them off screen and reports where Android breaks the lines.
3. `paginate` fills pages with those lines. `PageView` draws one page.
4. The next and previous chapters are laid out ahead.

**Pictures** are files of their own beside the book, because a textbook has tens of megabytes of
them. `PictureView` draws them, vector or not, with `expo-image`. They grow with the text and fill
at most four fifths of a page. Images that lie beside a Markdown or HTML file aren't found on
Android, which hands the app only the one file.

**PDFs** are read on the device by MuPDF for Android, the same library as on the computer. It only
reports what is on a page; the core turns that into a book, so both give the same result. A PDF
stays on storage while it is read, so even a large one never has to fit in memory. Keep the
versions in `modules/mupdf/android/build.gradle` and `packages/pdf-mupdf` in step.

**The position** is a block and an offset in its text, never a page number. It is saved
in SQLite on every turn.

## Build the APK

Needs Bun 1.4.2, Node 22.18 ([only for Gradle](../../packages/README.md#where-bun-runs-and-where-not)), JDK 17 and an Android SDK with platform 37.0, build tools 37.0.0,
NDK 27.1.12297006 and CMake 3.22.1. Gradle downloads the rest, about 3 GB.

```sh
bun install                                # in the repository's root
export JAVA_HOME=… ANDROID_HOME=…
bun run --cwd apps/boox apk                # writes apps/boox/out/freeloader.apk
```

The first build creates a signing key in `~/.config/freeloader/android`. **Keep that folder:**
Android installs an update only if it has the same key. `FREELOADER_KEYS` names another folder.

The JavaScript part can be checked without Android tools, from `apps/boox`:
`bun --bun expo export --platform android --output-dir out/bundle`.

## Check on a device or emulator

`bun run --cwd apps/boox device-cases` writes ten test books. Then start one of these
in place of `index.ts`; each shows its result and logs it.

| Entry | Question | Emulator, 25 December 2026 |
| --- | --- | --- |
| `device-check/hermes.tsx` | Does the core make the same books in Hermes as on the computer, byte for byte, PDFs included? | 10 of 10 the same |
| `device-check/pages.tsx` | Is every page as high as planned, at three text sizes, so that no line is cut off? | 833 of 833 |

## Not built

- Raised letters are small but stay on the line, so 2ⁿ reads like 2n. Raised numbers are fine.
- Links and note markers can't be followed.
- Removing a book from the library.
