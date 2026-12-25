import type { DraftBlock, DraftChapter, DraftSection } from "../../format/draft.ts";

/** A document as its author declared it: headings and blocks, in order. */
export type Token =
  | { type: "heading"; level: number; title: string; anchors: string[] }
  | { type: "block"; block: DraftBlock };

export function headingCount(tokens: readonly Token[], level: number): number {
  return tokens.filter((t) => t.type === "heading" && t.level === level).length;
}

export function firstTitle(tokens: readonly Token[]): string | undefined {
  for (const t of tokens) if (t.type === "heading" && t.level === 1) return t.title;
  return undefined;
}

/**
 * One file that is a whole book. With several H1s, those are the chapters.
 * With one, it is the book title and the H2s are the chapters.
 */
export function outlineBook(tokens: readonly Token[], title: string): DraftChapter[] {
  const chapterLevel = headingCount(tokens, 1) <= 1 && headingCount(tokens, 2) > 0 ? 2 : 1;
  const chapters: DraftChapter[] = [];
  // Text before the first chapter heading opens the book under the book title.
  let chapter: DraftChapter & { anchors: string[] } = { title, sections: [], anchors: [] };
  let declared = false;
  let section: DraftSection = { level: 0, blocks: [] };

  const closeSection = () => {
    if (section.title || section.blocks.length > 0) chapter.sections.push(section);
    section = { level: 0, blocks: [] };
  };
  const openChapter = (next: string, anchors: string[]) => {
    const isEmpty = !declared && chapter.sections.length === 0;
    if (!isEmpty) chapters.push(chapter);
    chapter = { title: next, sections: [], anchors: isEmpty ? [...chapter.anchors, ...anchors] : [...anchors] };
  };

  for (const token of tokens) {
    if (token.type === "block") {
      section.blocks.push(token.block);
      continue;
    }
    closeSection();
    if (token.level <= chapterLevel) {
      openChapter(token.title, token.anchors);
      declared = token.level === chapterLevel;
    } else {
      section = { title: token.title, level: token.level - chapterLevel, blocks: [], anchors: token.anchors };
    }
  }
  closeSection();
  if (declared || chapter.sections.length > 0) chapters.push(chapter);
  return chapters;
}

/** One file that is one chapter: its first H1 names it, every other heading opens a section. */
export function outlineChapter(tokens: readonly Token[], fallbackTitle: string, fileAnchors: string[]): DraftChapter | null {
  const chapter: DraftChapter = { title: fallbackTitle, sections: [], anchors: [...fileAnchors] };
  let section: DraftSection = { level: 0, blocks: [] };
  let named = false;
  const close = () => {
    if (section.title || section.blocks.length > 0) chapter.sections.push(section);
  };
  for (const token of tokens) {
    if (token.type === "block") section.blocks.push(token.block);
    else if (token.level === 1 && !named) {
      named = true;
      chapter.title = token.title;
      chapter.anchors!.push(...token.anchors);
    } else {
      close();
      section = { title: token.title, level: Math.max(1, token.level - 1), blocks: [], anchors: token.anchors };
    }
  }
  close();
  return chapter.sections.some((s) => s.blocks.length > 0) ? chapter : null;
}
