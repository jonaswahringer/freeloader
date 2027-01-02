import assert from "node:assert/strict";
import { test } from "node:test";
import type { PdfGraphic, PdfLine } from "../src/index.ts";
import { findGutter, findGutters, splitPage } from "../src/import/pdf/regions.ts";
import { line } from "./helpers.ts";

/** Forty letters in a column of 200 points. */
const TEXT = "these are words in one of the two colums.";
const width = 500;
const columns = (from: number, count: number): PdfLine[] =>
  Array.from({ length: count }, (_, i) => [line(TEXT, from + i * 12, { x: 30 }), line(TEXT, from + i * 12, { x: 265 })]).flat();

function read(lines: PdfLine[], graphics: PdfGraphic[] = [], isFirst = false): string[] {
  const gutter = findGutter([{ width, lines: [...lines, ...columns(0, 30)] }], 10)!;
  return splitPage(lines, graphics, gutter, isFirst).map((r) => `${r.side} ${r.lines.length}`);
}

test("regions: a title goes across, and the columns follow below it", () => {
  assert.deepEqual(read([line("A title across both of the columns", 50, { x: 110, size: 16 }), ...columns(100, 10)]), ["full 1", "left 10", "right 10"]);
});

test("regions: what goes across in the middle is read between the columns above and below", () => {
  const caption = line("Figure 1: a caption that goes across both of the two columns of this page.", 260, { x: 60 });
  assert.deepEqual(read([...columns(100, 10), caption, ...columns(300, 5)]), ["left 10", "right 10", "full 1", "left 5", "right 5"]);
});

test("regions: a line that is too long for its column stays in it", () => {
  const long = line("a formula that reaches into the other column by far too much", 220, { x: 30 });
  assert.deepEqual(read([...columns(100, 10), long, line(TEXT, 220, { x: 265 }), ...columns(232, 5)]).length, 2);
});

test("regions: pages of a document in one column are not cut", () => {
  assert.equal(findGutter([{ width, lines: Array.from({ length: 30 }, (_, i) => line(TEXT + TEXT, 50 + i * 12, { x: 40 })) }], 10), undefined);
});

test("regions: pages in two columns before an appendix in one column are cut, and so is a single page, unless it is a wide table", () => {
  const two = { width, lines: columns(50, 30), graphics: [] as PdfGraphic[] };
  const one = { width, graphics: [], lines: Array.from({ length: 40 }, (_, i) => line(TEXT + TEXT, 50 + i * 12, { x: 40 })) };
  const cut = (...pages: (typeof two)[]) => findGutters(pages, 10).map((gutter) => (gutter ? 2 : 1));
  assert.deepEqual(cut(two, two, two, one, one, one, one), [2, 2, 2, 1, 1, 1, 1]);
  assert.deepEqual(cut(one, two, one, one), [1, 2, 1, 1]);
  const rule: PdfGraphic = { kind: "stroke", box: { x0: 30, x1: 465, y0: 100, y1: 100.5 } };
  assert.deepEqual(cut(one, { ...two, graphics: [rule] }, one, one), [1, 1, 1, 1]);
  // References can begin at the foot of the page before.
  assert.deepEqual(cut(one, { ...one, lines: [...one.lines.slice(0, 30), ...columns(450, 5)] }, two, one), [1, 2, 2, 1]);
  assert.deepEqual(cut(two, two, two, two, two, two, one), [2, 2, 2, 2, 2, 2, 1]);
  const small = { width, graphics: [], lines: columns(50, 30).map((l) => ({ ...l, runs: l.runs.map((r) => ({ ...r, size: 9 })) })) };
  assert.deepEqual(cut(two, two, two, small, one, one, one, one), [2, 2, 2, 2, 1, 1, 1, 1]);
});

test("regions: references in small type stand in columns above a text that goes across", () => {
  const small = columns(50, 8).map((l) => ({ ...l, runs: l.runs.map((r) => ({ ...r, size: 9 })) }));
  const across = Array.from({ length: 4 }, (_, i) => line(TEXT + TEXT, 200 + i * 12, { x: 40 }));
  assert.deepEqual(read([...small, ...across]), ["left 8", "right 8", "full 4"]);
});

test("regions: the box of a curve that reaches into the other column parts no columns, and a drawing in colour does", () => {
  const caption = (x: number) => line("Figure 1: in one column.", 200, { x, size: 8 });
  const lines = [line("axis", 100, { x: 100, size: 8 }), caption(30), caption(265), ...columns(230, 10)];
  const box = { x0: 60, y0: 20, x1: 440, y1: 190 };
  assert.deepEqual(read(lines, [{ kind: "stroke", box }]), ["left 12", "right 11"]);
  assert.deepEqual(read(lines, [{ kind: "fill", box }]), ["full 1", "left 11", "right 11"]);
});

test("regions: a caption from the edge of the page to the middle of the right column goes across", () => {
  const caption = line("Figure 1: a caption that ends in the second one.", 200, { x: 30, size: 11.5 });
  assert.deepEqual(read([caption, ...columns(230, 10)]), ["full 1", "left 10", "right 10"]);
});

