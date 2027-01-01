import type { Block, Book } from "@freeloader/core";
import { lettersOf } from "./letters.ts";

/** The running text of a book as one string of letters, and where its blocks and entries begin. */
export interface BookFlow {
  letters: string;
  /** Positions in `letters` at which a new paragraph or entry begins. */
  breaks: readonly number[];
}

export interface BookHeading {
  level: number;
  text: string;
  /** The title of the book, which opens the text before the first heading. */
  isTitle?: boolean;
}

const RUNNING = new Set<Block["kind"]>(["paragraph", "bulletList", "numberedList", "quote", "box", "verse"]);

/** Formulas, captions, tables and notes may stand anywhere, so they are no part of the running text. */
export function flowOf(book: Book): BookFlow {
  let letters = "";
  const breaks: number[] = [];
  for (const section of book.chapters.flatMap((c) => c.sections)) {
    for (const block of section.blocks) {
      if (!RUNNING.has(block.kind)) continue;
      for (const item of block.kind === "verse" ? [{ text: block.items.map((i) => i.text).join("\n") }] : block.items) {
        breaks.push(letters.length);
        letters += lettersOf(item.text);
      }
    }
  }
  return { letters, breaks };
}

/** Chapters are the sections of a paper, and what a book calls a section is one level lower. */
export function headingsOf(book: Book): BookHeading[] {
  return book.chapters.flatMap((chapter, i) => [
    { level: 1, text: chapter.title, isTitle: i === 0 && chapter.title === book.title },
    ...chapter.sections.flatMap((s) => (s.title === undefined ? [] : [{ level: s.level + 1, text: s.title }])),
  ]);
}

export function tablesOf(book: Book): string[][][] {
  return book.chapters.flatMap((c) => c.sections).flatMap((s) => s.blocks).filter((b) => b.kind === "table")
    .map((b) => b.items.map((i) => (i.cells ?? []).map((c) => i.text.slice(c.start, c.end))));
}
