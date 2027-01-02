import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { line, PAGE, valid } from "./helpers.ts";

const text = (y: number) => [0, 12, 24].map((down) => line("These words are the running text of the page around it.".padEnd((PAGE.right - PAGE.left) / 5, "x"), y + down));
/** A title in the middle of the page. */
const centred = (title: string, y: number, bold = false) => line(title, y, { bold, x: (PAGE.left + PAGE.right - title.length * 5) / 2 });

async function outline(...pages: PdfLine[][]): Promise<string[]> {
  const engine: PdfEngine = { open: async () => ({ pageCount: pages.length, page: async (i) => ({ ...PAGE, lines: pages[i]!, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const book = valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" }));
  return book.chapters.flatMap((c) => [...(c.title && c.title !== "book" ? [`1 ${c.title}`] : []), ...c.sections.flatMap((s) => (s.title ? [`${s.level + 1} ${s.title}`] : []))]);
}

test("quiet titles: several in capitals and in italics are sections, and the first look stands above the other", async () => {
  const pages = ["THE STARS", "THE PLANETS", "THE MOONS"].map((title, i) => [
    ...text(60), centred(title, 120), ...text(140), line(`What we saw in part ${i + 1}`, 200, { italic: true }), ...text(220),
  ]);
  assert.deepEqual(await outline(...pages), ["1 THE STARS", "2 What we saw in part 1", "1 THE PLANETS", "2 What we saw in part 2", "1 THE MOONS", "2 What we saw in part 3"]);
});

test("quiet titles: one of them, or sentences in italics above a formula, are none", async () => {
  const sentence = (y: number) => [line("Then all of them have the form", y, { italic: true }), line("M = a + b", y + 20, { x: 180 }), ...text(y + 40)];
  const pages = [[...text(60), line("A few words", 120, { italic: true }), ...text(140)], [...text(60), ...sentence(120)], [...text(60), ...sentence(120), ...sentence(240)]];
  assert.deepEqual(await outline(...pages), []);
});

test("titles of one size: those in capitals stand above the others", async () => {
  const title = (words: string, y: number) => line(words, y, { size: 12, bold: true });
  const pages = [[title("THE STARS", 60), ...text(80), title("The large ones", 150), ...text(170)], [title("THE MOONS", 60), ...text(80), title("The small ones", 150), ...text(170)]];
  assert.deepEqual(await outline(...pages), ["1 THE STARS", "2 The large ones", "1 THE MOONS", "2 The small ones"]);
});

test("titles of one size: where the introduction is in small letters, those in capitals are on its level", async () => {
  const title = (words: string, y: number) => line(words, y, { size: 12, bold: true });
  const pages = [[title("Introduction", 60), ...text(80), title("Related work", 150), ...text(170)], [title("METHODS", 60), ...text(80), title("RESULTS", 150), ...text(170)]];
  assert.deepEqual(await outline(...pages), ["1 Introduction", "1 Related work", "1 METHODS", "1 RESULTS"]);
});
