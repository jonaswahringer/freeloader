import { resolveAnchor, type Anchor, type Book } from "@freeloader/core";
import type { Page } from "./paginate.ts";
import type { Piece } from "./pieces.ts";
import { chapterPieces } from "./pieces.ts";
import { pageAt, pageStart, type Cursor, type Place } from "./place.ts";

/** What is stored between sessions. It holds no page number, because pages change with text size. */
export interface ReadingPosition {
  chapterId: string;
  /** Missing in a chapter that is only a title. */
  anchor?: Anchor;
}

/** Where a book opens the first time: past the title page and contents. */
export function firstPlace(book: Book): Place {
  const body = book.chapters.findIndex((c) => c.role === "body");
  return { chapter: Math.max(0, body), at: { piece: 0, offset: 0 } };
}

export function positionOf(book: Book, place: Place, pieces: readonly Piece[], pages: readonly Page[]): ReadingPosition {
  const cursor = place.at === "end" ? pageStart(pages[pageAt(pages, "end")]!) : place.at;
  return positionAt(book, place.chapter, pieces, cursor);
}

/** For a screen that scrolls, and so has no pages: the position of one character. */
export function positionAt(book: Book, chapter: number, pieces: readonly Piece[], cursor: Cursor): ReadingPosition {
  const anchor = anchorAt(pieces, cursor);
  return { chapterId: book.chapters[chapter]!.id, ...(anchor ? { anchor } : {}) };
}

/** Finds a stored position again. When its text is gone, the start of its chapter is the next best. */
export function restorePlace(book: Book, position: ReadingPosition): Place {
  const { anchor, chapterId } = position;
  const found = anchor && resolveAnchor(book, anchor);
  if (found) {
    const pieces = chapterPieces(book.chapters[found.chapterIndex]!);
    return { chapter: found.chapterIndex, at: cursorAt(pieces, { blockId: found.block.id, offset: found.offset }) };
  }
  const chapter = book.chapters.findIndex((c) => c.id === chapterId);
  return chapter < 0 ? firstPlace(book) : { chapter, at: { piece: 0, offset: 0 } };
}

/** A title has no address in the book, so it is stored as the text that follows it. */
function anchorAt(pieces: readonly Piece[], cursor: Cursor): Anchor | undefined {
  const here = pieces[cursor.piece]?.source;
  if (here) return { blockId: here.blockId, offset: here.offset + cursor.offset };
  const next = pieces.slice(cursor.piece).find((p) => p.source) ?? pieces.findLast((p) => p.source);
  return next?.source && { ...next.source };
}

/** The start of a block leads to the titles directly above it, which may open the page. */
function cursorAt(pieces: readonly Piece[], anchor: Anchor): Cursor {
  let piece = pieces.findLastIndex((p) => p.source?.blockId === anchor.blockId && p.source.offset <= anchor.offset);
  const { source, text } = pieces[piece]!;
  // A formula has text in the book, but is drawn as a picture without any.
  const offset = Math.min(anchor.offset - source!.offset, text.length);
  if (anchor.offset > 0) return { piece, offset };
  while (piece > 0 && !pieces[piece - 1]!.source) piece--;
  return { piece, offset: 0 };
}
