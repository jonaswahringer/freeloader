import assert from "node:assert/strict";
import { validateBook, type Block, type Book, type SourceFile } from "../src/index.ts";

export const file = (path: string, text: string): SourceFile => ({ path, bytes: new TextEncoder().encode(text) });

export function valid(book: Book): Book {
  assert.deepEqual(validateBook(book), []);
  return book;
}

export const blocksOf = (book: Book): Block[] => book.chapters.flatMap((c) => c.sections.flatMap((s) => s.blocks));

/** The text a span covers, with its type: the readable form of offsets. */
export const spansOf = (block: Block): string[] =>
  block.items.flatMap((i) => (i.spans ?? []).map((s) => `${s.type}:${i.text.slice(s.start, s.end)}`));
