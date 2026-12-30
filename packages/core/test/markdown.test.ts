import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { blockText, ImportError, importMarkdownFile, importMarkdownFolder } from "../src/index.ts";
import { blocksOf, file, spansOf, valid } from "./helpers.ts";

const read = (text: string) => valid(importMarkdownFile(file("notes.md", text)));

test("the fixture folder: declared order, front matter and links inside the book", () => {
  const root = new URL("../../../Tools/MarkdownFixtures/DeclarativeBook/", import.meta.url);
  const files = readdirSync(root).map((path) => ({ path, bytes: readFileSync(new URL(path, root)) }));
  const book = valid(importMarkdownFolder(files, { name: "DeclarativeBook" }));
  assert.equal(book.title, "A Declared Book");
  assert.equal(book.author, "Ada Markdown");
  assert.deepEqual(book.chapters.map((c) => c.title), ["A Declared Book", "Origins", "Practice"]);
  const links = book.chapters[1]!.sections[0]!.blocks[1]!.items[0]!.spans!;
  assert.deepEqual(links.map((s) => (s.type === "link" ? s.target ?? s.href : s.type)), [
    "https://example.com/elsewhere", book.chapters[2]!.id, book.chapters[1]!.sections[1]!.id,
  ]);
});

test("folder order without a control file: README, then numbers by value, then names", () => {
  const book = importMarkdownFolder(["b.md", "10-ten.md", "2-two.md", "README.md", "node_modules/x.md", "LICENSE.md"].map((p) => file(p, `text of ${p}`)));
  assert.deepEqual(blocksOf(book).map(blockText), ["text of README.md", "text of 2-two.md", "text of 10-ten.md", "text of b.md"]);
});

test("one H1 is the book title and H2s are chapters; several H1s are chapters", () => {
  const one = read("# Book\n\nIntro.\n\n## A\n\ntext\n\n### A1\n\ntext\n\n#### A1a\n\ntext\n\n## B\n\ntext");
  assert.equal(one.title, "Book");
  assert.deepEqual(one.chapters.map((c) => c.title), ["Book", "A", "B"]);
  assert.deepEqual(one.chapters[1]!.sections.map((s) => [s.title, s.level]), [[undefined, 0], ["A1", 1], ["A1a", 2]]);
  assert.deepEqual(read("# A\n\nx\n\n## a\n\ny\n\n# B\n\nz").chapters.map((c) => c.title), ["A", "B"]);
});

test("inline styles keep their place, also nested and next to spaces", () => {
  const [block] = blocksOf(read("Some *very **deep** text*, `code` and ~~gone~~ [a *link*](https://x.example)."));
  assert.equal(blockText(block!), "Some very deep text, code and gone a link.");
  assert.deepEqual(spansOf(block!), ["emphasis:very deep text", "strong:deep", "code:code", "link:a link", "emphasis:link"]);
});

test("nested lists keep outer items, depth and markers", () => {
  const [block, ...rest] = blocksOf(read("- outer\n  1. inner one\n  2. inner two\n     - deepest\n- outer two\n\n  more of two\n- [x] done"));
  assert.equal(rest.length, 0);
  assert.deepEqual(block!.items.map((i) => [i.depth ?? 0, i.marker, i.text]), [
    [0, "•", "outer"], [1, "1.", "inner one"], [1, "2.", "inner two"], [2, "•", "deepest"],
    [0, "•", "outer two"], [0, undefined, "more of two"], [0, "☑", "done"],
  ]);
});

test("code keeps blank lines and indentation", () => {
  const [block] = blocksOf(read("```Swift\nfunc a() {\n\n    b()\n}\n```"));
  assert.equal(block!.language, "swift");
  assert.equal(blockText(block!), "func a() {\n\n    b()\n}");
});

test("footnotes follow the block that cites them and are numbered by citation", () => {
  const blocks = blocksOf(read("One.[^b] Two.[^a]\n\nNext.\n\n[^a]: Note *a*.\n[^b]: Note b."));
  assert.deepEqual(blocks.map((b) => b.kind), ["paragraph", "footnote", "paragraph"]);
  assert.deepEqual(spansOf(blocks[0]!), ["noteRef:1", "noteRef:2"]);
  assert.deepEqual(blocks[1]!.items.map((i) => [i.marker, i.text]), [["1", "Note b."], ["2", "Note a."]]);
});

test("callouts are boxes, pictures are captions, HTML inside Markdown is read as HTML", () => {
  const blocks = blocksOf(read("> [!NOTE]\n> Mind this.\n\n![Figure 2. A map](m.png)\n\n<div align=\"center\"><p>From <b>HTML</b></p></div>\n\n<!-- hidden -->"));
  assert.deepEqual(blocks.map((b) => [b.kind, b.label, blockText(b)]), [["box", "NOTE", "Mind this."], ["caption", "Figure 2", "A map"], ["paragraph", undefined, "From HTML"]]);
  assert.deepEqual(spansOf(blocks[2]!), ["strong:HTML"]);
});

test("a link to a file that is not in the book becomes text and is reported", () => {
  const book = read("See [this](other.md).");
  assert.equal(blocksOf(book)[0]!.items[0]!.spans, undefined);
  assert.deepEqual(book.diagnostics.map((d) => [d.code, d.count]), [["links.unresolved", 1]]);
});

test("sources that cannot be read say why", () => {
  const code = (run: () => unknown) => { try { run(); } catch (e) { return (e as ImportError).code; } return "none"; };
  assert.equal(code(() => read("---\ntitle: x\n---\n")), "empty");
  assert.equal(code(() => importMarkdownFile({ path: "a.md", bytes: new Uint8Array([0xff, 0xfe, 0x41]) })), "encoding");
  assert.equal(code(() => importMarkdownFolder([])), "empty");
});

test("two lines across the page at the start are no metadata, and the text between them stays", () => {
  const texts = (source: string) => blocksOf(valid(importMarkdownFile(file("a.md", source)))).map(blockText);
  assert.deepEqual(texts("---\n\nFirst words.\n\n---\n\nMore words.\n"), ["First words.", "More words."]);
  assert.deepEqual(texts("---\nFirst words.\n\n---\nMore words.\n"), ["First words.", "More words."]);
  assert.deepEqual(texts("---\n# made by a tool\ntitle: A\ntags:\n  - b\n---\nText."), ["Text."]);
  assert.deepEqual(texts("---\nNote: read this first.\n\nA second paragraph.\n\n---\n\nThe rest.\n"), ["Note: read this first.", "A second paragraph.", "The rest."]);
  assert.deepEqual(texts("---\ntitle: A\nog:title: B\nempty:\n# why\n- b\n\nlist: [\n]\n---\nText."), ["Text."]);
  assert.deepEqual(texts("---\n---\nText."), ["Text."]);
});

test("a title that metadata spreads over several lines is left to the heading", () => {
  assert.equal(importMarkdownFile(file("a.md", "---\ntitle: >-\n  A long title\n---\n# Heading\n\nText.")).title, "Heading");
});
