import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type PdfEngine, type PdfGraphic, type PdfLine, type PdfPage } from "../src/index.ts";
import { blocksOf, line, PAGE, valid } from "./helpers.ts";

/** Words up to the edge, as in a justified line. */
const fill = (text: string, size = 10) => text.padEnd((PAGE.right - PAGE.left) / (size / 2), "x");
/** Twelve full lines that end at 232. */
const USUAL = Array.from({ length: 12 }, (_, i) => line(fill("usual text "), 100 + i * 12));
const rule = (y: number, x0: number = PAGE.left, x1 = 120): PdfGraphic => ({ kind: "stroke", box: { x0, x1, y0: y, y1: y + 0.5 } });

async function read(...pages: { lines: PdfLine[]; graphics?: PdfGraphic[] }[]): Promise<string[]> {
  const all: PdfPage[] = pages.map(({ lines, graphics = [] }) => ({ width: PAGE.width, height: PAGE.height, lines, graphics }));
  const engine: PdfEngine = { open: async () => ({ pageCount: all.length, page: async (i) => all[i]!, drawing: async () => "<svg/>", close: () => {} }) };
  const blocks = blocksOf(valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" })));
  return blocks.map((b) => `${b.kind} ${blockText(b).replace(/(usual text )?x{2,}/g, "…")}`);
}

test("notes: small print far below the text is a note, with no number and no line above it", async () => {
  const note = line("Written in the summer.", 500, { size: 9 });
  assert.deepEqual((await read({ lines: [...USUAL, line("The end.", 244), note] })).slice(1), ["footnote Written in the summer."]);
  assert.deepEqual((await read({ lines: [...USUAL, line("The end.", 244), line("Written in the summer.", 256, { size: 9 })] })).filter((t) => t.startsWith("footnote")), []);
});

test("notes: a sentence goes on at the top of the next page, past a note that nobody cites", async () => {
  const note = line("Written in the summer.", 500, { size: 8 });
  const texts = await read({ lines: [...USUAL, note], graphics: [rule(488)] }, { lines: [line("goes on here.", 100)] });
  assert.equal(texts.length, 2);
  assert.match(texts[0]!, /^paragraph .*goes on here\.$/);
  assert.equal(texts[1], "footnote Written in the summer.");
});

test("notes: a short line with others beside it belongs to a table, and begins no notes", async () => {
  const cells = [line("3", 250, { size: 8 }), line("4", 250, { size: 8, x: 200 })];
  const texts = await read({ lines: [...USUAL, ...cells], graphics: [rule(239, PAGE.left, 100), rule(239, 190, 240)] });
  assert.deepEqual(texts.filter((t) => t.startsWith("footnote")), []);
});

test("captions: in the size of the text, with a dash, or under a label of their own", async () => {
  const after = Array.from({ length: 3 }, (_, i) => line(fill("usual text "), 400 + i * 12));
  const texts = await read(
    { lines: [...USUAL, line("Table 1 – Results of the survey", 270), ...after] },
    { lines: [...USUAL, line("TABLE II", 270, { size: 8 }), line("RESULTS OF THE SURVEY", 282, { size: 6.4 }), ...after] },
    { lines: [...USUAL, line("Fig 3. A map", 270), ...after] },
    { lines: [...USUAL, line("Fig. 4.— A plan", 270), ...after] },
    { lines: [...USUAL, line("Table 1 shows what we found.", 270), ...after] },
  );
  assert.deepEqual(texts.filter((t) => t.startsWith("caption")), ["caption Results of the survey", "caption RESULTS OF THE SURVEY", "caption A map", "caption A plan"]);
});

test("a sentence goes on past the words of a figure with a caption, and not past a heading or another text", async () => {
  const top = (...lines: PdfLine[]) => read({ lines: USUAL }, { lines: [...lines, line("goes on here.", 300)] });
  const isJoined = (texts: string[]) => /goes on here/.test(texts[0]!);
  assert.ok(isJoined(await top(line("width of the box", 100, { size: 7, x: 120 }), line("height", 130, { size: 7, x: 200 }), line("Figure 1: A box", 160, { size: 9 }))));
  assert.ok(!isJoined(await top(line("2. Methods", 100, { size: 16, bold: true }))));
  assert.ok(!isJoined(await top(line("Another text that has its own end.", 100))));
});

test("the colour of the whole page is no panel, and a large running head a little lower than usual is no heading", async () => {
  const page = (n: number) => ({ lines: [line("The stars above us", 85, { size: 12, x: 200, italic: true }), ...USUAL.map((l) => line(`${n}${l.runs[0]!.text.slice(1)}`, l.runs[0]!.baseline + 20))], graphics: [{ kind: "fill" as const, box: { x0: 0, x1: PAGE.width, y0: 0, y1: PAGE.height } }] });
  const texts = await read(page(1), page(2), page(3));
  assert.deepEqual(texts.filter((t) => !t.startsWith("paragraph") || t.includes("stars")), []);
});

test("notes: the print at the foot of the first page is notes, and so is a marked one below another", async () => {
  const note = (text: string, y: number) => line(text, y, { size: 9 });
  const body = [...USUAL, line("The text ends.", 244)];
  const foot = [note("The first author works in the north.", 280), note("The second one works in the south,", 290), note("where the days are long.", 300), note("Both can be reached by post.", 310), note("Copies are free.", 320)];
  const footnotes = (texts: string[]) => texts.filter((t) => t.startsWith("footnote")).length > 0;
  assert.ok(footnotes(await read({ lines: [...body, ...foot] })));
  assert.ok(!footnotes(await read({ lines: USUAL }, { lines: [...body, ...foot] })));
});

test("captions: a wide space after a sentence does not end one", async () => {
  const [first, second] = [line("Here are the stars. ", 282, { size: 9 }), line("The large one is ours.", 282, { size: 9, x: 200 })];
  const row: PdfLine = { box: { ...first.box, x1: second.box.x1 }, runs: [...first.runs, ...second.runs] };
  const texts = await read({ lines: [...USUAL, line("Figure 1. A map of the sky", 271, { size: 9 }), row, line("It is drawn by hand.", 293, { size: 9 }), line("The text goes on.", 330)] });
  assert.ok(texts.some((t) => t.startsWith("caption") && /stars\.\s+The large one is ours\. It is drawn by hand\.$/.test(t)), texts.join("\n"));
});

test("notes: in a list in small type as a whole, a line that begins with a number is no note", async () => {
  const small = Array.from({ length: 6 }, (_, i) => ({ number: line(`${i + 1}`, 100 + i * 10, { size: 6 }), name: line("Institute of the stars and the planets", 100 + i * 10, { size: 8, x: PAGE.left + 6 }) }))
    .map(({ number, name }) => ({ box: { ...name.box, x0: PAGE.left }, runs: [...number.runs, ...name.runs] }));
  const texts = await read({ lines: USUAL }, { lines: USUAL }, { lines: small });
  assert.deepEqual(texts.filter((t) => t.startsWith("footnote")), []);
});

test("notes: the usual size is known although it is rounded in several ways", async () => {
  const sizes = [10.8, 10.9, 11];
  const body = Array.from({ length: 12 }, (_, i) => line(fill("usual text ", 11), 100 + i * 13, { size: sizes[i % 3]! }));
  const small = Array.from({ length: 5 }, (_, i) => line(fill("1 usual text ", 9), 300 + i * 11, { size: 9 }));
  const texts = await read({ lines: [...body, ...small], graphics: [rule(288)] });
  assert.deepEqual(texts.map((t) => t.split(" ")[0]), ["paragraph", "footnote"]);
});

test("notes: in small type at the foot, a sign before a capital opens a note, and a raised sign names it", async () => {
  const small = (text: string, y: number) => line(text, y, { size: 8 });
  const cited = line("The end of it all", 244);
  const mark = line("‡", 241, { size: 6, x: cited.box.x1 });
  const end: PdfLine = { box: { ...cited.box, x1: mark.box.x1 }, runs: [...cited.runs, ...mark.runs] };
  const notes = [small("‡ It is a general fact that the stars,", 262), small("§ 3 and all after it say so, are far.", 271), small("∗The sun is near.", 280)];
  const texts = await read({ lines: [...USUAL, end, ...notes] });
  assert.deepEqual(texts.slice(1), ["footnote It is a general fact that the stars, § 3 and all after it say so, are far.", "footnote The sun is near."]);
});

test("notes: they can stand above a drawing at the foot of a page, and not in the middle of the text", async () => {
  const note = (n: string, text: string, y: number): PdfLine => {
    const [number, words] = [line(n, y - 3, { size: 6 }), line(text, y, { size: 8, x: PAGE.left + 3 })];
    return { box: { ...words.box, x0: PAGE.left }, runs: [...number.runs, ...words.runs] };
  };
  const notes = [note("8", "Made in the north.", 260), note("9", "Made in the south.", 270)];
  const drawing: PdfGraphic = { kind: "fill", box: { x0: 100, y0: 300, x1: 300, y1: 400 } };
  const figure = { lines: [...USUAL, ...notes, line("Figure 1: A box.", 420, { size: 8 })], graphics: [drawing] };
  const isNote = (text: string) => text.startsWith("footnote");
  assert.deepEqual((await read(figure)).filter(isNote), ["footnote Made in the north.", "footnote Made in the south."]);
  assert.deepEqual((await read({ lines: [...USUAL, ...notes, ...USUAL.map((l, i) => line(l.runs[0]!.text, 300 + i * 12))] })).filter(isNote), []);
});

test("notes: small print with a line as wide as itself between its rows is a table", async () => {
  const cells = (y: number, ...texts: string[]) => texts.map((text, i) => line(text, y, { size: 8, x: 100 + i * 80 }));
  const lines = [...USUAL, ...cells(500, "", "Low", "High").slice(1), ...cells(514, "Costs", "105", "88"), ...cells(524, "Demand", "11", "25")];
  const texts = await read({ lines: USUAL }, { lines, graphics: [rule(490, 90, 300), rule(504, 90, 300), rule(528, 90, 300)] });
  assert.deepEqual(texts.map((t) => t.split(" ")[0]), ["paragraph", "table"]);
});

test("notes: a power in a title is not the number of a note", async () => {
  const join = (...parts: PdfLine[]): PdfLine => ({ box: { ...parts[0]!.box, x1: parts.at(-1)!.box.x1 }, runs: parts.flatMap((part) => part.runs) });
  const raise = (before: string, y: number, size: number, bold = false) => { const first = line(before, y, { size, bold }); return join(first, line("4", y - 4, { size: size * 0.6, bold, x: first.box.x1 })); };
  const note = line("4", 496, { size: 5 });
  const texts = await read({
    lines: [raise("1. Why f(x)", 60, 14, true), ...USUAL, raise("It was found by us", 250, 10), join(note, line(" In the summer.", 500, { size: 8, x: note.box.x1 }))],
    graphics: [rule(486)],
  });
  assert.deepEqual(texts.slice(-2), ["paragraph It was found by us4", "footnote In the summer."]);
});
