# Freeloader Reader for Chrome

The extension provides a distraction-free reader view for ordinary web pages and hands a page to the Freeloader macOS app.

## Install for development

1. Build and launch Freeloader once so macOS registers the `freeloader://` link.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose this `ChromeExtension` folder.
5. Pin **Freeloader Reader** if you want its toolbar button to stay visible.

The toolbar offers **Reader view** and **Open in Freeloader**. You can also right-click a page or link and choose **Open in Freeloader**. Chrome may ask once whether it may launch Freeloader.

Reader view extracts the live page Chrome has already rendered. It includes text-size, text-width, serif/sans, paper/light/dark, and source-page controls. The `Option-Shift-R` shortcut opens it directly; Chrome lets you change extension shortcuts at `chrome://extensions/shortcuts`.

The app handoff sends only the page URL. Freeloader then fetches and imports the page itself, so it works best for public, static articles. Login-only and JavaScript-only pages can still use the extension's local reader view, but the macOS app cannot import their private rendered DOM through a custom link.
