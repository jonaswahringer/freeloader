import assert from "node:assert/strict";
import { test } from "node:test";
import { importMarkdownFile, type Book } from "@freeloader/core";
import { chapterPieces, openBookFile, paginate, pictureSize, positionAt, restorePlace } from "../src/index.ts";
import { markdownBook, measure, words } from "./helpers.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const SVG = '<svg viewBox="0 0 320 160"></svg>';
const book = (text: string) => importMarkdownFile({ path: "book.md", bytes: encode(text) }, { readFile: () => encode(SVG) });
const pieces = (b: Book) => chapterPieces(b.chapters[0]!);

/** The same book with its paragraph "F" as a formula, numbered (1). */
function withFormula(text: string): Book {
  const made = book(text);
  const block = made.chapters[0]!.sections[0]!.blocks.find((b) => b.items[0]!.text.startsWith("F"))!;
  Object.assign(block, { kind: "equation", label: "(1)", picture: "p_1" });
  return made;
}

test("a picture stands above its caption and stays on its page", () => {
  const all = pieces(book(`# T\n\n${words(30)}\n\n![Figure 1. A map](a.svg)\n\nEnd.`));
  assert.deepEqual(all.map((p) => [p.role, p.text.slice(0, 5)]), [["chapterTitle", "T"], ["paragraph", "word0"], ["picture", ""], ["label", "Figur"], ["caption", "A map"], ["paragraph", "End."]]);
  assert.equal(all[2]!.picture!.description, "A map");

  // Five lines of text, and then room for the picture but not for its caption.
  const measured = measure(all, 40);
  measured[2] = { lines: [{ end: 0, height: 60 }], spaceBefore: 5 };
  const pages = paginate(all, measured, 150);
  assert.deepEqual(pages.map((p) => p.slices.map((s) => s.piece)), [[0, 1], [2, 3, 4, 5]]);
});

test("a picture without a caption is a piece of its own", () => {
  const all = pieces(book("# T\n\n![](a.svg)\n\nEnd."));
  assert.deepEqual(all.map((p) => p.role), ["chapterTitle", "picture", "paragraph"]);
  assert.equal(all[1]!.keepWithNext, false);
});

test("a formula is drawn as its picture, with its number beside it", () => {
  const all = pieces(withFormula("# T\n\nBefore.\n\nF = m a\n\nAfter."));
  const formula = all[2]!;
  assert.deepEqual([formula.role, formula.text, formula.number, formula.picture], ["equation", "", "(1)", { id: "p_1", description: "F = m a" }]);
  assert.equal(all.length, 4, "the number is no line of its own");
});

test("a place at a picture is found again", () => {
  const made = withFormula("# T\n\nBefore.\n\nF = m a\n\n![A map](a.svg)\n\n![](b.svg)\n\nAfter.");
  const all = pieces(made);
  all.forEach((_, piece) => {
    const { at } = restorePlace(made, positionAt(made, 0, all, { piece, offset: 0 }));
    // A caption leads to the picture above it.
    const shown = all[piece]!.role === "caption" || all[piece]!.role === "paragraph" && piece === 1 ? piece - 1 : piece;
    assert.deepEqual(at, { piece: shown, offset: 0 });
  });
  const formula = made.chapters[0]!.sections[0]!.blocks[1]!;
  assert.deepEqual(restorePlace(made, { chapterId: made.chapters[0]!.id, anchor: { blockId: formula.id, offset: 5 } }).at, { piece: 2, offset: 0 });
});

test("a picture grows with the text and shrinks to fit", () => {
  const picture = { width: 20, height: 10 };
  assert.deepEqual(pictureSize(picture, 17, { width: 680 }), { width: 340, height: 170 });
  assert.deepEqual(pictureSize(picture, 17, { width: 200 }), { width: 200, height: 100 });
  assert.deepEqual(pictureSize(picture, 17, { width: 680, height: 50 }), { width: 100, height: 50 });
});

test("images beside a file are read with it", () => {
  const opened = openBookFile({ path: "a.html", bytes: encode('<h1>T</h1><p>x</p><img src="a.svg">') }, (path) => (path === "a.svg" ? encode(SVG) : undefined));
  assert.equal(Object.keys(opened.pictures!).length, 1);
  assert.equal(markdownBook("# T\n\n![x](a.svg)").pictures, undefined);
});
