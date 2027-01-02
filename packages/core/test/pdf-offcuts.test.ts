import assert from "node:assert/strict";
import { test } from "node:test";
import type { PdfLine } from "../src/index.ts";
import { toCells } from "../src/import/pdf/cells.ts";
import { joinOffcuts } from "../src/import/pdf/offcuts.ts";
import { line } from "./helpers.ts";

/** The texts of the rows, with a bar between cells. */
const read = (...rows: PdfLine[][]) => joinOffcuts(rows.map((row) => row.flatMap(toCells))).map((row) => row.map((entry) => entry.cell.text.trim()).join(" | "));
/** An index above the line, as long as the one below it, where the pen jumps back. */
const raised = (text: string, y: number, x: number) => line(text, y - 4, { size: 7, x });
const lowered = (text: string, y: number, x: number) => line(text, y + 3, { size: 7, x });

test("offcuts: an index below another one goes back into its line, and the text goes on after it", () => {
  const before = line("the case when C", 100);
  const end = before.box.x1;
  const first: PdfLine = { box: before.box, runs: [...before.runs, ...raised("M", 100, end).runs] };
  assert.deepEqual(read([first, line("is the same one.", 100, { x: end + 8 })], [lowered("0", 100, end)]), ["the case when CM0 is the same one."]);
});

test("offcuts: both halves of a fraction stand where it is printed", () => {
  const text = line("these rules have      degrees of freedom", 100);
  assert.deepEqual(read([line("4", 95, { size: 7, x: 140 })], [text], [line("3", 104, { size: 7, x: 140 })]), ["these rules have  4/3    degrees of freedom"]);
});

test("offcuts: a fraction keeps its halves in order, whichever starts further left", () => {
  const text = line("the field is      times the tensor", 100);
  assert.deepEqual(read([line("3", 95, { size: 7, x: 122 })], [text], [line("4r", 104, { size: 7, x: 120 })]), ["the field is  3/4r    times the tensor"]);
  assert.deepEqual(read([line("dx", 95, { size: 7, x: 120 })], [text], [line("2", 104, { size: 7, x: 122 })]), ["the field is  dx/2    times the tensor"]);
});

test("offcuts: an index above another one is no fraction, and their figures stay apart", () => {
  const before = line("the square of x", 100);
  const end = before.box.x1;
  const first: PdfLine = { box: before.box, runs: [...before.runs, ...raised("2", 100, end).runs] };
  assert.deepEqual(read([first, line("is the same one.", 100, { x: end + 8 })], [lowered("1", 100, end)]), ["the square of x2 1 is the same one."]);
});

test("offcuts: the next line of text, a formula on its own line and table cells that touch stay as they are", () => {
  assert.deepEqual(read([line("one line of some text", 100)], [line("and the next line of it", 110)]), ["one line of some text", "and the next line of it"]);
  assert.deepEqual(read([line("a + b", 100)], [lowered("i", 100, 60)]), ["a + b", "i"]);
  assert.deepEqual(read([line("first column here", 100), line("second column", 100, { x: 136 })]), ["first column here | second column"]);
});

test("offcuts: a tall sum with its limit that opens a line goes back to it, and one in the margin does not", () => {
  const text = (x: number) => line("over all the numbers is finite.", 107, { x });
  const sum = line("\uFFFDn", 100);
  assert.deepEqual(read([sum], [text(sum.box.x1)]), ["\uFFFDnover all the numbers is finite."]);
  assert.deepEqual(read([sum], [text(sum.box.x1 + 20)]), ["\uFFFDn", "over all the numbers is finite."]);
});

/** One small sign above another one at the same place in a hole of a line of text. */
const stacked = (before: string, upper: string, lower: string, after: string, gap: number) => {
  const first = line(before, 100);
  const x = first.box.x1 + gap;
  const end = x + Math.max(upper.length, lower.length) * 3.5;
  const middle = (text: string) => x + (end - x - text.length * 3.5) / 2;
  return read([line(upper, 95, { size: 7, x: middle(upper) })], [first, line(after, 100, { x: end + gap })], [line(lower, 104, { size: 7, x: middle(lower) })]).join(" // ").replace(/\s+/g, " ");
};

test("offcuts: a whole number and a half stay apart, and a sum above the line of a fraction is in brackets", () => {
  assert.equal(stacked("Then take 2", "1", "2", "cups of water from it", 0.5), "Then take 2 1/2cups of water from it");
  assert.equal(stacked("the middle of them is", "a+b", "2", "for all of them", 2), "the middle of them is (a+b)/2 for all of them");
});

test("offcuts: the numbers before the name of an atom and the limits of an integral are no fraction", () => {
  assert.equal(stacked("The nucleus of ", "4", "2", "He is a small one", 0), "The nucleus of 4 2He is a small one");
  assert.ok(!stacked("we find the whole with ∫", "1", "0", "over all the numbers", 1).includes("/"));
});
