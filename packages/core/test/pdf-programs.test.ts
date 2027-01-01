import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfGraphic, type PdfLine } from "../src/index.ts";
import { blocksOf, line, PAGE, spansOf, valid } from "./helpers.ts";

const TEXT = Array.from({ length: 12 }, (_, i) => line("usual text of the page ".padEnd(60, "x"), 300 + i * 12));
const rule = (y: number): PdfGraphic => ({ kind: "stroke", box: { x0: PAGE.left, x1: PAGE.right, y0: y, y1: y + 0.5 } });

async function read(lines: PdfLine[], graphics: PdfGraphic[]) {
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ width: PAGE.width, height: PAGE.height, lines: [...lines, ...TEXT], graphics }), drawing: async () => "<svg/>", close: () => {} }) };
  return blocksOf(valid(await importPdf(new Uint8Array([1]), engine)));
}
const code = (blocks: Awaited<ReturnType<typeof read>>) => blocks.filter((b) => b.kind === "code");

const [base, raised] = [line("add x", 130, { x: 95 }), line("2", 126, { x: 120, size: 7 })];
const STEPS = [line("1: for all numbers do", 118), line("2:", 130), { box: { ...base.box, x1: raised.box.x1 }, runs: [...base.runs, ...raised.runs] }, line("3: end for", 142)];

test("programs: an algorithm between lines is one block with its indents and raised signs", async () => {
  const blocks = await read([line("Algorithm 1 A sum of squares", 100), ...STEPS], [rule(88), rule(105), rule(148)]);
  const [program, ...others] = code(blocks);
  assert.deepEqual(others, []);
  assert.deepEqual(program!.items.map((i) => i.text), ["1: for all numbers do", "2:       add x2", "3: end for"]);
  assert.deepEqual(spansOf(program!), ["superscript:2"]);
  assert.ok(blocks.some((b) => b.items.some((i) => i.text.includes("A sum of squares"))));
  assert.ok(!blocks.some((b) => b.kind === "paragraph" && /end for/.test(b.items[0]!.text)));
});

test("programs: a listing between lines is found by its caption, and a sentence about one is none", async () => {
  const lines = [...STEPS, line("Listing 1: A sum of squares", 160)];
  assert.equal(code(await read(lines, [rule(105), rule(148)])).length, 1);
  assert.equal(code(await read([line("Algorithm 1 needs a while.", 100), ...STEPS], [])).length, 0);
});
