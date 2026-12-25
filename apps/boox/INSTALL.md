# Install Freeloader on the Boox Go 7

You need the file `freeloader.apk`. [README.md](README.md) says how to build it.

1. **Copy the APK to the Boox**, by USB cable or with
   [BOOXDrop](https://help.boox.com/653d4/f9a30/7ee72) in a browser on the same Wi-Fi.
2. **Open it in the file manager** on the Boox and choose Install. When Android asks, allow
   the file manager to install apps. Google Play may warn about an unknown developer.
3. **Set the page buttons:** open the E Ink Center, then App Optimization → Others →
   Custom side buttons, and choose page turning or volume. Both work.
4. **Choose the refresh mode** for the app in the E Ink Center. Start with the best quality
   for text, and a full refresh every few pages.

## Open a book

Copy the file to the Boox and choose **Open a file** in the app.

- Markdown (`.md`) and HTML files open directly.
- **PDFs are converted on the computer first**: `npm run convert -- book.pdf` writes `book.json`. Open that one.

## Read

| | |
| --- | --- |
| Next, previous page | Tap the right or left third, or use the page buttons |
| Text size, contents, library | Tap the middle |

The app opens again where you stopped.

## Update

Install the new APK over the old one. Books and positions stay. Android refuses it if it was
signed with another key; uninstalling first helps, but deletes the books in the app.
