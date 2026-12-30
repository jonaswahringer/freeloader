import { glyphNames, type PdfSign } from "@freeloader/core";
import * as mupdf from "mupdf";

/** MuPDF keeps this many letters of a font's own name. */
const LONGEST_NAME = 31;

/** The names the fonts embedded in a file give their letters. Read once, when the first formula asks. */
export class FontNames {
  readonly #document: mupdf.Document;
  #fonts: Map<string, readonly string[]> | undefined;

  constructor(document: mupdf.Document) {
    this.#document = document;
  }

  nameOf(font: string, glyph: number): string | undefined {
    this.#fonts ??= this.#read();
    return this.#fonts.get(font)?.[glyph];
  }

  #read(): Map<string, readonly string[]> {
    const fonts = new Map<string, readonly string[]>();
    const document = this.#document.asPDF();
    if (!document) return fonts;
    for (let i = 1; i < document.countObjects(); i++) {
      const object = document.newIndirect(i).resolve();
      const name = object.isDictionary() ? object.get("FontName") : undefined;
      if (!name?.isName()) continue;
      const program = [object.get("FontFile"), object.get("FontFile3")].find((file) => file.isStream());
      const names = program && glyphNames(program.readStream().asUint8Array());
      if (names) fonts.set(name.asName().slice(0, LONGEST_NAME), names);
    }
    return fonts;
  }
}

export function readSigns(document: mupdf.Document, index: number, fonts: FontNames): PdfSign[] {
  const signs: PdfSign[] = [];
  const page = document.loadPage(index);
  const [left, top] = page.getBounds();
  const add = (text: mupdf.Text, matrix: mupdf.Matrix) => text.walk({
    showGlyph(font, [, , , , x, y], glyph, unicode) {
      const [px, py] = mupdf.Matrix.concat([1, 0, 0, 1, x, y], matrix).slice(4) as [number, number];
      const name = font.getName();
      signs.push({ x: px - left, baseline: py - top, text: String.fromCodePoint(unicode), font: name.replace(/^[A-Z]{6}\+/, ""), name: fonts.nameOf(name, glyph) });
    },
  });
  const device = new mupdf.Device({
    fillText: (text, matrix) => add(text, matrix),
    strokeText: (text, _stroke, matrix) => add(text, matrix),
    clipText: (text, matrix) => add(text, matrix),
  });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
    return signs;
  } finally {
    device.destroy();
    page.destroy();
  }
}
