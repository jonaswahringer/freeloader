import assert from "node:assert/strict";
import { test } from "node:test";
import type { Box, PdfGraphic, PdfLine } from "../src/index.ts";
import { drawnUnderscores } from "../src/import/pdf/underscores.ts";
import { line } from "./helpers.ts";

const stroke = (box: Box): PdfGraphic => ({ kind: "stroke", box });
const read = (lines: PdfLine[], ...strokes: Box[]) => drawnUnderscores(lines, strokes.map(stroke)).map((l) => l.runs.map((run) => run.text).join(""));
/** A short line from an edge on, a little below the writing. */
const below = (x0: number, y: number, width = 4) => ({ x0, x1: x0 + width, y0: y + 1, y1: y + 1.4 });

test("underscores: a short line between two halves of a name is its sign", () => {
  const [first, second, third] = [line("the batch", 100), line("size", 100, { x: 99 }), line("max", 100, { x: 123 })];
  const edges = [first.box.x1, second.box.x1];
  second.box.x0 === edges[0]! + 4 || assert.fail("the halves stand where the test says");
  assert.deepEqual(read([first, second, line("next line", 112)], below(edges[0]!, 100)), ["the batch_size", "next line"]);
  assert.deepEqual(read([third, second, first], below(edges[0]!, 100), below(edges[1]!, 100)), ["the batch_size_max"]);
});

test("underscores: a fraction's line, a rule and a line with nothing beside it stay lines", () => {
  const halves = () => [line("the batch", 100), line("size", 100, { x: 99 })];
  const edge = halves()[0]!.box.x1;
  assert.deepEqual(read(halves(), { ...below(edge, 100), y0: 96, y1: 96.4 }), ["the batch", "size"]);
  assert.deepEqual(read(halves(), below(edge, 100, 12)), ["the batch", "size"]);
  assert.deepEqual(read([halves()[0]!], below(edge, 100)), ["the batch"]);
});
