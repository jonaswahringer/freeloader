import assert from "node:assert/strict";
import { test } from "node:test";
import type { Box } from "../src/index.ts";
import { fitStroke, joinPieces } from "../src/import/pdf/strokes.ts";

const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
const place = box(50, 100, 300, 400);

test("strokes: a box that sticks out of its place is as much too large on the other sides", () => {
  assert.deepEqual(fitStroke({ kind: "stroke", box: box(20, 150, 290, 350) }, place).box, box(50, 180, 260, 320));
});

test("strokes: straight lines, frames and shapes filled with a colour have the right box", () => {
  for (const graphic of [{ kind: "stroke", box: box(20, 150, 330, 151) }, { kind: "stroke", box: box(46, 150, 304, 350) }, { kind: "fill", box: box(20, 150, 330, 350) }] as const) assert.equal(fitStroke(graphic, place), graphic);
});

test("strokes: what stands outside of its place stays there", () => {
  const fitted = fitStroke({ kind: "stroke", box: box(60, 10, 160, 60) }, place).box;
  assert.ok(fitted.y1 < place.y0 && fitted.x0 < fitted.x1, JSON.stringify(fitted));
});

test("strokes: short pieces that touch are one line, and two whole lines that touch stay two", () => {
  const stroke = (x0: number, x1: number, y = 100) => ({ kind: "stroke", box: box(x0, y, x1, y + 0.5) }) as const;
  assert.deepEqual(joinPieces([stroke(53, 56), stroke(50, 53), stroke(56, 59), stroke(50, 53, 102)]), [stroke(50, 59), stroke(50, 53, 102)]);
  const apart = [[stroke(50, 200.2), stroke(200, 340)], [stroke(50, 53), stroke(55, 58)]];
  for (const lines of apart) assert.deepEqual(joinPieces(lines), lines);
});

test("strokes: a drawing of very many short strokes takes no longer for each of them", () => {
  const drawing = Array.from({ length: 60_000 }, (_, i) => ({ kind: "stroke", box: box((i % 20) * 9, Math.floor(i / 20), (i % 20) * 9 + 4, Math.floor(i / 20) + 0.5) }) as const);
  const start = performance.now();
  assert.equal(joinPieces(drawing).length, drawing.length);
  assert.ok(performance.now() - start < 4000);
});
