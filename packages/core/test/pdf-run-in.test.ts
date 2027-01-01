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
