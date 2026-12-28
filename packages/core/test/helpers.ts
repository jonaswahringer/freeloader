import assert from "node:assert/strict";
import { validateBook, type Block, type Book, type PdfLine, type SourceFile } from "../src/index.ts";

export const file = (path: string, text: string): SourceFile => ({ path, bytes: new TextEncoder().encode(text) });

export function valid(book: Book): Book {
  assert.deepEqual(validateBook(book), []);
  return book;
}

export const blocksOf = (book: Book): Block[] => book.chapters.flatMap((c) => c.sections.flatMap((s) => s.blocks));

/** The text a span covers, with its type: the readable form of offsets. */
export const spansOf = (block: Block): string[] =>
  block.items.flatMap((i) => (i.spans ?? []).map((s) => `${s.type}:${i.text.slice(s.start, s.end)}`));

/** A page made by hand, and where its text begins and ends. */
export const PAGE = { width: 400, height: 600, left: 50, right: 350 };
export interface Style { size?: number; bold?: boolean; italic?: boolean; mono?: boolean; x?: number }

/** A printed line whose letters are all half as wide as they are high. */
export function line(text: string, y: number, { size = 10, bold = false, italic = false, mono = false, x = PAGE.left }: Style = {}): PdfLine {
  const starts = Array.from({ length: text.length }, (_, i) => x + i * size * 0.5);
  const x1 = x + text.length * size * 0.5;
  return { box: { x0: x, x1, y0: y - size, y1: y + size * 0.3 }, runs: [{ text, starts, x0: x, x1, baseline: y, size, bold, italic, mono }] };
}
