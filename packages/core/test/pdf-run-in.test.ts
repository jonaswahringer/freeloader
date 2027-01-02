import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { line, PAGE, valid } from "./helpers.ts";

/** A title in bold with text after it that fills the line. */
function runIn(title: string, text: string, y: number): PdfLine {
  const first = line(title, y, { bold: true });
  const rest = line(` ${text}`.padEnd((PAGE.right - first.box.x1) / 5, "x"), y, { x: first.box.x1 });
  return { box: { ...first.box, x1: rest.box.x1 }, runs: [...first.runs, ...rest.runs] };
}

/** The sections of a document with three numbered ones, each with its text. */
const outline = (...middle: PdfLine[]) => sections(["1.", "2.", "3."], middle);

async function sections(numbers: [string, string, string], middle: PdfLine[]): Promise<string[]> {
  const big = (text: string, y: number) => line(text, y, { size: 14, bold: true });
  const lines = [big(`${numbers[0]} Introduction`, 60), line("Some text comes first.", 90), ...middle, big(`${numbers[1]} Methods`, 300), line("More text here.", 330), big(`${numbers[2]} Results`, 400), line("The last text.", 430)];
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ ...PAGE, lines, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const book = valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" }));
  return book.chapters.flatMap((c) => c.sections.map((s) => `${s.title || c.title}: ${s.blocks.map(blockText).join(" / ").replace(/x{2,}/g, "")}`));
}

test("run-in titles: the title is a heading, and the text after it a paragraph", async () => {
  const found = await outline(runIn("1.1. Main results.", "The first of them", 130), line("goes on here.", 142), runIn("1.2. Outline.", "The rest", 180), line("is short.", 192));
  assert.deepEqual(found.slice(1, 3), ["1.1. Main results.: The first of them goes on here.", "1.2. Outline.: The rest is short."]);
});

test("run-in titles: a number can end with a bracket where the lines below start at the edge", async () => {
  const found = await sections(["I.", "II.", "III."], [runIn("1) Sources:", "We took", 154), line("them from a book.", 166), runIn("2) Size:", "There are", 178), line("four of them.", 190)]);
  assert.deepEqual(found.slice(1, 3), ["1) Sources:: We took them from a book.", "2) Size:: There are four of them."]);
});

test("run-in titles: theorems and the points of a list are none", async () => {
  const found = await outline(runIn("1.1. Theorem.", "All of them are", 130), line("the same.", 142), runIn("2) Speed.", "It is fast", 180), line("enough.", 192, { x: 62 }));
  assert.equal(found.length, 3);
});

test("run-in titles: a title can fill its line and end in the next one", async () => {
  const long = line("1.1. A title that needs more room than one line of this page has".padEnd((PAGE.right - PAGE.left) / 5, "y"), 130, { bold: true });
  const found = await outline(long, runIn("and ends here.", "The text", 142), line("goes on.", 154));
  assert.match(found[1]!, /^1\.1\. A title .* and ends here\.: The text goes on\.$/);
});

test("run-in titles: in small capitals, or with a dash in a document without numbers", async () => {
  const small = (title: PdfLine): PdfLine => ({ ...title, runs: title.runs.map((r) => (r.bold ? { ...r, bold: false, smallCapitals: true } : r)) });
  const found = await outline(small(runIn("1.1. Main results.", "The first of them", 130)), line("goes on here.", 142));
  assert.equal(found[1], "1.1. Main results.: The first of them goes on here.");
  const letter = ["Introduction", "Methods", "Conclusions"].flatMap((title, i) => [runIn(`${title}. –`, "In this letter", 100 + i * 60), line("we say more.", 112 + i * 60)]);
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ ...PAGE, lines: letter, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const book = valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" }));
  assert.deepEqual(book.chapters.map((c) => c.title), ["Introduction.", "Methods.", "Conclusions."]);
});

