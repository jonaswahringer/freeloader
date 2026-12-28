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
  return { open: async () => ({ pageCount: pages.length, page: async (i) => pages[i]!, drawing: async () => "<svg/>", close: () => {}, ...about }) };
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
  await assert.rejects(importPdf(new Uint8Array(1), failing), { name: "ImportError", code: "unreadable", message: /page 1 / });
  assert.ok(closed);
});

test("a running head that changes with every section goes, by the page number beside it", async () => {
  // At 11 % of the height, too far down to count as margin by itself.
  const pages = Array.from({ length: 12 }, (_, i) => page([
    line(`${i + 5}`, 66), line(`1.${i}. ON MATTER ${"ABCDEFGHIJKL"[i]}`, 66, { x: 200, italic: true }),
    line(full(`Opening words of page ${i} `), 100), line(full("and more of them "), 114), line(full("without an end "), 128),
  ]));
  pages[3] = page([line("Chapter 4", 66, { size: 20, bold: true }), line(full("It opens here "), 100), line("8", 560, { x: 200 })]);
  const book = await read(pages);
  const texts = blocksOf(book).map(blockText).join("\n");
  assert.ok(!/ON MATTER/.test(texts) && !/^\d+$/m.test(texts), texts);
  assert.ok(book.chapters.some((c) => c.title === "Chapter 4"));
});

test("a label and a title in the same size are one chapter", async () => {
  const chapter = (n: number, title: string) => page([line(`Chapter ${n}`, 80, { size: 16, bold: true }), line(title, 130, { size: 16, bold: true }), line(full("Some text "), 200), line("ends.", 214)]);
  const book = await read([chapter(1, "Introduction"), chapter(2, "Models")]);
  assert.deepEqual(book.chapters.map((c) => c.title), ["Chapter 1: Introduction", "Chapter 2: Models"]);
});

test("accents and circles printed over a letter become one character, and others stay", async () => {
  const over = (parts: readonly [string, number][], y: number): PdfLine => {
    const runs = parts.map(([text, x]) => line(text, y, { x }).runs[0]!);
    return { box: { x0: runs[0]!.x0, x1: runs.at(-1)!.x1, y0: y - 10, y1: y + 3 }, runs };
  };
  const pages = [page([
    over([["Ren´", 50], ["e and L´", 65], ["aszl´", 100], ["o", 120]], 100),
    over([["c", 50], ["\u20DD2015", 48]], 140),
    line("a ~ b, `quoted` and ^caret", 180), line(full("Two lines that show "), 220), line("the distance.", 234), line("a = `x`", 270, { mono: true }),
  ])];
  assert.deepEqual(blocksOf(await read(pages)).map(blockText), ["René and László", "©2015", "a ~ b, `quoted` and ^caret", `${full("Two lines that show ")} the distance.`, "a = `x`"]);
});

test("each footnote stands with its own page, though every chapter counts from one", async () => {
  const cited = (n: number) => {
    const text = line(full(`Claim ${n} needs support`).slice(0, 58), 100);
    const raised = line("1", 97, { size: 6, x: 340 }).runs[0]!;
    const note = [line("1", 533, { size: 5 }).runs[0]!, line(`Support ${n}.`, 535, { size: 7, x: 58 }).runs[0]!];
    return page([{ ...text, runs: [text.runs[0]!, raised] }, line(`The end of ${n}.`, 114), { ...line("1", 535, { size: 7 }), runs: note }]);
  };
  const notes = blocksOf(await read([cited(1), cited(2), cited(3)])).filter((b) => b.kind === "footnote");
  assert.deepEqual(notes.map((b) => [b.page, blockText(b)]), [[1, "Support 1."], [2, "Support 2."], [3, "Support 3."]]);
});

test("a list follows directly on text, and may hold another list", async () => {
  const pages = [page([
    line(full("Running text comes first "), 86), line("and leads to a list:", 100),
    line("1. The first entry is so long", 114, { x: 62 }), line("that it goes on.", 128, { x: 74 }), line("2. The second.", 142, { x: 62 }),
    line(full("Text in between "), 170), line("ends here.", 184),
    line("• Outer", 210, { x: 62 }), line("– Inner", 224, { x: 80 }), line("• Outer again", 238, { x: 62 }),
  ])];
  const lists = blocksOf(await read(pages)).filter((b) => /List$/.test(b.kind));
  assert.deepEqual(lists.map((b) => [b.kind, b.items.map((i) => [i.depth ?? 0, i.text])]), [
    ["numberedList", [[0, "The first entry is so long that it goes on."], [0, "The second."]]],
    ["bulletList", [[0, "Outer"], [1, "Inner"], [0, "Outer again"]]],
  ]);
});

