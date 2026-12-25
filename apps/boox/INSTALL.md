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

1. Copy the PDF, Markdown or HTML file to the Boox. Files that are already on it work too.
2. In the app, choose **Open a file** and pick it. Or press the file in the file manager and
   choose **Open with → Freeloader**.

A PDF is converted on the Boox itself, and the screen shows how far it is. The app keeps
its own copy, so you can delete the file afterwards. Scanned PDFs without text and PDFs with
a password can't be opened; the app says so.

### If converting on the Boox is too slow

The computer can do it, with the same result:

1. Open a terminal in the folder of this repository. The first time, run `bun install`.
2. Run `bun run convert ~/Downloads/book.pdf`, with the path of your PDF.
3. The result is **next to the PDF**, here `~/Downloads/book.json`. The command prints the whole path.
4. Copy `book.json` to the Boox and open it like any other file.

## Read

| | |
| --- | --- |
| Next, previous page | Tap the right or left third, or use the page buttons |
| Text size, contents, library | Tap the middle |

The app opens again where you stopped.

## Update

Install the new APK over the old one. Books and positions stay. Android refuses it if it was
signed with another key; uninstalling first helps, but deletes the books in the app.