test("regions: authors side by side below the title are read before the columns, on the first page only", () => {
  const author = (name: string, x: number) => [line(name, 90, { x }), line("University of the North", 102, { x })];
  const page = [line("A title across both of the columns", 50, { x: 110, size: 16 }), ...author("Ada Lovelace", 60), ...author("Mary Somerville", 300), ...columns(150, 10)];
  assert.deepEqual(read(page, [], true), ["full 1", "left 2", "right 2", "left 10", "right 10"]);
  assert.deepEqual(read(page), ["full 1", "left 12", "right 12"]);
  const noAuthors = [line("A title across both of the columns", 50, { x: 110, size: 16 }), ...columns(90, 2), ...columns(150, 10)];
  assert.deepEqual(read(noAuthors, [], true), ["full 1", "left 12", "right 12"]);
});

test("regions: formulas between two marked lines go across, and a frame that fills a column does not", () => {
  const stroke = (x0: number, y0: number, x1: number, y1: number): PdfGraphic => ({ kind: "stroke", box: { x0, y0, x1, y1 } });
  const formula = [line("a = b + c + d + e + f + g", 250, { x: 100 }), line("+ h + i + j + k", 250, { x: 270 })];
  const before = [stroke(30, 222, 235, 222.5), stroke(234.5, 216, 235, 222.5)];
  const after = [stroke(265, 270, 470, 270.5), stroke(265, 270, 265.5, 276)];
  const lines = [...columns(100, 10), ...formula, ...columns(290, 5)];
  assert.deepEqual(read(lines, [...before, ...after]), ["left 10", "right 10", "full 2", "left 5", "right 5"]);
  // They go on to the next page, and come from the page before.
  assert.deepEqual(read([...columns(100, 10), ...formula], before), ["left 10", "right 10", "full 2"]);
  assert.deepEqual(read([...formula, ...columns(290, 5)], after), ["full 2", "left 5", "right 5"]);
  // The side of a table beside it goes on past the line.
  const beside = [stroke(265, 259, 265.5, 270), stroke(265, 270, 265.5, 281)];
  assert.deepEqual(read([...formula, ...columns(290, 5)], [after[0]!, ...beside]), ["left 6", "right 6"]);
  const sides = [stroke(30, 216, 30.5, 222.5), stroke(469.5, 270, 470, 276)];
  assert.deepEqual(read(lines, [...before, ...after, ...sides]), ["left 16", "right 16"]);
});

test("regions: a table between lines set in from both edges goes across, though its words end like those of a column", () => {
  const rule = (x0: number, x1: number, y0: number): PdfGraphic => ({ kind: "stroke", box: { x0, x1, y0, y1: y0 + 1 } });
  const table = [0, 1, 2, 3].flatMap((i) => [line("Names with dots after them . . . .", 104 + i * 12, { x: 60 }), line("1984", 104 + i * 12, { x: 300 })]);
  assert.deepEqual(read([...table, ...columns(180, 10)], [rule(58, 430, 90), rule(58, 430, 145)]), ["full 8", "left 10", "right 10"]);
  // Between two lines over the whole page, such as those at its head and foot, there can be columns.
  assert.deepEqual(read(columns(180, 10), [rule(30, 465, 90), rule(30, 465, 320)]), ["left 10", "right 10"]);
});

test("regions: a table with long cells that go over the gutter goes across, also between lines over the whole page", () => {
  const rule = (y0: number): PdfGraphic => ({ kind: "stroke", box: { x0: 32, x1: 463, y0, y1: y0 + 1 } });
  const table = [0, 1, 2].flatMap((i) => [line("Name", 104 + i * 12, { x: 40 }), line("what this name says about all of them", 104 + i * 12, { x: 205 })]);
  assert.deepEqual(read([...table, ...columns(180, 10)], [rule(90), rule(135)]), ["full 6", "left 10", "right 10"]);
});

test("regions: a table of two columns of text goes across, where each line has one beside it below a header between lines", () => {
  const cells = (y: number, left: string, right: string) => [line(left, y, { x: 30 }), line(right, y, { x: 265 })];
  const table = [...cells(100, "What is done at the office", "What is done from a distance"), ...cells(120, "All of them have to sign the log", "Send the form to the office first"), ...cells(135, "Keep a copy in the building", "Copies can be kept anywhere else")];
  const rules = [85, 105, 142].map((y): PdfGraphic => ({ kind: "stroke", box: { x0: 30, x1: 470, y0: y, y1: y + 0.5 } }));
  assert.deepEqual(read([...table, ...columns(180, 10)], rules), ["full 6", "left 10", "right 10"]);
  assert.deepEqual(read(columns(100, 20), [90, 105, 340].map((y): PdfGraphic => ({ kind: "stroke", box: { x0: 30, x1: 470, y0: y, y1: y + 0.5 } }))), ["left 20", "right 20"]);
});
