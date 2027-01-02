import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type PdfDocument, type PdfEngine, type PdfGraphic, type PdfLine, type PdfPage } from "../src/index.ts";
import { blocksOf, line, PAGE, spansOf, valid } from "./helpers.ts";

/**
 * Pages made by hand, through an engine that is not MuPDF. They pin the known
 * defects one by one, and show that the core needs nothing but the port.
 */
/** Lines of prose, all but the last as long as the column. */
const full = (text: string) => text.padEnd((PAGE.right - PAGE.left) / 5, "x");
const page = (lines: PdfLine[], graphics: PdfGraphic[] = []): PdfPage => ({ width: PAGE.width, height: PAGE.height, lines, graphics });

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

test("a note cited in a title stands right below it, and leaves no number in the title", async () => {
  const title = line("The Support", 100, { size: 16, bold: true });
  const raised = line("1", 94, { size: 9, x: title.box.x1, bold: true }).runs[0]!;
  const rule: PdfGraphic = { kind: "stroke", box: { x0: PAGE.left, x1: 120, y0: 520, y1: 521 } };
  const note: PdfLine = { ...line("The thanks.", 535, { size: 7, x: 58 }), runs: [line("1", 533, { size: 5 }).runs[0]!, line("The thanks.", 535, { size: 7, x: 58 }).runs[0]!] };
  const text = Array.from({ length: 12 }, (_, i) => line(full("Many words of text come here "), 130 + i * 12));
  const book = await read([page([{ ...title, runs: [...title.runs, raised] }, ...text, note], [rule])]);
  assert.deepEqual(book.chapters.map((c) => c.title), ["The Support"]);
  assert.deepEqual(blocksOf(book).map((b) => b.kind), ["footnote", "paragraph"]);
  // A power is none, though nothing else cites the note.
  const size = line("The size of R", 100, { size: 16, bold: true });
  const power = line("2", 94, { size: 9, x: size.box.x1, bold: true }).runs[0]!;
  const second: PdfLine = { ...note, runs: [line("2", 533, { size: 5 }).runs[0]!, note.runs[1]!] };
  assert.deepEqual((await read([page([{ ...size, runs: [...size.runs, power] }, ...text, second], [rule])])).chapters.map((c) => c.title), ["The size of R2"]);
});

