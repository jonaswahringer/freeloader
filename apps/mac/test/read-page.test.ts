import assert from "node:assert/strict";
import { test } from "node:test";
import { readPage } from "../modules/pdf-engine/read-page.ts";

const page = (values: number[], fonts = "0 0 0 Body\n1 0 0 Body Bold\n") => {
  // An odd offset, as a native buffer may have.
  const bytes = new Uint8Array(values.length * 4 + 1);
  bytes.set(new Uint8Array(new Float32Array(values).buffer), 1);
  return readPage({ values: bytes.subarray(1), fonts });
};
const char = (text: string, x: number, font = 0) => [4, text.codePointAt(0)!, x, x + 5, 30, 10, font];

test("lines, styles and graphics arrive relative to the page's corner", () => {
  const { width, height, lines, graphics } = page([
    10, 20, 110, 220,
    1, 10, 20, 60, 70,
    2, 20, 30, 40, 31, 1,
    3, 20, 22, 50, 32, 1, 0, ...char("a", 20), ...char("\u{1F4D6}", 25), ...char("b", 30, 1), 5,
  ]);
  assert.deepEqual([width, height], [100, 200]);
  assert.deepEqual(graphics, [{ box: { x0: 0, y0: 0, x1: 50, y1: 50 }, kind: "image" }, { box: { x0: 10, y0: 10, x1: 30, y1: 11 }, kind: "stroke" }]);
  assert.deepEqual(lines[0]!.runs.map(({ text, bold, starts, baseline }) => ({ text, bold, starts, baseline })), [
    { text: "a\u{1F4D6}", bold: false, starts: [10, 15, 15], baseline: 10 }, { text: "b", bold: true, starts: [20], baseline: 10 },
  ]);
});

test("turned and empty lines are left out", () => {
  assert.equal(page([0, 0, 100, 100, 3, 0, 0, 9, 9, 0, 1, ...char("a", 1), 5, 3, 0, 0, 9, 9, 1, 0, ...char(" ", 1), 5]).lines.length, 0);
});

test("an event nobody knows is an error, not wrong text", () => {
  assert.throws(() => page([0, 0, 1, 1, 9]), /Unknown page event 9/);
});
