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

test("programs: lines counted in small print are code, and notes with a number are not", async () => {
  const counted = (i: number, text: string, y: number): PdfLine[] => [line(`${i}`, y, { size: 5, x: PAGE.left - 6 }), line(text, y, { size: 8, x: PAGE.left + 2 })];
  const [program] = code(await read([...counted(1, "%all the patterns", 100), ...counted(2, "seq(1,1) . seq(2,3) .", 110), line("3", 120, { size: 5, x: PAGE.left - 6 }), ...counted(4, "occ(1,2) .", 130)], []));
  assert.deepEqual(program!.items.map((i) => i.text.trim()), ["1 %all the patterns", "2 seq(1,1) . seq(2,3) .", "3", "4 occ(1,2) ."]);
  const notes = [1, 2].flatMap((i) => [line(`${i}`, 90 + i * 10, { size: 5 }), line("See the appendix of this book.", 90 + i * 10, { size: 8, x: PAGE.left + 3 })]);
  assert.deepEqual(code(await read(notes, [])), []);
});

test("programs: between lines, steps that are counted make one under any title, and a table with numbered rows is none", async () => {
  const [program] = code(await read([line("Investing Rule 2 The patient one", 100), ...STEPS], [rule(88), rule(105), rule(148)]));
  assert.deepEqual(program?.items.map((i) => i.text), ["1: for all numbers do", "2:       add x2", "3: end for"]);
  const row = (i: number, y: number): PdfLine[] => [line(`${i}`, y), line(`name ${i}`, y, { x: 150 }), line(`${i * 7}.5`, y, { x: 280 })];
  const table = await read([line("No.", 100), line("Name", 100, { x: 150 }), line("Share", 100, { x: 280 }), ...row(1, 118), ...row(2, 130), ...row(3, 142)], [rule(88), rule(105), rule(148)]);
  assert.deepEqual([code(table).length, table.filter((b) => b.kind === "table").length], [0, 1]);
});

test("programs: the title can have several lines, and the line below it can be double", async () => {
  const title = [line("Algorithm 1: A sum of squares, where all", 65), line("of the numbers are whole ones, and", 77), line("none of them is less than zero or", 89), line("more than ten, as we said above.", 101)];
  const blocks = await read([...title, ...STEPS], [rule(53), rule(106), rule(108), rule(148)]);
  assert.deepEqual(code(blocks).map((b) => b.items.length), [3]);
  assert.match(blocks.find((b) => b.kind === "caption")!.items[0]!.text, /A sum of squares, .* as we said above\.$/);
});

test("programs: a title above code in a type of its own is no text, and a sentence above the first line is no title", async () => {
  const mono = ["for (;;) {", "  add(x);", "}"].map((text, i) => line(text, 118 + i * 12, { mono: true }));
  const blocks = await read([line("Program 2 The changed one", 100), ...mono], [rule(88), rule(105), rule(148)]);
  assert.deepEqual([code(blocks).length, blocks.filter((b) => b.kind === "caption").length], [1, 1]);
  const [program] = code(await read([line("Algorithm 3 works for all.", 70), line("Algorithm 3 A sum of squares", 100), ...STEPS], [rule(88), rule(105), rule(148)]));
  assert.equal(program?.items.length, 3);
});

test("programs: counted steps in the size of the text are code, with the caption in the middle right below", async () => {
  const steps = ["take all numbers;", "add them;", "return the sum;"].flatMap((text, i) => [line(`${i + 1}`, 100 + i * 12, { size: 7 }), line(text, 100 + i * 12, { x: 64 })]);
  const blocks = await read([...steps, line("Algorithm 1: The sum of numbers", 136, { x: 122.5 })], []);
  assert.deepEqual(code(blocks).map((b) => b.items.length), [3]);
  assert.equal(blocks.filter((b) => b.kind === "caption").length, 1);
});

test("programs: running text is none, where its lines are counted in the margin or stand between lines below a title", async () => {
  const words = ["The river comes down from the hills in the north and", "runs past the old mill, where the road ends today and", "nobody has lived for years. In spring the water is high", "and the fields beside it are wet until the early summer."];
  const counted = words.flatMap((text, i) => [line(`${i + 1}`, 100 + i * 12, { size: 6, x: PAGE.left - 10 }), line(text, 100 + i * 12)]);
  assert.deepEqual(code(await read(counted, [])), []);
  const blocks = await read([line("Procedure 4 How to find the mill", 100), ...words.map((text, i) => line(text, 118 + i * 12))], [rule(88), rule(105), rule(160)]);
  assert.deepEqual(code(blocks), []);
  assert.ok(blocks.some((b) => b.kind === "paragraph" && /comes down .* early summer/.test(b.items[0]!.text)));
});

test("programs: lines counted in the margin run on without their numbers, and counted code in words stays a program", async () => {
  const words = ["The river comes down from the hills in the north and", "runs past the old mill, where the road ends today and", "nobody has lived for years. In spring the water is high", "and the fields beside it are wet until the early summer."];
  const counted = (lines: string[], style: { mono?: boolean } = {}) => lines.flatMap((text, i) => [line(`${i + 1}`, 100 + i * 12, { size: 6, x: PAGE.left - 10 }), line(text, 100 + i * 12, style)]);
  const blocks = await read(counted(words), []);
  assert.ok(blocks.some((b) => b.items[0]!.text === words.join(" ")), blocks.map((b) => b.items[0]!.text).join("\n"));
  const query = ["SELECT name FROM people WHERE age IS NULL", "UNION SELECT name FROM places WHERE size IS NULL", "ORDER BY name ASC LIMIT ten OFFSET five ROWS"];
  assert.equal(code(await read(counted(query, { mono: true }), [])).length, 1);
  const nested = words.flatMap((text, i) => [line(`${i + 1}`, 100 + i * 12, { size: 6, x: PAGE.left - 10 }), line(text.toLowerCase().slice(0, 50), 100 + i * 12, { x: PAGE.left + i * 10 })]);
  assert.equal(code(await read(nested, [])).length, 1);
  const steps = ["Pick the first node of the whole graph", "Mark all of the nodes that are near it", "Stop when there are no more nodes left"];
  assert.equal(code(await read(counted(steps), [])).length, 1);
});