test("a paragraph goes on over a page break, past the note it cites", async () => {
  const cite = line(full("A claim that needs support").slice(0, 58), 500);
  const raised = { ...line("1", 497, { size: 6, x: 340 }).runs[0]! };
  const rule: PdfGraphic = { kind: "stroke", box: { x0: PAGE.left, x1: 120, y0: 520, y1: 521 } };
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

test("where no paragraph is set in, one goes on over a page break below a sentence that ends at the very edge", async () => {
  const first = (end: string) => page([...Array.from({ length: 6 }, (_, i) => line(full("Some text that fills its lines "), 100 + i * 12)), line(end, 172)]);
  const next = page([line(full("It is not done here"), 76), line("but there.", 88)]);
  const count = async (end: string) => blocksOf(await read([first(end), next])).length;
  assert.equal(await count(`${full("and goes on").slice(0, 59)}.`), 1);
  assert.equal(await count(`${full("and goes on").slice(0, 58)}.`), 2);
});

test("where new paragraphs are set in, a full line at the top of a page goes on, however many references there are", async () => {
  const indented = Array.from({ length: 4 }, (_, i) => [line(full("A thought that opens").slice(0, 57), 100 + i * 72, { x: 65 }), ...[1, 2, 3, 4].map((n) => line(full("and goes on "), 100 + i * 72 + n * 12)), line("until it ends.", 160 + i * 72)]).flat();
  const references = Array.from({ length: 20 }, (_, i) => line(`Author ${i}, 1984.`, 130 + i * 11, { size: 8 }));
  const pages = [
    page([...indented, line(full("A last one that opens").slice(0, 57), 388, { x: 65 }), line(`${full("and goes on").slice(0, 59)}.`, 400)]),
    page([line(full("It is not done here"), 76), line("but there.", 88), ...references]),
  ];
  const texts = blocksOf(await read(pages)).map(blockText);
  assert.match(texts[4]!, /^A last one .*It is not done here.*but there\.$/);
});

test("a scanned PDF is refused, and a book without headings is one chapter", async () => {
  const scan = page([], [{ kind: "image", box: { x0: 0, y0: 0, x1: PAGE.width, y1: 600 } }]);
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

test("a running head goes as well where a small sheet is printed on a large one", async () => {
  // At 17 % of the height.
  const book = await read(Array.from({ length: 8 }, (_, i) => page([
    line(`${i + 1}`, 102), line(i % 2 ? "THE TITLE OF ALL OF IT" : "A. WRITER", 102, { x: 150, size: 9 }),
    line(full(`Opening words of page ${i} `), 126), line(full("and more of them "), 138), line("which end here.", 150),
  ])));
  assert.ok(!blocksOf(book).map(blockText).some((text) => /THE TITLE|WRITER/.test(text)));
});

test("the titles of slides stay, though several are the same and all stand at one height", async () => {
  const titles = ["Aims", "Method", "Method", "Results", "Results", "Results", "Results", "Outlook"];
  for (const y of [45, 90]) {
    const book = await read(titles.map((title, i) => page([line(title, y, { size: 20 }), line(full(`What slide ${"ABCDEFGH"[i]} says `), 200), line("ends here.", 214)])));
    assert.deepEqual(book.chapters.map((c) => c.title), titles);
  }
});

/** Pages that open and end with the given lines, and hold prose in between. */
const pagesWith = (count: number, extra: (n: number) => { top?: PdfLine[]; bottom?: PdfLine[] }) => Array.from({ length: count }, (_, i) => {
  const { top = [], bottom = [] } = extra(i + 1);
  return page([...top, line(full(`Opening words of page ${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i % 26]} `), 120), line("which end here.", 134), ...bottom]);
});

test("footnotes that count along with the pages stay, and the page numbers go", async () => {
  const words = ["As the letters say.", "Told by a neighbour.", "The count is uncertain.", "Nobody else saw it.", "Lost since."];
  const note = (n: number): PdfLine => ({ ...line(words[n - 1]!, 560, { size: 7, x: 56 }), runs: [line(String(n), 557, { size: 5 }).runs[0]!, line(` ${words[n - 1]}`, 560, { size: 7, x: 53 }).runs[0]!] });
  for (const numbered of [true, false]) {
    const pages = pagesWith(40, (n) => ({
      top: numbered ? [line(String(n), 30, { x: n % 2 ? 340 : PAGE.left })] : [],
      bottom: n >= 10 && n < 15 ? [note(n - 9)] : [],
    }));
    const blocks = blocksOf(await read(pages));
    assert.deepEqual(blocks.filter((b) => b.kind === "footnote").map((b) => b.items[0]!.text), words);
    assert.ok(!blocks.some((b) => /^\d+$/.test(blockText(b))));
  }
});

test("numbered headings at the top of the pages stay, whether the pages are numbered or not", async () => {
  const titles = ["Introduction", "Methods", "Results", "Discussion", "Outlook"];
  const heading = (n: number) => line(`${n} ${titles[n - 1]}`, 60, { bold: true });
  for (const number of [[], [line("#", 570, { x: 200 })]]) {
    const pages = pagesWith(5, (n) => ({ top: [heading(n)], bottom: number.map(() => line(String(n), 570, { x: 200 })) }));
    const book = await read(pages);
    const texts = [...book.chapters.flatMap((c) => [c.title, ...c.sections.map((s) => s.title)]), ...blocksOf(book).map(blockText)];
    for (const title of titles) assert.ok(texts.some((t) => t?.includes(title)), `${title} is missing`);
    assert.ok(!texts.some((t) => /^\d+$/.test(t ?? "")));
  }
});

test("text at the top of a page stays, though the brackets of a table on one page or a repeated line on others are at the same height", async () => {
  const bracket = (x: number) => line("[", 50, { x });
  const pages = pagesWith(8, (n) => ({ top: n === 8 ? Array.from({ length: 14 }, (_, i) => bracket(60 + i * 20)) : [line(full(`Page ${"ABCDEFG"[n - 1]} opens with its own words `), 50), line(full("and goes on here "), 62)] }));
  assert.equal(blocksOf(await read(pages)).map(blockText).join("\n").match(/opens with its own words/g)?.length, 7);
  const headed = pagesWith(8, (n) => ({ top: [n === 4 ? line(full("This page has no running head "), 50) : line("MY BOOK", 50), line(full("and goes on here "), 62)] }));
  const texts = blocksOf(await read(headed)).map(blockText).join("\n");
  assert.ok(/has no running head/.test(texts) && !/MY BOOK/.test(texts), texts);
});

test("a running head that is on one page only goes when it stands where the others do", async () => {
  const heads = ["ON RIVERS", "ON RIVERS", "ON LAKES", "ON SEAS", "ON SEAS", "ON SEAS"];
  const pages = pagesWith(6, (n) => ({ top: [line(`${n + 20} ${heads[n - 1]}`, 66)] }));
  assert.ok(!/ON (?:RIVERS|LAKES|SEAS)/.test(blocksOf(await read(pages)).map(blockText).join("\n")));
});

test("rows of tables at the same height of several pages stay where a line of the text is above them", async () => {
  const cell = (text: string, y: number, x: number) => line(text, y, { x });
  const row = (y: number, ...cells: string[]) => cells.map((text, i) => cell(text, y, 60 + i * 80));
  const pages = pagesWith(6, (n) => ({ top: n % 2 ? [] : [line(`The ${["old", "large", "last"][n / 2 - 1]} ones`, 38), ...row(50, "Model-5", `${n}.25`, "7.12"), ...row(62, "Model-1", "9.5", "3.1")] }));
  const texts = blocksOf(await read(pages)).map(blockText).join("\n");
  assert.equal(texts.match(/Model-5/g)?.length, 3, texts);
});

test("the number of a page goes where a figure reaches below it", async () => {
  const pages = pagesWith(6, (n) => ({ bottom: [line(String(n), 560, { x: 200 }), ...(n === 4 ? [line("Figure 1: It is large.", 575, { size: 8 })] : [])] }));
  assert.ok(!blocksOf(await read(pages)).some((b) => /\b4\b/.test(blockText(b))));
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

test("an accent over a tall letter is printed higher, and one without a character of its own becomes a mark", async () => {
  const raised = (sign: string, letter: string): PdfLine => {
    const [accent, text] = [line(sign, 98, { x: 51 }), line(letter, 100)];
    return { box: { ...text.box, y0: accent.box.y0 }, runs: [...accent.runs, ...text.runs] };
  };
  const found = blocksOf(await read([page([raised("ˆ", "Hopital is open"), line("and more.", 113)]), page([raised("˜", "Dx is small"), line("and more.", 113)])])).map(blockText).join(" ");
  assert.ok(found.includes("Ĥopital is open") && found.includes("D\u0303x is small"), found);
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

test("code and text in a frame stay text when their caption calls them a figure", async () => {
  const inFrame = async (lines: PdfLine[], graphics: PdfGraphic[]) => {
    const blocks = blocksOf(await read([page([
      line(full("Some words of prose before it "), 86), line("and their end.", 100), ...lines,
      line("Figure 1.2: What it looks like.", 220, { x: 100 }), line(full("The text goes on "), 260), line("after it.", 274),
    ], graphics)]));
    assert.deepEqual([blocks.at(-2)!.kind, blocks.at(-2)!.label, blockText(blocks.at(-2)!)], ["caption", "Figure 1.2", "What it looks like."]);
    return blocks.slice(1, -2).map((b) => [b.kind, blockText(b)]);
  };
  const box = { x0: PAGE.left, x1: PAGE.right, y0: 130, y1: 200 };
  const code = [line("while busy():", 150, { mono: true, x: 60 }), line("wait()", 162, { mono: true, x: 80 }), line("rest()", 186, { mono: true, x: 60 })];
  const prose = [line("Take what you need and", 150, { x: 80 }), line("leave the rest here.", 164, { x: 80 })];
  const edges = [{ ...box, y1: 131 }, { ...box, y0: 199 }, { ...box, x1: 51 }, { ...box, x0: 349 }];
  const strips = Array.from({ length: 5 }, (_, i) => ({ ...box, y0: 130 + i * 14, y1: 144 + i * 14 }));
  const fill = (b: PdfGraphic["box"]): PdfGraphic => ({ kind: "fill", box: b });
  const stroke = (b: PdfGraphic["box"]): PdfGraphic => ({ kind: "stroke", box: b });

  assert.deepEqual(await inFrame(code, [fill(box)]), [["code", "while busy():\n    wait()\n\nrest()"]]);
  assert.deepEqual(await inFrame(code, edges.map(fill)), [["code", "while busy():\n    wait()\n\nrest()"]]);
  assert.match((await inFrame(code, strips.map(fill))).flat().join("\n"), /while busy\(\):[^]*wait\(\)[^]*rest\(\)/);
  assert.deepEqual(await inFrame(prose, [fill(box)]), [["box", "Take what you need and leave the rest here."]]);
  assert.match((await inFrame(prose, [stroke(box)])).flat().join("\n"), /Take what you need and[^]*leave the rest here\./);
  assert.match((await inFrame(prose.map((l) => ({ ...l, runs: l.runs.map((r) => ({ ...r, size: 7 })) })), [stroke(box)])).flat().join("\n"), /Take what you need/);

  // Single letters and numbers are labels, and so are words with anything else drawn beside them.
  assert.deepEqual(await inFrame([line("x", 150, { x: 80 }), line("5", 164, { x: 120 })], [fill(box), stroke(box)]), []);
  assert.deepEqual(await inFrame(prose, [fill(box), stroke({ x0: 90, x1: 200, y0: 170, y1: 190 })]), []);
  assert.deepEqual(await inFrame(code, [fill(box), { kind: "image", box: { x0: 150, x1: 300, y0: 140, y1: 190 } }]), []);
  assert.deepEqual(await inFrame(code, [{ kind: "image", box }]), []);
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
  Array.from({ length: count }, (_, i) => ({ kind: "fill", box: { x0: PAGE.left, x1: PAGE.right, y0: from + i * 12, y1: from + (i + 1) * 12 } }));
/** On line `n` of such a background, `indent` points from its edge. */
const code = (text: string, from: number, n: number, indent = 0) => line(text, from + n * 12 + 9, { mono: true, x: PAGE.left + indent });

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

test("a table that goes on over a page break is one, without the words that say so", async () => {
  const rule = (y: number): PdfGraphic => ({ kind: "stroke", box: { x0: PAGE.left, x1: PAGE.right, y0: y, y1: y + 1 } });
  const row = (y: number, name: string, year: string) => [line(name, y, { x: 62 }), line(year, y, { x: 300 })];
  const part = (caption: string, more: PdfLine[], ...names: string[]) => page(
    [line(caption, 60, { size: 9 }), ...row(90, "Name", "Year"), ...names.flatMap((name, i) => row(108 + i * 12, name, `184${i}`)), ...more, ...Array.from({ length: 12 }, (_, i) => line(full("Usual text."), 300 + i * 12))],
    [rule(78), rule(95), rule(150)],
  );
  const tables = async (again: string) => blocksOf(await read([part("Table 3. Names and years.", [line("Continued on next page", 144, { x: 180 })], "Ada", "Charles", "Mary"), part(again, [], "Annabella", "Luigi", "Augustus")]))
    .filter((b) => b.kind !== "paragraph").map((b) => (b.kind === "table" ? b.items.map((i) => i.text).join("/").replace(/[^\p{L}/]+/gu, "") : `${b.label} ${blockText(b)}`));
  assert.deepEqual(await tables("Table 3. (continued)"), ["Table 3 Names and years.", "NameYear/Ada/Charles/Mary/Annabella/Luigi/Augustus"]);
  assert.equal((await tables("Table 4. More names and years.")).length, 4);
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

/** As wide as a slide. */
const slide = (lines: PdfLine[]): PdfPage => ({ ...page(lines), width: 800 });

test("the titles of slides stay where they are only a little larger than the text, and a name on all of them goes", async () => {
  const titles = ["Aims", "Method", "Method", "Results", "Results", "Results", "Results", "Results"];
  const body = (i: number) => [line(`What slide ${"ABCDEFGH"[i]} says to us all`, 200, { size: 20 }), line("is that it ends here.", 226, { size: 20 })];
  for (const make of [page, slide]) {
    const shown = make === page ? [...titles.slice(0, 6), "Outlook", "Thanks"] : titles;
    const book = await read(shown.map((title, i) => make([line(title, 50, { size: 24 }), ...body(i)])));
    const texts = blocksOf(book).map(blockText).join(" ");
    for (const title of new Set(shown)) assert.equal(texts.split(title).length, shown.filter((other) => other === title).length + 1, title);
  }
  const named = await read(titles.map((_, i) => slide([line("The river group", 50, { size: 24 }), ...body(i)])));
  assert.ok(!/The river group/.test(blocksOf(named).map(blockText).join(" ")));
});

test("running heads that are larger than the text go, also where they change with the chapter", async () => {
  const names = ["The Mill", "The River", "The Sea"];
  for (const left of [[], [line("A Book of Water", 50, { size: 13 })]]) {
    const pages = Array.from({ length: 12 }, (_, i) => page([...left, line(names[Math.floor(i / 4)]!, 50, { size: 13, x: 250 }), ...[90, 102, 114].map((y) => line(full(`Words of page ${"ABCDEFGHIJKL"[i]} `), y))]));
    const book = await read(pages);
    assert.ok(!book.chapters.some((c) => c.title) || book.chapters.length === 1, book.chapters.map((c) => c.title).join(" | "));
    assert.ok(!/The Mill|Book of Water/.test(blocksOf(book).map(blockText).join(" ")));
  }
});

test("large titles with a number at the top of each page or of every third one stay", async () => {
  const body = (i: number) => [90, 102, 114].map((y) => line(full(`Words of page ${"ABCDEFGHIJKL"[i]} `), y));
  const lessons = await read(Array.from({ length: 6 }, (_, i) => page([line(`Lesson ${i + 1}`, 50, { size: 20 }), ...body(i)])));
  assert.deepEqual(lessons.chapters.map((c) => c.title), [1, 2, 3, 4, 5, 6].map((n) => `Lesson ${n}`));
  const parts = ["Reading", "Grammar", "Words"];
  const book = await read(Array.from({ length: 9 }, (_, i) => page([line(parts[i % 3]!, 50, { size: 20 }), ...body(i)])));
  assert.deepEqual(book.chapters.map((c) => c.title), [...parts, ...parts, ...parts]);
});

test("the first of several large titles stays where the file has a title of its own", async () => {
  const body = (i: number) => [90, 102, 114].map((y) => line(full(`Words of page ${"ABCDEF"[i]} `), y));
  const book = await read(Array.from({ length: 6 }, (_, i) => page([line(`Lesson ${i + 1}`, 50, { size: 20 }), ...body(i)])), { title: "Workbook" });
  assert.deepEqual(book.chapters.map((c) => c.title), [1, 2, 3, 4, 5, 6].map((n) => `Lesson ${n}`));
});

test("a large line that says it counts the pages goes, and the last lines of a text that end in numbers stay", async () => {
  const body = (i: number, from: number) => [0, 12, 24].map((down) => line(full(`Words of page ${"ABCDEF"[i]} `), from + down));
  const counted = await read(Array.from({ length: 6 }, (_, i) => page([line(`Page ${i + 1}`, 50, { size: 14 }), ...body(i, 95)])));
  assert.ok(!counted.chapters.some((c) => /Page/.test(c.title ?? "")));
  const ends = ["The wind moved it to setting 1", "For small ones choose setting 2", "Let it cool before setting 3"];
  const texts = blocksOf(await read(ends.map((end, i) => page([...body(i, 440), line(end, 489)])))).map(blockText).join(" ");
  for (const end of ends) assert.ok(texts.includes(end), end);
});

test("a label that is set in keeps the text beside it, alone and where that goes on below", async () => {
  const body = (y: number) => [0, 12, 24].map((down) => line(full("Words of the page "), y + down));
  const small = (text: string, y: number, x: number) => line(text, y, { x, size: 9 });
  const book = await read([page([...body(60), small("Name", 120, 92), small("The model of the mill", 120, 130), small("Year", 131, 92), small("It is from the spring", 131, 130), ...body(170),
    small("Use", 220, 96), small("It is meant for the wind", 220, 130), small("and for the water.", 231, 130), ...body(270)])]);
  const texts = blocksOf(book).map(blockText);
  for (const text of ["Name The model of the mill", "Year It is from the spring", "Use It is meant for the wind and for the water."]) assert.ok(texts.includes(text), texts.join(" | "));
});

test("the titles of slides stay where they are in bold and make up a good part of the letters", async () => {
  const titles = ["The mill and the river", "The stones of the mill", "The wheel of the mill", "The people of the mill"];
  const book = await read(titles.map((title, i) => page([line(title, 60, { size: 11.5, bold: true, x: 75 }), line(`A few words on it, part ${"ABCD"[i]}`, 120), line("and some more of them", 150)])));
  const found = book.chapters.flatMap((c) => [c.title, ...c.sections.map((s) => s.title)]);
  for (const title of titles) assert.ok(found.includes(title), found.join(" | "));
});
