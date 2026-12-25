import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, importPdfDocument, type PdfDocument, type PdfEngine, type PdfPage } from "../src/index.ts";

const text = "Enough text to count as a page with words on it.";
const page: PdfPage = {
  width: 400, height: 600, graphics: [],
  lines: [{
    box: { x0: 50, y0: 90, x1: 338, y1: 102 },
    runs: [{ text, starts: [...text].map((_, i) => 50 + i * 6), x0: 50, x1: 338, baseline: 100, size: 10, bold: false, italic: false, mono: false }],
  }],
};
const document = (closed: string[] = []): PdfDocument => ({ pageCount: 1, page: async () => page, drawing: async () => "<svg/>", close: () => void closed.push("closed") });

test("a document the engine opened itself gives the same book as its bytes", async () => {
  const bytes = new TextEncoder().encode("abc");
  const engine: PdfEngine = { open: async () => document() };
  const closed: string[] = [];
  const abc = "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  assert.deepEqual(await importPdfDocument(document(closed), abc, { name: "a.pdf" }), await importPdf(bytes, engine, { name: "a.pdf" }));
  assert.deepEqual(closed, ["closed"]);
});
