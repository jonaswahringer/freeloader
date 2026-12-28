import assert from "node:assert/strict";
import { test } from "node:test";
import { chapterPieces, paginate, rowOnPage, type MeasuredPiece, type Piece } from "../src/index.ts";
import { layOut, markdownBook, words } from "./helpers.ts";

const piece = (over: Partial<Piece> = {}): Piece => ({
  role: "paragraph", text: "", spans: [], depth: 0, startsBlock: true, keepWithNext: false, ...over,
});
const lines = (count: number, spaceBefore = 0): MeasuredPiece => ({
  lines: Array.from({ length: count }, (_, i) => ({ end: (i + 1) * 10, height: 10 })), spaceBefore,
});
/** Pages as "piece:firstLine-lastLine". */
const shape = (pieces: Piece[], measured: MeasuredPiece[], height: number) =>
  paginate(pieces, measured, height).map((p) => p.slices.map((s) => `${s.piece}:${s.start / 10 + 1}-${s.end / 10}`).join(" "));

test("every character is on exactly one page, in order, at any size", () => {
  const book = markdownBook(`# One\n\n${words(300)}\n\n## Part\n\n- ${words(40)}\n- ${words(3)}\n\n${words(500)}`);
  for (const [columns, height] of [[20, 95], [33, 200], [60, 41], [15, 10], [15, 3]] as const) {
    const { pieces, pages } = layOut(book, 0, columns, height);
    const seen = pieces.map(() => "");
    for (const slice of pages.flatMap((p) => p.slices)) seen[slice.piece] += pieces[slice.piece]!.text.slice(slice.start, slice.end);
    assert.deepEqual(seen, pieces.map((p) => p.text));
    assert.ok(pages.every((p) => p.slices.length > 0));
  }
});

test("no page is higher than the screen", () => {
  const { pieces, pages } = layOut(markdownBook(`# One\n\n${words(90)}\n\n${words(70)}\n\n${words(110)}`), 0, 20, 95);
  assert.ok(pages.length > 3);
  for (const page of pages) {
    const text = page.slices.map((s) => ({ s, chars: pieces[s.piece]!.text.slice(s.start, s.end) }));
    // Words here are at least 5 characters, so a line of 20 holds at least 13.
    const atLeast = text.reduce((sum, { s, chars }) => sum + s.spaceBefore + Math.ceil(chars.length / 21) * 10, 0);
    assert.ok(atLeast <= 95, `${atLeast}`);
  }
});

test("space above a piece counts, but not at the top of a page", () => {
  assert.deepEqual(shape([piece(), piece()], [lines(2, 5), lines(2, 5)], 45), ["0:1-2 1:1-2"]);
  assert.deepEqual(shape([piece(), piece()], [lines(2, 5), lines(2, 5)], 44), ["0:1-2", "1:1-2"]);
});

test("a title moves to the next page with its text", () => {
  const title = piece({ role: "heading", keepWithNext: true });
  assert.deepEqual(shape([piece(), title, title, piece()], [lines(4), lines(1), lines(1), lines(4)], 65), ["0:1-4", "1:1-1 2:1-1 3:1-4"]);
});

test("a paragraph leaves two lines on both sides of a break", () => {
  assert.deepEqual(shape([piece(), piece()], [lines(4), lines(6)], 50), ["0:1-4", "1:1-4", "1:5-6"]);
  assert.deepEqual(shape([piece()], [lines(6)], 50), ["0:1-4", "0:5-6"]);
  assert.deepEqual(shape([piece(), piece()], [lines(3), lines(3)], 50), ["0:1-3", "1:1-3"]);
});

test("a line higher than the page still gets a page", () => {
  assert.deepEqual(shape([piece(), piece(), piece()], [lines(1), { lines: [{ end: 10, height: 99 }], spaceBefore: 0 }, lines(1)], 50), ["0:1-1", "1:1-1", "2:1-1"]);
});

test("tables keep their columns if the words fit, others get one cell per line without moving offsets", () => {
  const table = (columns: number, cell: string) =>
    chapterPieces(markdownBook(`# T\n\n|${`${cell}|`.repeat(columns)}\n|${"-|".repeat(columns)}\n|${"b|".repeat(columns)}`).chapters[0]!).slice(1);
  const [header, row] = table(3, "a whole sentence in a cell");
  assert.equal(header!.cells!.length, 3);
  assert.equal(header!.keepWithNext, true);
  assert.equal(row!.keepWithNext, false);
  assert.equal(table(5, "Structure (s)")[0]!.cells!.length, 5);
  const [wide] = table(6, "Structures");
  assert.equal(wide!.cells, undefined);
  assert.equal(wide!.text, Array(6).fill("Structures").join("\n"));
});

test("the more columns a table has, the less text a cell may hold", () => {
  const cells = (columns: number, length: number) => {
    const row = `|${`${"abc ".repeat(length / 4).slice(0, length - 1)}d|`.repeat(columns)}`;
    return chapterPieces(markdownBook(`# T\n\n${row}\n|${"-|".repeat(columns)}`).chapters[0]!)[1]!.cells?.length;
  };
  assert.equal(cells(4, 120), 4);
  assert.equal(cells(4, 124), undefined);
  assert.equal(cells(5, 96), 5);
  assert.equal(cells(5, 592), undefined);
});

test("a row higher than the page loses its columns, but no text and no offset", () => {
  const row = piece({ role: "table", text: "one\ttwo", cells: [{ start: 0, end: 3 }, { start: 4, end: 7 }] });
  assert.equal(rowOnPage(row, 100, 100), row);
  const split = rowOnPage(row, 101, 100);
  assert.equal(split.cells, undefined);
  assert.equal(split.text, "one\ntwo");
});
