# Freeloader for the Mac: test app

A small app in [react-native-macos](https://github.com/microsoft/react-native-macos) to find out
whether the Mac app can be built this way. It opens Markdown, HTML and PDF books and shows
them in native windows. The answer, with measurements: [docs/system/mac-test.md](../../docs/system/mac-test.md).

## Build and start it

Needs an Apple silicon Mac with Xcode, CocoaPods, Bun 1.4.2 and Node 22.18
([only for CocoaPods](../../packages/README.md#where-bun-runs-and-where-not)), and about 6 GB of free disk space.

```sh
bun install && bun run --cwd apps/mac app    # in the repository's root
```

The first time takes about 5 minutes and downloads MuPDF (70 MB); later builds take
under a minute. The app lands in `apps/mac/out/Freeloader Test.app`.
It is signed for this Mac only and isn't installed anywhere.
`apps/mac/scripts/build.sh --clean` builds and then removes everything that was only needed for it.

## How it is put together

```
packages/core, reader   import, book format, reading position          ← tested on the computer
apps/mac/src            what a window shows, and the menus' content    ← React Native
apps/mac/modules        what React Native can't do on the Mac          ← Swift and C
```

| Module | Does |
| --- | --- |
| `mac-shell` | Windows, menu bar, open dialog, recent files, last session |
| `chapter-text` | Shows a chapter with its pictures in the system's text view: selection, Look Up, Find |
| `pdf-engine` | MuPDF's C library behind the core's PDF engine port |

Each is used through its `index.ts` only. What the text looks like is decided in
`src/reading/styled-text.ts`; the native view draws what it is told.

**View › Draw Text with React Native** (⌥⌘R) shows the same chapter without the native view, to compare.

## Check it

```sh
bun run test                                   # in the root: the logic
bun run --cwd apps/mac check-import            # the built app's imports against the computer's, and the relay
printf 'wait 2\nmenus\nquit\n' | apps/mac/device-check/drive.sh    # drives the built app
```

## Good to know

- Expo stays at SDK 55 and React Native at 0.83 here, because react-native-macos needs exactly
  that. The Boox app is ahead. Bun installs both side by side, and `metro.config.js` covers the few
  names that would still lead to the wrong one.
- `expo` has to load before `expo-file-system`. Otherwise paths are cut off after their first part.
- `expo-constants` is left out in `package.json`: it can hold up the start for half a minute.
