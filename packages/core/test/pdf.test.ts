import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type PdfDocument, type PdfEngine, type PdfGraphic, type PdfLine, type PdfPage } from "../src/index.ts";
import { blocksOf, spansOf, valid } from "./helpers.ts";

/**
 * Pages made by hand, through an engine that is not MuPDF. They pin the known
 * defects one by one, and show that the core needs nothing but the port.
 */
interface Style { size?: number; bold?: boolean; italic?: boolean; mono?: boolean; x?: number }
const WIDTH = 400, LEFT = 50, RIGHT = 350;

function line(text: string, y: number, style: Style = {}): PdfLine {
  const { size = 10, bold = false, italic = false, mono = false, x = LEFT } = style;
  const starts = Array.from({ length: text.length }, (_, i) => x + i * size * 0.5);
  const x1 = x + text.length * size * 0.5;
  return { box: { x0: x, x1, y0: y - size, y1: y + size * 0.3 }, runs: [{ text, starts, x0: x, x1, baseline: y, size, bold, italic, mono }] };
}

/** Lines of prose, all but the last as long as the column. */
const full = (text: string) => text.padEnd((RIGHT - LEFT) / 5, "x");
const page = (lines: PdfLine[], graphics: PdfGraphic[] = []): PdfPage => ({ width: WIDTH, height: 600, lines, graphics });

function engine(pages: PdfPage[], about: Partial<PdfDocument> = {}): PdfEngine {
  return { open: async () => ({ pageCount: pages.length, page: async (i) => pages[i]!, close: () => {}, ...about }) };
}
const read = async (pages: PdfPage[], about: Partial<PdfDocument> = {}) => valid(await importPdf(new Uint8Array([1, 2, 3]), engine(pages, about), { name: "book.pdf" }));

test("P-01: text that repeats on many pages stays, and running heads go", async () => {
  const pages = Array.from({ length: 12 }, (_, i) => page([
    line("MY BOOK", 30, { size: 8 }), line(`Page ${i + 1}`, 30, { size: 8, x: 300 }),
    line(full(`Opening words of page ${i + 1} `), 100), line("which end here.", 114),
    line("Tip", 150), line("try {", 180, { mono: true }), line("}", 192, { mono: true }),
  ]));
  const texts = blocksOf(await read(pages)).map(blockText);
  assert.equal(texts.filter((t) => t === "Tip").length, 12);
  assert.equal(texts.filter((t) => t === "try {\n}").length, 12);
  assert.ok(!texts.join("\n").includes("MY BOOK") && !texts.join("\n").includes("Page 3"));
});

test("P-03: a name that is hyphenated at the line end keeps its hyphen, without a space", async () => {
  const pages = [page([line(full("Words before that ").slice(0, 54) + "Anglo-", 100), line("Saxon kings.", 114)])];
  assert.match(blockText(blocksOf(await read(pages))[0]!), /Anglo-Saxon kings\./);
});

test("P-04: a book with more than 60 unlabelled chapters has them all", async () => {
  const pages = Array.from({ length: 75 }, (_, i) => page([line(`The ${i + 1}th matter`, 80, { size: 18, bold: true }), line(`Text of matter ${i + 1}.`, 120)]));
  const book = await read(pages);
  assert.equal(book.chapters.length, 75);
  assert.equal(book.chapters[74]!.title, "The 75th matter");
});

test("P-09: a hyphen at a line end is judged by the words of the book itself", async () => {
  const at = (word: string) => full("").slice(0, 60 - word.length - 1) + " " + word;
  const text = async (first: string, second: string, elsewhere: string) =>
    blockText(blocksOf(await read([page([line(at(first), 100), line(`${second} and so on.`, 114), line(elsewhere, 150)])]))[0]!);
  assert.match(await text("water-", "colour", "The watercolour hangs."), / watercolour and/);
  assert.match(await text("water-", "colour", "The water-colour hangs."), / water-colour and/);
  assert.match(await text("impor-", "tant", "Nothing else."), / important and/);
  // A soft hyphen in the file settles it.
  assert.match(await text("water\u00AD-", "colour", "The water-colour hangs."), / watercolour and/);
});

test("a paragraph goes on over a page break, past the note it cites", async () => {
  const cite = line(full("A claim that needs support").slice(0, 58), 500);
  const raised = { ...line("1", 497, { size: 6, x: 340 }).runs[0]! };
  const rule: PdfGraphic = { kind: "stroke", box: { x0: LEFT, x1: 120, y0: 520, y1: 521 } };
  const note: PdfLine = { ...line("The support.", 535, { size: 7, x: 58 }), runs: [line("1", 533, { size: 5 }).runs[0]!, line("The support.", 535, { size: 7, x: 58 }).runs[0]!] };
  const pages = [
    page([line(full("Many words of text come first here "), 486), { ...cite, runs: [cite.runs[0]!, raised] }, note], [rule]),
    page([line("continues on the next page.", 100)]),
  ];
  const blocks = blocksOf(await read(pages));
  assert.deepEqual(blocks.map((b) => b.kind), ["paragraph", "footnote"]);
  assert.match(blockText(blocks[0]!), /continues on the next page\.$/);
  assert.deepEqual(spansOf(blocks[0]!), ["noteRef:1"]);
  assert.deepEqual(blocks[1]!.items.map((i) => [i.marker, i.text]), [["1", "The support."]]);
});

test("a scanned PDF is refused, and a book without headings is one chapter", async () => {
  const scan = page([], [{ kind: "image", box: { x0: 0, y0: 0, x1: WIDTH, y1: 600 } }]);
  await assert.rejects(read([scan, scan]), { name: "ImportError", code: "no-text" });
  const book = await read([page([line("Only text, and enough of it.", 100)])], { title: "Named", author: "Someone" });
  assert.deepEqual([book.title, book.author, book.chapters.map((c) => c.role)], ["Named", "Someone", ["body"]]);
  assert.deepEqual(book.diagnostics.map((d) => d.code), ["chapters.none"]);
});

test("the document is closed when a page cannot be read", async () => {
  let closed = false;
  const failing = engine([page([])], { page: async () => { throw new Error("broken page"); }, close: () => { closed = true; } });
  await assert.rejects(importPdf(new Uint8Array(1), failing), /broken page/);
  assert.ok(closed);
});
