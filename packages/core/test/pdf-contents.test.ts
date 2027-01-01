import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfGraphic } from "../src/index.ts";
import { blocksOf, line, PAGE, valid } from "./helpers.ts";

/** What the blocks above the running text are, with the texts of their items. */
async function read(titles: [string, string][], graphics: PdfGraphic[] = []): Promise<string[]> {
  const lines = titles.flatMap(([title, page], i) => [line(title, 100 + i * 20), line(page, 100 + i * 20, { x: PAGE.right - page.length * 5 })]);
  const text = Array.from({ length: 14 }, (_, i) => line("These words are the running text of the page around it.", 300 + i * 13));
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ width: PAGE.width, height: PAGE.height, lines: [...lines, ...text], graphics }), drawing: async () => "", close: () => {} }) };
  return blocksOf(valid(await importPdf(new Uint8Array([1]), engine))).slice(0, -1).map((b) => `${b.kind}: ${b.items.map((i) => i.text).join(" / ")}`);
}

const TITLES: [string, string][] = [["1 Beginnings", "2"], ["2 The long way", "4"], ["A. By land", "4"], ["B. By water", "9"], ["References", "12"]];

test("contents: numbered titles whose pages go up are a list, without dots and between lines too", async () => {
  const list = ["bulletList: 1 Beginnings / 2 The long way / A. By land / B. By water / References"];
  assert.deepEqual(await read(TITLES), list);
  const rule = (y: number): PdfGraphic => ({ kind: "stroke", box: { x0: PAGE.left, x1: PAGE.right, y0: y, y1: y + 0.5 } });
  assert.deepEqual(await read(TITLES, [rule(85), rule(190)]), list);
});

test("contents: names with numbers that go up and down are none", async () => {
  assert.ok(!(await read(TITLES.map(([, page], i) => [`Name ${i}`, i % 2 ? "1" : page]))).some((t) => t.startsWith("bulletList")));
});

test("contents: dots that stand for rows left out of a table begin no list", async () => {
  const rule = (y: number): PdfGraphic => ({ kind: "stroke", box: { x0: PAGE.left, x1: PAGE.right, y0: y, y1: y + 0.5 } });
  const rows: [string, string][] = [["Name", "Value"], ["alpha", "1.5"], [". . . . . .", ". . ."], ["omega", "2.5"]];
  assert.deepEqual(await read(rows, [rule(85), rule(106), rule(168)]), ["table: Name\tValue / alpha\t1.5 / . . . . . .\t. . . / omega\t2.5"]);
});
