import assert from "node:assert/strict";
import { test } from "node:test";
import type { Box } from "../src/index.ts";
import { fitStroke } from "../src/import/pdf/strokes.ts";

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
