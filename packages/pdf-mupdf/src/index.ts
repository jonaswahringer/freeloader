import { ImportError, type PdfDocument, type PdfEngine, type PdfPage } from "@freeloader/core";
import * as mupdf from "mupdf";
import { FontNames, readSigns } from "./signs.ts";
import { PageBuilder } from "./page-builder.ts";

/**
 * The PDF engine port on top of mupdf.js, for the computer.
 * MuPDF is under the AGPL: see docs/system/open-decisions.md.
 */
export const mupdfEngine: PdfEngine = {
  async open(bytes) {
    let document: mupdf.Document;
    try {
      document = mupdf.Document.openDocument(bytes, "application/pdf");
    } catch {
      throw new ImportError("unreadable", "This file is damaged or is not a PDF.");
    }
    if (document.needsPassword()) {
      document.destroy();
      throw new ImportError("password", "This PDF is protected by a password.");
    }
    const pageCount = countPages(document);
    if (pageCount === 0) {
      document.destroy();
      throw new ImportError("unreadable", "This PDF has no pages, or is damaged.");
    }
    const fonts = new FontNames(document);
    return {
      pageCount,
      title: metadata(document, "info:Title"),
      author: metadata(document, "info:Author"),
      page: async (index) => readPage(document, index),
      drawing: async (index) => drawPage(document, index),
      signs: async (index) => readSigns(document, index, fonts),
      close: () => document.destroy(),
    } satisfies PdfDocument;
  },
};

/** 0 when the file is so damaged that its pages can't be found. */
function countPages(document: mupdf.Document): number {
  try {
    return document.countPages();
  } catch {
    return 0;
  }
}

function metadata(document: mupdf.Document, key: string): string | undefined {
  return document.getMetaData(key)?.trim() || undefined;
}

function readPage(document: mupdf.Document, index: number): PdfPage {
  const page = document.loadPage(index);
  const text = page.toStructuredText("preserve-whitespace,preserve-images,vectors");
  try {
    const builder = new PageBuilder(page.getBounds());
    text.walk({
      onImageBlock: (bbox) => builder.image(bbox),
      onVector: (bbox, flags) => builder.vector(bbox, flags.isStroked),
      beginLine: (bbox, _wmode, direction) => builder.beginLine(bbox, direction[0], direction[1]),
      onChar: (c, origin, font, size, quad) => builder.char({
        text: c,
        x0: Math.min(quad[0], quad[4]),
        x1: Math.max(quad[2], quad[6]),
        y: origin[1],
        size,
        font: { name: font.getName(), bold: font.isBold(), italic: font.isItalic(), mono: font.isMono() },
      }),
      endLine: () => builder.endLine(),
    });
    return builder.page();
  } finally {
    text.destroy();
    page.destroy();
  }
}

function drawPage(document: mupdf.Document, index: number): string {
  const page = document.loadPage(index);
  const svg = new mupdf.Buffer();
  const writer = new mupdf.DocumentWriter(svg, "svg", "text=path");
  try {
    const [left, top, right, bottom] = page.getBounds();
    page.run(writer.beginPage([0, 0, right - left, bottom - top]), mupdf.Matrix.translate(-left, -top));
    writer.endPage();
    writer.close();
    return svg.asString();
  } finally {
    writer.destroy();
    svg.destroy();
    page.destroy();
  }
}
