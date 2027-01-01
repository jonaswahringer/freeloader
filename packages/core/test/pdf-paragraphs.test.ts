import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { blocksOf, line, PAGE, valid } from "./helpers.ts";

/** Words up to an edge, as in a justified line. */
const fill = (text: string, x = PAGE.left, right = PAGE.right) => text.padEnd((right - x) / 5, "x");

async function read(...lines: PdfLine[]): Promise<string[]> {
  const usual = Array.from({ length: 12 }, (_, i) => line(fill("Usual text. "), 400 + i * 12));
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ ...PAGE, lines: [...lines, ...usual], graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const blocks = blocksOf(valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" })));
  return blocks.slice(0, -1).map((b) => `${b.kind} ${blockText(b).replace(/x{2,}/g, "…")}`);
}

test("paragraphs: a sentence goes on below a line that ends a little early, or under an indent", async () => {
  assert.deepEqual(await read(line(fill("One sentence that").slice(0, -4), 100), line("goes on here.", 112), line("Another one.", 124)), ["paragraph One sentence that… goes on here.", "paragraph Another one."]);
  assert.deepEqual(await read(line(fill("One sentence that"), 100), line("goes on here.", 112, { x: 62 })), ["paragraph One sentence that… goes on here."]);
});

test("paragraphs: below a full line that ends no sentence, a name or a sign goes on with it", async () => {
  assert.deepEqual(await read(line(fill("This was first shown by"), 100), line("Ada, and then by others.", 112, { x: 62 })), ["paragraph This was first shown by… Ada, and then by others."]);
});

test("paragraphs: a limit or a denominator between two lines cuts nothing", async () => {
  assert.deepEqual(await read(line(fill("All sums over the numbers"), 100), line("n+1", 107, { size: 7, x: 20 }), line("are finite.", 112)), ["paragraph All sums over the numbers… n+1 are finite."]);
});

test("paragraphs: a justified block that is set in from both sides is text and no verse", async () => {
  const [x, right] = [90, 300];
  const block = ["The block opens", "and has a few", "lines as long as", "each other"].map((text, i) => line(fill(text, x, right), 100 + i * 12, { x }));
  assert.deepEqual(await read(...block, line("until it ends.", 148, { x })), ["paragraph The block opens… and has a few… lines as long as… each other… until it ends."]);
});
