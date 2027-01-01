import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfGraphic, type PdfLine } from "../src/index.ts";
import { blocksOf, line, PAGE, valid } from "./helpers.ts";

const PROSE = "These words are the running text of the page around it.";

/** A ruled line, drawn as a stroke or as a stretched picture of one dot. */
const rule = (y: number, kind: PdfGraphic["kind"] = "stroke"): PdfGraphic => ({ kind, box: { x0: 60, x1: 340, y0: y, y1: y + 0.5 } });

/** Cells as [text, x] on one line of the page. */
const row = (y: number, ...cells: [string, number][]): PdfLine[] => cells.map(([text, x]) => line(text, y, { x }));

async function tablesIn(lines: PdfLine[], graphics: PdfGraphic[]): Promise<string[][]> {
  const text = Array.from({ length: 14 }, (_, i) => line(PROSE, 300 + i * 13));
  const engine: PdfEngine = {
    open: async () => ({
      pageCount: 1,
      page: async () => ({ width: PAGE.width, height: PAGE.height, lines: [...lines, ...text], graphics }),
      drawing: async () => "",
      close: () => {},
    }),
  };
  const book = valid(await importPdf(new Uint8Array([1]), engine));
  return blocksOf(book).filter((b) => b.kind === "table").map((b) => b.items.map((i) => i.cells!.map((c) => i.text.slice(c.start, c.end)).join("|")));
}

test("tables: rows between two lines stay rows, also below a heading for several columns", async () => {
  const lines = [
    ...row(100, ["Together", 200]),
    ...row(115, ["Name", 70], ["First", 180], ["Second", 260]),
    ...row(135, ["alpha", 70], ["1.5", 180], ["2.5", 260]),
    ...row(148, ["beta", 70], ["3.5", 180], ["4.5", 260]),
    ...row(161, ["gamma", 70], ["5.5", 180], ["6.5", 260]),
  ];
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(120), rule(166)]), [["|Together|", "Name|First|Second", "alpha|1.5|2.5", "beta|3.5|4.5", "gamma|5.5|6.5"]]);
});

test("tables: a double line is one line, whatever it is drawn with", async () => {
  const lines = [...row(100, ["Name", 70], ["Value", 260]), ...row(120, ["alpha", 70], ["1.5", 260]), ...row(133, ["beta", 70], ["2.5", 260])];
  assert.deepEqual(await tablesIn(lines, [rule(88, "image"), rule(105, "image"), rule(107.5, "image"), rule(138, "image")]), [["Name|Value", "alpha|1.5", "beta|2.5"]]);
});

test("tables: a cell that is too long for its column goes on in the same row", async () => {
  const lines = [
    ...row(100, ["Term", 70], ["Meaning", 130]),
    ...row(120, ["alpha", 70], ["the first letter of the alphabet that", 130]),
    ...row(132, ["was used in Greece", 130]),
    ...row(145, ["beta", 70], ["the second one", 130]),
  ];
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(105), rule(150)]), [["Term|Meaning", "alpha|the first letter of the alphabet that was used in Greece", "beta|the second one"]]);
});

test("tables: running text between two lines is none", async () => {
  const lines = [100, 113, 126].map((y) => line("Between two lines there can be running text as well.", y, { x: 65 }));
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(131)]), []);
});
