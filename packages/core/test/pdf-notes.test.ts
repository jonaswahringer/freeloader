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