test("run-in titles: a number with two parts needs no full stop after it", async () => {
  const found = await outline(runIn("1.1 Main results.", "The first of them", 130), line("goes on here.", 142), runIn("1.2 Theorem.", "The rest", 180), line("is short.", 192));
  assert.deepEqual(found.slice(1, -2), ["1.1 Main results.: The first of them goes on here. / 1.2 Theorem. The rest is short."]);
});

test("run-in titles: a title that ends in its own type after a colon and a formula is whole", async () => {
  const formula = (x: number) => [...line("1.1 Proof of the bound: ", 130, { bold: true }).runs, ...line("d = 1 ", 130, { italic: true, x }).runs, ...line("case", 130, { bold: true, x: x + 30 }).runs];
  const title = line("1.1 Proof of the bound: ", 130, { bold: true });
  const found = await outline({ box: { ...title.box, x1: title.box.x1 + 50 }, runs: formula(title.box.x1) }, line("We take all of them at the same time,", 155), line("one of them after the other in a row,", 167), line("until the end.", 179), line("1.2 Outline", 210, { bold: true }), line("The rest is short.", 235));
  assert.match(found[1]!, /^1\.1 Proof of the bound: d = 1 case: We take all of them/);
});

test("run-in titles: one that fills its line, or whose text ends with a letter in its type, is a title too", async () => {
  const italic = (text: string, y: number) => line(text, y, { italic: true });
  const first = italic("1) Of the stars:", 130);
  const text = line(" We have set up a few of them as", 130, { x: first.box.x1 });
  const letter = line(" n", 130, { x: text.box.x1, italic: true });
  const mixed: PdfLine = { box: { ...first.box, x1: letter.box.x1 }, runs: [...first.runs, ...text.runs, ...letter.runs] };
  const found = await sections(["I.", "II.", "III."], [mixed, line("and they are all we need here.".padEnd(60, "x"), 142), line("The last one is not there.", 154), italic("2) Of the moons:", 166), line("They are as many as the stars.".padEnd(60, "x"), 178), line("None is missing.", 190)]);
  assert.deepEqual(found.map((s) => s.split(":")[0]!), ["I. Introduction", "1) Of the stars", "2) Of the moons", "II. Methods", "III. Results"]);
});

test("run-in titles: a point whose further lines hang below its text is none", async () => {
  const found = await sections(["I.", "II.", "III."], [runIn("A. Create a list.", "We took", 154), line("them from a book.", 166, { x: 62 }), runIn("B. Sort it.", "There are", 178), line("four of them.", 190, { x: 62 })]);
  assert.equal(found.length, 3, found.join(" | "));
});

test("run-in titles: words in bold that open paragraphs can hold digits, and labels are none", async () => {
  const open = (...titles: string[]) => outline(...titles.flatMap((title, i) => [runIn(title, "We use the following", 130 + i * 40), line("and go on.", 142 + i * 40)]));
  assert.equal((await open("Model-20 Details", "Model-50 Details", "Training")).length, 6);
  assert.equal((await open("Direct Method (DM)", "Inverse Weights (IW)", "Both (DR)")).length, 6);
  assert.equal((await open("Step", "Case", "Equation")).length, 3);
  assert.equal((await open("Program 2", "Program 4", "Algorithm 1")).length, 3);
});

test("run-in titles: below a title that fills its line, one with a number of its own is another", async () => {
  const bold = (text: string, y: number) => line(text, y, { bold: true });
  const long = "2. A long title with many more words, which ends at the edge";
  const lines = [bold("1. Introduction", 60), line("Some text comes first.", 90), bold(long, 150), runIn("3. Methods.", "This is printed once", 190), line("and goes on here.", 202), bold("4. Results", 260), line("The text before the last", 290), line("The last line.", 302)];
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ ...PAGE, lines, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const book = valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" }));
  const text = book.chapters.flatMap((c) => c.sections.flatMap((s) => s.blocks)).map(blockText).join(" ");
  assert.deepEqual(book.chapters.map((c) => c.title), ["1. Introduction", long, "3. Methods.", "4. Results"]);
  assert.equal(text.split("This is printed once").length, 2);
  assert.match(text, /The last line\.$/);
});
