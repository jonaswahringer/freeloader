import type { Page } from "./paginate.ts";

/** A character in a chapter's pieces. It means the same at every text size. */
export interface Cursor {
  piece: number;
  offset: number;
}

export const CHAPTER_START: Cursor = { piece: 0, offset: 0 };

/**
 * Where the reader is. `end` is the last page of a chapter that may not be laid
 * out yet, which is where turning back from the next chapter leads.
 */
export interface Place {
  chapter: number;
  at: Cursor | "end";
}

export type Direction = "forward" | "back";

/** The page that shows this place. */
export function pageAt(pages: readonly Page[], at: Place["at"]): number {
  if (at === "end") return Math.max(0, pages.length - 1);
  const after = pages.findIndex(({ slices }) => {
    const first = slices[0]!;
    return first.piece > at.piece || (first.piece === at.piece && first.start > at.offset);
  });
  return after < 0 ? pages.length - 1 : Math.max(0, after - 1);
}

/** Turns `end` into a real position, so that it stays with its words when the pages change. */
export function settlePlace(place: Place, pages: readonly Page[]): Place {
  return place.at === "end" ? { chapter: place.chapter, at: pageStart(pages[pageAt(pages, "end")]!) } : place;
}

/** The place one page on, or null at either end of the book. */
export function turnPage(place: Place, pages: readonly Page[], direction: Direction, chapterCount: number): Place | null {
  const target = pageAt(pages, place.at) + (direction === "forward" ? 1 : -1);
  if (target < 0) return place.chapter > 0 ? { chapter: place.chapter - 1, at: "end" } : null;
  if (target >= pages.length) {
    return place.chapter < chapterCount - 1 ? { chapter: place.chapter + 1, at: CHAPTER_START } : null;
  }
  return { chapter: place.chapter, at: pageStart(pages[target]!) };
}

export function pageStart(page: Page): Cursor {
  const { piece, start } = page.slices[0]!;
  return { piece, offset: start };
}
