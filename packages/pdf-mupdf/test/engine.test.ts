import assert from "node:assert/strict";
import { test } from "node:test";
import { mupdfEngine } from "../src/index.ts";
import * as mupdf from "mupdf";

const bytes = (text: string) => new TextEncoder().encode(text);

test("a damaged file and a file that is no PDF are reported as unreadable", async () => {
  await assert.rejects(mupdfEngine.open(bytes("not a pdf")), { name: "ImportError", code: "unreadable" });
  await assert.rejects(mupdfEngine.open(new Uint8Array()), { name: "ImportError", code: "unreadable" });
});

test("a PDF with a password is reported as such", async () => {
  const pdf = new mupdf.PDFDocument();
  pdf.insertPage(-1, pdf.addPage([0, 0, 200, 200], 0, {}, "BT ET"));
  const locked = pdf.saveToBuffer("encrypt=aes-256,user-password=secret,owner-password=other").asUint8Array().slice();
  await assert.rejects(mupdfEngine.open(locked), { name: "ImportError", code: "password" });
});
