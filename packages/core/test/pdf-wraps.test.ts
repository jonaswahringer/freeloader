import assert from "node:assert/strict";
import { test } from "node:test";
import type { PdfGraphic, PdfLine } from "../src/index.ts";
import { splitAtFigures } from "../src/import/pdf/wraps.ts";
import { line } from "./helpers.ts";

/** Lines of text from one place to another, one below the other. */
const text = (from: number, count: number, x: number, letters: number): PdfLine[] =>
  Array.from({ length: count }, (_, i) => line("these are some words of the text on a page that goes on and on and on".slice(0, letters), from + i * 12, { x }));
const picture = (x0: number, x1: number, y0: number, y1: number): PdfGraphic => ({ kind: "image", box: { x0, x1, y0, y1 } });
const split = (lines: PdfLine[], graphics: PdfGraphic[]) => splitAtFigures({ side: "full", top: -Infinity, bottom: Infinity, lines, graphics }, 10).map((r) => `${r.side} ${r.lines.length}`);

test("wraps: text beside a figure is read before the figure, at either side", () => {
  const caption = (x: number) => line("Figure 1: a cat.", 210, { x, size: 9 });
  assert.deepEqual(split([...text(100, 5, 50, 60), ...text(160, 6, 50, 34), caption(240), ...text(232, 4, 50, 60)], [picture(235, 350, 150, 198)]), ["full 5", "beside 6", "aside 1", "full 4"]);
  assert.deepEqual(split([...text(100, 5, 50, 60), ...text(160, 6, 180, 34), caption(60), ...text(232, 4, 50, 60)], [picture(50, 165, 150, 198)]), ["full 5", "beside 6", "aside 1", "full 4"]);
});

test("wraps: a table and short lines with nothing drawn beside them cut no page", () => {
  const cells = Array.from({ length: 6 }, (_, i) => [line("first", 160 + i * 12, { x: 50 }), line("second and last", 160 + i * 12, { x: 240 })]).flat();
  assert.deepEqual(split([...text(100, 5, 50, 60), ...cells, ...text(232, 4, 50, 60)], [picture(50, 350, 150, 150.5), picture(50, 350, 226, 226.5)]), ["full 21"]);
  assert.deepEqual(split([...text(100, 5, 50, 60), ...text(160, 6, 50, 34), ...text(232, 4, 50, 60)], []), ["full 15"]);
});
