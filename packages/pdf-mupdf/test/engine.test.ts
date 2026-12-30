import assert from "node:assert/strict";
import { test } from "node:test";
import { mupdfEngine } from "../src/index.ts";
import { FontNames } from "../src/signs.ts";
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

test("a page is drawn with its text as outlines, from its own corner", async () => {
  const pdf = new mupdf.PDFDocument();
  const font = pdf.addSimpleFont(new mupdf.Font("Times-Roman"));
  pdf.insertPage(-1, pdf.addPage([100, 100, 300, 300], 0, { Font: { F1: font } }, "BT /F1 20 Tf 110 200 Td (Ab) Tj ET 110 190 50 1 re f"));
  const document = await mupdfEngine.open(pdf.saveToBuffer("").asUint8Array().slice());
  const [svg, page] = [await document.drawing(0), await document.page(0)];
  assert.doesNotMatch(svg, /<text/);
  assert.match(svg, /<use data-text="A" xlink:href="#font_\d+_\d+" transform="matrix\(20,0,-?0,-20,10,100\)"/);
  assert.equal(page.lines[0]!.runs[0]!.baseline, 100);
});

/** A Type 1 font that names its letters and has no outlines worth the name. */
function namedFont(names: readonly string[]): Uint8Array {
  let key = 55665;
  const plain = bytes(`xxxx/CharStrings ${names.length} dict dup begin\n${names.map((n) => `/${n} 4 RD /a 1 ND\n`).join("")}end\n`);
  const encrypted = plain.map((byte) => { const out = byte ^ (key >> 8); key = ((out + key) * 52845 + 22719) & 0xffff; return out; });
  return Uint8Array.from([...bytes("%!PS-AdobeFont-1.0\ncurrentfile eexec\n"), ...encrypted]);
}

test("a font with a long name is found, though the engine cuts its name off", () => {
  const pdf = new mupdf.PDFDocument();
  const name = "ABCDEF+LMMathExtension10-Regular";
  pdf.addObject({ Type: "FontDescriptor", FontName: pdf.newName(name), FontFile: pdf.addStream(namedFont([".notdef", "summationdisplay"]), {}) });
  const fonts = new FontNames(pdf);
  assert.equal(fonts.nameOf("ABCDEF+LMMathExtension10-Regula", 1), "summationdisplay");
  assert.equal(fonts.nameOf("ABCDEF+LMMathSymbols10-Regular", 1), undefined);
});
