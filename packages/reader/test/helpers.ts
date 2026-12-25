import { importMarkdownFile, type Book } from "@freeloader/core";
import { chapterPieces, paginate, type MeasuredPiece, type Page, type Piece } from "../src/index.ts";

export const markdownBook = (text: string): Book => importMarkdownFile({ path: "book.md", bytes: new TextEncoder().encode(text) });

/** Stands in for the screen: every character is as wide as the next, and words don't break. */
export function measure(pieces: readonly Piece[], columns: number, lineHeight = 10, spaceBefore = 5): MeasuredPiece[] {
  return pieces.map(({ text }) => {
    const lines = [];
    let start = 0;
    while (text.length - start > columns) {
      const space = text.lastIndexOf(" ", start + columns);
      const end = space > start ? space + 1 : start + columns;
      lines.push({ end, height: lineHeight });
      start = end;
    }
    lines.push({ end: text.length, height: lineHeight });
    return { lines, spaceBefore };
  });
}

export function layOut(book: Book, chapter: number, columns: number, pageHeight: number): { pieces: Piece[]; pages: Page[] } {
  const pieces = chapterPieces(book.chapters[chapter]!);
  return { pieces, pages: paginate(pieces, measure(pieces, columns), pageHeight) };
}

export const words = (count: number, word = "word"): string => Array.from({ length: count }, (_, i) => `${word}${i}`).join(" ");