test("a caption in the size of the text is one, and the words in the drawing above it go", async () => {
  const drawing: PdfGraphic[] = [{ kind: "fill", box: { x0: 60, x1: 340, y0: 140, y1: 240 } }];
  const pages = [page([
    line(full("Figure 1.2 shows what comes "), 86), line("next.", 100), line("Colorful!", 125),
    line("Some quantity", 160, { x: 70, bold: true, size: 9 }), line("Time", 236, { x: 300, bold: true, size: 9 }),
    line("Figure 1.2: What was observed.", 260, { x: 100 }), line(full("The text goes on "), 300), line("after it.", 314),
  ], drawing)];
  assert.deepEqual(blocksOf(await read(pages)).map((b) => [b.kind, blockText(b).slice(0, 27).trim()]), [
    ["paragraph", "Figure 1.2 shows what comes"], ["paragraph", "Colorful!"], ["caption", "What was observed."], ["paragraph", "The text goes on xxxxxxxxxx"],
  ]);
});

test("chapters without dots belong to the contents too", async () => {
  const entry = (title: string, y: number, number: string) => [line(title, y, { bold: !title.includes("."), x: 60 }), line(number, y, { x: 340 })];
  const dots = " . . . . . . . . . .";
  const pages = [page([line("Contents", 60, { size: 15, bold: true }), ...entry("One", 100, "1"), ...entry(`1.1 Aa${dots}`, 114, "2"), ...entry(`1.2 Bb${dots}`, 128, "4"), ...entry("Two", 142, "5"), ...entry(`2.1 Cc${dots}`, 156, "6"), ...entry("2.2 So long that it has . . .", 170, "8")])];
  const [list, ...rest] = blocksOf(await read(pages));
  assert.equal(rest.length, 0);
  assert.deepEqual(list!.items.map((i) => i.text), ["One", "1.1 Aa", "1.2 Bb", "Two", "2.1 Cc", "2.2 So long that it has"]);
});

test("code letters without any width don't push the next ones out without end", async () => {
  const code = (text: string, y: number, x: number, x1: number): PdfLine => ({ ...line(text, y, { mono: true, x }), box: { x0: x, x1, y0: y - 10, y1: y + 3 }, runs: [{ ...line(text, y, { mono: true, x }).runs[0]!, x1, starts: Array.from(text, () => x) }] });
  const book = await read([page([line("Some words of prose before the code.", 100), code("if (a) {", 130, 50, 90), code("b", 142, 90, 90), code("}", 154, 50, 55)])]);
  assert.ok(blocksOf(book).every((b) => blockText(b).length < 2000));
});

/** The background of a listing as LaTeX paints it: a strip for each line, which touch. */
const strips = (from: number, count: number): PdfGraphic[] =>
  Array.from({ length: count }, (_, i) => ({ kind: "fill", box: { x0: LEFT, x1: RIGHT, y0: from + i * 12, y1: from + (i + 1) * 12 } }));
/** On line `n` of such a background, `indent` points from its edge. */
const code = (text: string, from: number, n: number, indent = 0) => line(text, from + n * 12 + 9, { mono: true, x: LEFT + indent });

test("a listing with a background painted line by line is one listing, with its indents and empty lines", async () => {
  // Indents are set tighter than letters: 4 spaces take 18 points, and 4 letters 20.
  const pages = [page([
    line("Some words before the code.", 80),
    code("def greet(names):", 100, 0), code("for name in names:", 100, 1, 18), code("if name:", 100, 2, 36), code("print(name)", 100, 3, 54), code("greet([])", 100, 5),
    code("stop()", 200, 0),
    line("Some words after it.", 240),
  ], [...strips(100, 6), ...strips(200, 1)])];
  assert.deepEqual(blocksOf(await read(pages)).map((b) => [b.kind, blockText(b)]), [
    ["paragraph", "Some words before the code."],
    ["code", "def greet(names):\n    for name in names:\n        if name:\n            print(name)\n\ngreet([])"],
    ["code", "stop()"],
    ["paragraph", "Some words after it."],
  ]);
});

test("a listing that goes on over a page break keeps its indents, whichever part has the leftmost line", async () => {
  const listing = async (above: PdfLine[], below: PdfLine[]) => {
    const pages = [page([line("Some words before the code.", 80), ...above], strips(500, 2)), page([...below, line("Some words after it.", 240)], strips(50, 2))];
    return blocksOf(await read(pages)).filter((b) => b.kind === "code").map(blockText);
  };
  assert.deepEqual(
    await listing([code("while busy():", 500, 0), code("if late():", 500, 1, 20)], [code("hurry()", 50, 0, 40), code("wait()", 50, 1, 20)]),
    ["while busy():\n    if late():\n        hurry()\n    wait()"],
  );
  assert.deepEqual(
    await listing([code("hurry()", 500, 0, 40), code("wait()", 500, 1, 20)], [code("rest()", 50, 0), code("sleep()", 50, 1)]),
    ["        hurry()\n    wait()\nrest()\nsleep()"],
  );
});
