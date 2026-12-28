import { ImportError, type Box, type PdfDocument, type PdfEngine, type PdfGraphic, type PdfLine, type PdfPage, type PdfRun } from "@freeloader/core";
import * as mupdf from "mupdf";

/**
 * The PDF engine port on top of mupdf.js, for Node and Electron.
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
    const pageCount = document.countPages();
    if (pageCount === 0) {
      document.destroy();
      throw new ImportError("unreadable", "This PDF has no pages.");
    }
    return {
      pageCount,
      title: metadata(document, "info:Title"),
      author: metadata(document, "info:Author"),
      page: async (index) => readPage(document, index),
      close: () => document.destroy(),
    } satisfies PdfDocument;
  },
};

function metadata(document: mupdf.Document, key: string): string | undefined {
  return document.getMetaData(key)?.trim() || undefined;
}

function readPage(document: mupdf.Document, index: number): PdfPage {
  const page = document.loadPage(index);
  const text = page.toStructuredText("preserve-whitespace,preserve-images,vectors");
  try {
    const [left, top, right, bottom] = page.getBounds();
    const box = (r: mupdf.Rect): Box => ({ x0: r[0] - left, y0: r[1] - top, x1: r[2] - left, y1: r[3] - top });
    const lines: PdfLine[] = [];
    const graphics: PdfGraphic[] = [];
    let line: { box: Box; runs: Run[] } | null = null;
    text.walk({
      onImageBlock: (bbox) => void graphics.push({ box: box(bbox), kind: "image" }),
      onVector: (bbox, flags) => void graphics.push({ box: box(bbox), kind: flags.isStroked ? "stroke" : "fill" }),
      beginLine: (bbox, _wmode, direction) => {
        // Turned text is a chart axis or a watermark, never part of the text.
        line = Math.abs(direction[1]) < 0.01 && direction[0] > 0 ? { box: box(bbox), runs: [] } : null;
      },
      onChar: (c, origin, font, size, quad) => {
        if (!line) return;
        const x0 = Math.min(quad[0], quad[4]) - left;
        const x1 = Math.max(quad[2], quad[6]) - left;
        const baseline = origin[1] - top;
        const style = { size: Math.round(size * 10) / 10, bold: font.isBold(), italic: font.isItalic(), mono: isMono(font) };
        const last = line.runs[line.runs.length - 1];
        const sameStyle = last?.size === style.size && last.bold === style.bold && last.italic === style.italic && last.mono === style.mono;
        if (last && sameStyle && Math.abs(last.baseline - baseline) < 0.3 && (x0 > last.x1 - size / 4 || /\p{M}/u.test(c))) {
          last.text += c;
          for (let i = 0; i < c.length; i++) last.starts.push(x0);
          last.x1 = Math.max(last.x1, x1);
        } else {
          line.runs.push({ text: c, starts: Array.from({ length: c.length }, () => x0), x0, x1, baseline, ...style });
        }
      },
      endLine: () => {
        if (line?.runs.some((r) => r.text.trim())) lines.push(line);
        line = null;
      },
    });
    return { width: right - left, height: bottom - top, lines, graphics };
  } finally {
    text.destroy();
    page.destroy();
  }
}

/** Many fixed-pitch fonts don't set the flag that says so, but nearly all have a telling name. */
function isMono(font: mupdf.Font): boolean {
  return font.isMono() || /mono|courier|consol|menlo|typewriter|cmtt|sourcecode|firacode/i.test(font.getName());
}

type Run = { -readonly [K in keyof PdfRun]: K extends "starts" ? number[] : PdfRun[K] };
