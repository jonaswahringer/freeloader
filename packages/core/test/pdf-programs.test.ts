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

const RIVER = [
  "The river comes down from the hills in the north and", "runs past the old mill, where the road ends today and", "nobody has lived for years. In spring the water is high", "and the fields beside it are wet until the early summer.",
  "The mill was built by two brothers who had come here", "from the coast. They brought their own stones with them", "and a wheel that was larger than all of the others in", "the valley, and for a while the whole village had work.",
];
/** Lines with their numbers in the margin, in small print. */
const counted = (lines: readonly string[], style: (i: number) => { mono?: boolean; x?: number } = () => ({})) => lines.flatMap((text, i) => [line(`${i + 1}`, 60 + i * 12, { size: 6, x: PAGE.left - 10 }), line(text, 60 + i * 12, style(i))]);

test("programs: text between lines below a title is none", async () => {
  const blocks = await read([line("Procedure 4 How to find the mill", 100), ...RIVER.slice(0, 4).map((text, i) => line(text, 118 + i * 12))], [rule(88), rule(105), rule(160)]);
  assert.deepEqual(code(blocks), []);
  assert.ok(blocks.some((b) => b.kind === "paragraph" && /comes down .* early summer/.test(b.items[0]!.text)));
});

test("lines counted in the margin run on without their numbers", async () => {
  const blocks = await read(counted(RIVER), []);
  assert.deepEqual(code(blocks), []);
  assert.match(blocks.map((b) => b.items[0]!.text).join(" "), new RegExp(RIVER.join(" ")));
});

test("the numbers of steps, notes, code and the rows of a table are not taken for those of lines in the margin", async () => {
  const steps = ["take the first node out of the queue and mark it", "add all of the nodes that are near it to the queue", "go back to line 2 until nothing is left in the queue", "return the nodes in the order that they were marked"];
  const [program] = code(await read(counted([...steps, ...steps]), []));
  assert.deepEqual(program?.items.map((i) => i.text.trim().split(" ")[0]), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  assert.equal(code(await read(counted(RIVER.map((text) => text.toLowerCase()), (i) => ({ x: PAGE.left + (i % 4) * 10 })), [])).length, 1);
  const query = ["select the name from all people where age is null", "union select the name from all places where size is null"];
  const [listing] = code(await read(counted([...query, ...query, ...query, ...query], () => ({ mono: true })), []));
  assert.ok(listing?.items.every((i) => /^\s*\d/.test(i.text)));
  const rows = Array.from({ length: 9 }, (_, i) => [line(`${i + 1}`, 118 + i * 12, { size: 6 }), line("a small house near the river", 118 + i * 12, { x: 70 }), line("where two brothers lived", 118 + i * 12, { x: 225 })]).flat();
  const table = await read([line("No", 100, { size: 6 }), line("What", 100, { x: 70 }), line("Why", 100, { x: 225 }), ...rows], [rule(88), rule(105), rule(220)]);
  assert.match(table.find((b) => b.kind === "table")?.items.map((i) => i.text).join("\n") ?? "", /9.*small house/);
});

test("programs: counted code in words is one, in capitals as well", async () => {
  const query = ["SELECT name FROM people WHERE age IS NULL", "UNION SELECT name FROM places WHERE size IS NULL", "ORDER BY name ASC LIMIT ten OFFSET five ROWS"];
  assert.equal(code(await read(counted(query, () => ({ mono: true })), [])).length, 1);
  const steps = ["Pick the first node of the whole graph", "Mark all of the nodes that are near it", "Stop when there are no more nodes left"];
  assert.equal(code(await read(counted(steps), [])).length, 1);
});

test("counted rows below the names of their columns are those of a table, also where their text reads like prose", async () => {
  const lines = [rule(88), rule(105), rule(220)];
  const names = [line("No", 100, { size: 6 }), line("What", 100, { x: 70 })];
  const isWhole = (blocks: Awaited<ReturnType<typeof read>>) => [1, 4, 8].every((n) => blocks.some((b) => b.kind !== "code" && b.items.some((i) => new RegExp(`\\b${n}\\b`).test(i.text))));
  const short = ["a piano", "a guitar", "a double bass", "a horn", "a trombone", "a flute", "a steel drum", "a saxophone"];
  for (const cells of [short, RIVER.map((text) => text.slice(0, 50))]) {
    const rows = cells.flatMap((text, i) => [line(`${i + 1}`, 118 + i * 12, { size: 6 }), line(text, 118 + i * 12, { x: 70 })]);
    const blocks = await read([...names, ...rows], lines);
    assert.deepEqual(code(blocks), []);
    assert.ok(isWhole(blocks));
  }
});

test("programs: comments below each other do not make one a table", async () => {
  const steps = ["Begin with the first node", "Load all the children", "Take the next node", "Return the last one"];
  const lines = steps.flatMap((text, i) => [line(`${i + 1}`, 100 + i * 12, { size: 6, x: 40 }), line(text, 100 + i * 12), line("▷ A comment", 100 + i * 12, { x: 250 })]);
  assert.deepEqual(code(await read(lines, [])).map((b) => b.items.length), [4]);
});
