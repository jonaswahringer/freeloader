import assert from "node:assert/strict";
import { test } from "node:test";
import { importHtml, importMarkdownFile, importMarkdownFolder, type Block, type Book } from "../src/index.ts";
import { blocksOf, file, valid } from "./helpers.ts";

/** Only the header of a PNG, which is all the import looks at. */
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const text = (value: string) => new TextEncoder().encode(value);

const files: Record<string, Uint8Array> = {
  "map.png": png(320, 160),
  "img/a b.png": png(160, 80),
  "icon.png": png(16, 16),
  "plan.svg": text('<?xml version="1.0"?>\n<svg width="80px" height="48" xmlns="http://www.w3.org/2000/svg"><path d="M0 0H9"/></svg>'),
  "notes.txt": text("private"),
};
const readFile = (path: string) => files[path];
const markdown = (source: string) => valid(importMarkdownFile(file("book.md", `# T\n\n${source}`), { readFile }));
const html = (source: string) => valid(importHtml([file("book.html", `<h1>T</h1>${source}`)], { readFile }));

/** Kind, label, text and the size of the picture. */
function seen(book: Book): string[] {
  const size = (b: Block) => {
    const picture = b.picture === undefined ? undefined : book.pictures![b.picture]!;
    return picture ? ` [${picture.type.slice(6)} ${picture.width}x${picture.height}]` : "";
  };
  return blocksOf(book).map((b) => `${b.kind}: ${b.label ? `<${b.label}> ` : ""}${b.items.map((i) => i.text).join(" / ")}${size(b)}`);
}

test("an image beside a Markdown file is a picture above its caption", () => {
  const book = markdown("![Figure 2. A map](map.png)");
  assert.deepEqual(seen(book), ["caption: <Figure 2> A map [png 20x10]"]);
  assert.equal(Object.values(book.pictures!)[0]!.data, base64(files["map.png"]!));
});

test("an image in a sentence, a heading, a list or a table follows it", () => {
  assert.deepEqual(seen(markdown("See ![](map.png) here.\n\n- one ![A plan](plan.svg)\n- two\n\n| a |\n| - |\n| x ![](img/a%20b.png) |\n\nEnd.")), [
    "paragraph: See here.", "caption:  [png 20x10]", "bulletList: one", "caption: A plan [svg+xml 5x3]", "bulletList: two",
    "table: a / x", "caption:  [png 10x5]", "paragraph: End.",
  ]);
});

test("an image that isn't there, is on the web, or is as small as a letter is read as its text", () => {
  assert.deepEqual(seen(markdown("![Gone](gone.png)\n\n![Web](https://example.com/map.png)\n\nA ![star](icon.png) here.\n\n![Not an image](notes.txt)")), [
    "caption: Gone", "caption: Web", "paragraph: A star here.", "caption: Not an image",
  ]);
});

test("no file outside the book's folder is asked for", () => {
  const asked: string[] = [];
  const source = "![a](/etc/map.png) ![b](%2e%2e/map.png) ![c](file:///map.png) ![d](x/%2e%2e/%2e%2e/map.png)";
  importMarkdownFile(file("book.md", source), { readFile: (path) => { asked.push(path); return undefined; } });
  assert.deepEqual(asked, []);
});

test("an image can be written into the text itself", () => {
  const svg = '<svg viewBox="0 0 320 160"><path d="M0 0H9"/></svg>';
  assert.deepEqual(seen(markdown(`![Bytes](data:image/png;base64,${base64(png(64, 48))})\n\n![Text](data:image/svg+xml,${encodeURIComponent(svg)})`)), [
    "caption: Bytes [png 4x3]", "caption: Text [svg+xml 20x10]",
  ]);
});

test("an SVG without a view box gets one, or it could not be scaled", () => {
  assert.match(Object.values(markdown("![](plan.svg)").pictures!)[0]!.data, /<svg viewBox="0 0 80 48" width="80px"/);
});

test("the files of a folder include its images, found from the chapter that shows them", () => {
  const book = valid(importMarkdownFolder([file("text/01.md", "# One\n\n![A](../map.png)"), file("text/02.md", "# Two\n\n![B](../map.png)"), { path: "map.png", bytes: files["map.png"]! }]));
  assert.deepEqual(seen(book), ["caption: A [png 20x10]", "caption: B [png 20x10]"]);
  assert.equal(Object.keys(book.pictures!).length, 1, "stored once");
});

test("a figure's caption goes with its last image, and the alt text gives way", () => {
  assert.deepEqual(seen(html('<figure><a href="#"><img src="map.png" alt="x"></a><img src="plan.svg" alt="y"><figcaption>Figure 1.1: Two maps</figcaption></figure>')), [
    "caption:  [png 20x10]", "caption: <Figure 1.1> Two maps [svg+xml 5x3]",
  ]);
  assert.deepEqual(seen(html('<figure><img src="gone.png" alt="x"><figcaption>Lost</figcaption></figure>')), ["caption: Lost"]);
});

test("images on a page follow their text and keep the width the page gives them", () => {
  assert.deepEqual(seen(html('<p>Before <img src="map.png" width="160" alt="Half"> after.</p><p><picture><img src="map.png"></picture></p>')), [
    "paragraph: Before after.", "caption: Half [png 10x5]", "caption:  [png 20x10]",
  ]);
});

test("the size of every kind of image is read from the file", () => {
  const gif = [...text("GIF89a"), 0x40, 0x01, 0xa0, 0x00, 0, 0];
  const jpeg = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, 0, 0xa0, 0x01, 0x40, 3, 0, 0, 0, 0];
  const webp = (kind: string, rest: number[]) => [...text(`RIFF\0\0\0\0WEBP${kind}\0\0\0\0`), ...rest, ...new Array<number>(12).fill(0)];
  const all = {
    gif, jpeg,
    lossy: webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x01, 0xa0, 0x00]),
    lossless: webp("VP8L", [0x2f, 0x3f, 0xc1, 0x27, 0x00]),
    extended: webp("VP8X", [0, 0, 0, 0, 0x3f, 0x01, 0x00, 0x9f, 0x00, 0x00]),
  };
  for (const [name, bytes] of Object.entries(all)) {
    assert.match(seen(markdown(`![](data:;base64,${base64(Uint8Array.from(bytes))})`))[0] ?? "", / 20x10\]$/, name);
  }
});
