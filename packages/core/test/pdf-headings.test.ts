import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { line, PAGE, valid } from "./helpers.ts";

const full = (text: string, y: number): PdfLine => line(text.padEnd(60, " word"), y);
const bold = (text: string, y: number): PdfLine => line(text, y, { bold: true });

/** The titles of a page, those of sections inside a chapter set in. */
async function titles(lines: PdfLine[]): Promise<string[]> {
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ ...PAGE, lines, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const book = valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" }));
  return book.chapters.flatMap((c) => [c.title ?? "", ...c.sections.filter((s) => s.title).map((s) => `  ${s.title}`)]);
}

/** Three sections in bold, with lines after the title of the second. */
const paper = (names: [string, string, string], middle: PdfLine[]): PdfLine[] => [
  bold(names[0], 60), full("The first text", 84), full("goes on", 96), bold(names[1], 130), ...middle,
  bold(names[2], 400), full("The last text", 424), full("goes on", 436),
];
const names: [string, string, string] = ["1. Introduction", "2. Methods", "3. Results"];

test("headings: a title right below another one is its own", async () => {
  const found = await titles(paper(names, [bold("2.1. Samples", 143.5), full("All of them", 170), full("were new", 182)]));
  assert.ok(found.includes("  2.1. Samples"), found.join(" | "));
});

test("headings: a title can open with a sign and a hyphen", async () => {
  const found = await titles(paper(names, [full("Some text", 154), full("goes on", 166), bold("2.1. h-spherical waves", 200), full("They are", 224), full("round", 236)]));
  assert.ok(found.includes("  2.1. h-spherical waves"), found.join(" | "));
});

test("headings: below titles in capitals, the same type in small letters is a title too where it stands apart", async () => {
  const capitals: [string, string, string] = ["1. INTRODUCTION", "2. METHODS", "3. RESULTS"];
  const small = (gap: number) => titles(paper(capitals, [full("Some text", 154), full("goes on", 166), bold("Samples of water", 166 + gap), full("They are", 166 + 2 * gap), full("clear", 178 + 2 * gap)]));
  assert.ok((await small(24)).includes("  Samples of water"));
  assert.ok(!(await small(13)).includes("  Samples of water"));
});

test("headings: a usual title in the middle of an empty stretch needs no type of its own", async () => {
  const middle = (y: number) => line("Acknowledgement", y, { x: 162.5 });
  const end = (y: number) => [full("We thank all", y), full("of them", y + 12)];
  assert.ok((await titles([...paper(names, []), middle(470), ...end(494)])).includes("Acknowledgement"));
  assert.ok(!(await titles([...paper(names, []), middle(448), ...end(460)])).includes("Acknowledgement"));
});
