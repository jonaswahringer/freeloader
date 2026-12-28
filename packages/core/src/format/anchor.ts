import { blockText } from "./draft.ts";
import type { Block, Book } from "./schema.ts";

/**
 * A place in a book: a block and a UTF-16 offset into `blockText(block)`.
 * Notes, threads and the reading position are stored as these.
 */
export interface Anchor {
  blockId: string;
  offset: number;
}

export interface ResolvedAnchor {
  chapterIndex: number;
  sectionIndex: number;
  blockIndex: number;
  block: Block;
  offset: number;
}

/** Finds the place again, or null when that text is no longer in the book. */
export function resolveAnchor(book: Book, anchor: Anchor): ResolvedAnchor | null {
  for (const [chapterIndex, chapter] of book.chapters.entries()) {
    for (const [sectionIndex, section] of chapter.sections.entries()) {
      const blockIndex = section.blocks.findIndex((b) => b.id === anchor.blockId);
      if (blockIndex < 0) continue;
      const block = section.blocks[blockIndex]!;
      const offset = Math.min(Math.max(0, anchor.offset), blockText(block).length);
      return { chapterIndex, sectionIndex, blockIndex, block, offset };
    }
  }
  return null;
}
