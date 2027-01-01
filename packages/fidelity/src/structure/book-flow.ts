import type { Block, Book } from "@freeloader/core";
import { lettersOf } from "./letters.ts";

/** The running text of a book as one string of letters, and where its blocks and entries begin. */
export interface BookFlow {
  headings: readonly BookHeading[];
  letters: string;
  /** Positions in `letters` at which a new paragraph or entry begins. */
  breaks: readonly number[];
}

export interface BookHeading {
  level: number;
  text: string;
  /** Where it stands in the running text. */
  at: number;
  /** The title of the book, which opens the text before the first heading. */
  isTitle?: boolean;
}

const RUNNING = new Set<Block["kind"]>(["paragraph", "bulletList", "numberedList", "quote", "box", "verse"]);

/** Formulas, captions, tables and notes may stand anywhere, so they are no part of the running text. */
export function flowOf(book: Book): BookFlow {
  let letters = "";
  const breaks: number[] = [];
  const headings: BookHeading[] = [];
  const sections = book.chapters.flatMap((chapter, c) => chapter.sections.map((section, s) => ({ section, chapter: s === 0 ? chapter : undefined, isFirst: c === 0 })));
  for (const { section, chapter, isFirst } of sections) {
    // Chapters are the sections of a paper, and what a book calls a section is one level lower.
    if (chapter) headings.push({ level: 1, text: chapter.title, at: letters.length, isTitle: isFirst && chapter.title === book.title });
    if (section.title !== undefined) headings.push({ level: section.level + 1, text: section.title, at: letters.length });
    for (const block of section.blocks) {
      if (!RUNNING.has(block.kind)) continue;
      for (const item of block.kind === "verse" ? [{ text: block.items.map((i) => i.text).join("\n") }] : block.items) {
        breaks.push(letters.length);
        letters += lettersOf(item.text);
      }
    }
  }
  return { letters, breaks, headings };
}

export function tablesOf(book: Book): string[][][] {
  return book.chapters.flatMap((c) => c.sections).flatMap((s) => s.blocks).filter((b) => b.kind === "table")
    .map((b) => b.items.map((i) => (i.cells ?? []).map((c) => i.text.slice(c.start, c.end))));
}

/** Every word of a book, wherever it stands. */
export function wordsOf(book: Book): string[] {
  const texts = book.chapters.flatMap((c) => [c.title, ...c.sections.flatMap((s) => [s.title ?? "", ...s.blocks.flatMap((b) => [b.label ?? "", ...b.items.flatMap((i) => [i.marker ?? "", i.text])])])]);
  return texts.flatMap((t) => t.split(/\s+/)).filter((w) => w !== "");
}
