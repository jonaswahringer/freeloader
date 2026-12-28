# Onyx Boox Go 7: the device and its rules

Looked up on 25 December 2026. First tried on a real Go 7 the same day.

## The device

| | Boox Go 7 | What it means for the app |
| --- | --- | --- |
| Android | 13 | Built for Android 7 and later, tested on 13 |
| Memory | 4 GB, 64 GB storage, microSD | A book is kept in memory as a whole |
| Processor | 8 cores, 2 GHz; Onyx doesn't name the chip | The APK has 64-bit ARM code only |
| Screen | 7", 1264 × 1680, 300 ppi, black and white (Carta 1300) | About 19 lines of text at the default size |
| Page buttons | Two on the side; they follow the rotation of the screen | See "Page buttons" |
| Google Play | Yes | Not needed, the APK is installed directly |
| Battery | 2300 mAh | |

The Go Color 7 (Gen II) has the same data, plus a colour layer with 632 × 840 dots.

Sources: [Go 7](https://onyxboox.com/boox_go7), [Go Color 7 Gen II](https://onyxboox.com/boox_gocolor7g2),
[Onyx on both](https://shop.boox.com/blogs/news/introducing-the-go-7-series-portable-ereaders-for-a-joy-beyond-reading) (Google Play).

## Page buttons

What they send is a setting per app:
[E Ink Center → App Optimization → Others → Custom side buttons](https://help.boox.com/653d4/914cc/dd66a).

Onyx doesn't document the key codes. [Trilium's change for a Go Color 7](https://github.com/TriliumNext/Trilium/pull/13040)
says they arrive as **volume keys**. The app takes page keys, volume keys and left/right, and
only while a page or list is on screen. Elsewhere the volume keys change the volume.

## What Onyx asks of apps

| Onyx's advice | In this app |
| --- | --- |
| Black and white as the main colours | Pure black on white, no greys |
| No transparent layers | None |
| Pages instead of scrolling or dragging | Books, library and contents are all in pages |
| No animation | None, also none for a pressed button |
| Text of at least 14 sp | Text from 15 to 36 dp. Notes and code are set smaller, so the smallest sizes go below 14 |
| Icons 36 dp, 48 dp at the edges | Buttons are 52 dp high; the page itself is three large tap zones |

Source: [Onyx's e-ink guide](https://github.com/onyx-intl/OnyxAndroidDemo/blob/master/doc/Eink-Develop-Guide.md).

## Refresh modes: left to the device for now

Onyx's SDK can choose how each view is redrawn
([modes](https://github.com/onyx-intl/OnyxAndroidDemo/blob/master/doc/EPD-Update-Mode.md),
[calls](https://github.com/onyx-intl/OnyxAndroidDemo/blob/master/doc/EPD-Screen-Update.md)).
`REGAL` is meant for text pages, and a full `GC` refresh every few pages clears ghosting.

It isn't used yet, for three reasons:

1. None of it can be tried without the device.
2. On recent Android versions Onyx's demo first
   [switches off Android's block on hidden system calls](https://github.com/onyx-intl/OnyxAndroidDemo/blob/master/app/OnyxAndroidDemo/src/main/java/com/android/onyx/demo/SampleApplication.java).
3. The device already offers a refresh mode per app, and a full refresh every few pages, in the E Ink Center.

If ghosting is a problem with those settings, the place for it is a second small module next
to `apps/boox/modules/page-keys`, called when a page is turned.

## Tried in an emulator

Android 13, 1264 × 1680, 320 dpi, 25 December 2026. The real density may differ, which changes
how much fits on a page.

| Check | Result |
| --- | --- |
| Tap, page keys, volume keys | Each turns exactly one page, also a key right after a tap |
| Animation | None: a page turn draws a single frame |
| Force stop, also right after a turn | Opens on the same page |
| Text two sizes up and back, rotation and back | The same page as before |
| 750 kB Markdown file, one chapter of 693 pages | Opens after about 6 seconds, with an empty page until then |

## Only the real device can show

- [x] **Ghosting:** none noticed in the first session. Still open: after hours of reading, and which refresh mode is best
- [x] **Page buttons:** they turn pages in the right direction
- [ ] **Rotation:** do the buttons still match the direction when the device is turned over?
- [x] **Speed:** page turns are good. Still open: long chapters, and converting a long PDF
- [x] **Text:** the first default (21) was slightly small, now 24. Still open: thin lines, italics and small notes
- [ ] **Bars:** does Onyx's own status or navigation bar cover part of the page?
- [x] **Files:** a Markdown file could be picked and opened. Still open: PDF, and "Open with"
- [ ] **Sleep:** is the page still there after waking up, and after days in standby?
- [ ] **Battery:** how much does an hour of reading use?
