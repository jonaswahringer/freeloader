import type { DraftChapter, DraftSection } from "../../format/draft.ts";
import type { Element } from "./elements.ts";

const CHAPTER_LABEL = /^(chapter|part|appendix|book|prologue|epilogue|introduction|preface|foreword|afterword|references|bibliography|index|glossary|kapitel|teil|anhang)\b/i;

/**
 * Finds the size of heading that opens chapters: the largest that is used more
 * than once, or whose headings say "Chapter". There is no upper limit on how
 * many there may be (P-04).
 */
export function chapterTier(headings: readonly { size: number; text: string }[]): number | undefined {
  const tiers = new Map<number, string[]>();
  for (const h of headings) {
    if (/^(table of )?contents$/i.test(h.text)) continue;
    tiers.set(h.size, [...(tiers.get(h.size) ?? []), h.text]);
  }
  const sizes = [...tiers.keys()].sort((a, b) => b - a);
  const labelled = sizes.find((s) => tiers.get(s)!.filter((t) => CHAPTER_LABEL.test(t)).length >= 2);
  const repeated = sizes.find((s) => tiers.get(s)!.length >= 2);
  if (labelled !== undefined && repeated !== undefined) return Math.max(labelled, repeated) === labelled ? labelled : preferLabelled(tiers, labelled, repeated);
  return labelled ?? repeated ?? sizes[0];
}

/** "Part One" pages can be larger than chapters but few; the text hangs off the chapters. */
function preferLabelled(tiers: ReadonlyMap<number, string[]>, labelled: number, repeated: number): number {
  const isPart = tiers.get(repeated)!.every((t) => /^(part|book|teil)\b/i.test(t));
  return isPart || tiers.get(labelled)!.length > tiers.get(repeated)!.length ? labelled : repeated;
}

export interface Heading { size: number; text: string }

/** A heading's tier: its size, with bold italic just below upright bold of the same size. */
export function tierOf(element: Element): number {
  return Math.round((element.first.size - (element.first.italic ? 0.05 : 0)) * 20) / 20;
}

export type Flow = { heading: Heading; page: number } | { block: DraftSection["blocks"][number] };

const LABEL_ONLY = /^(?:chapter|part|appendix|kapitel|teil|anhang)\s+(?:\d+|[ivxlc]+|[a-z])[.:]?$/i;

/** "Chapter 4" printed on a line of its own above the title becomes part of the title. */
function joinLabels(flow: readonly Flow[]): Flow[] {
  const out: Flow[] = [];
  for (const f of flow) {
    const last = out[out.length - 1];
    if (last && "heading" in f && "heading" in last && last.page === f.page && LABEL_ONLY.test(last.heading.text) && !LABEL_ONLY.test(f.heading.text)) {
      out[out.length - 1] = { ...f, heading: { size: Math.max(f.heading.size, last.heading.size), text: `${last.heading.text.replace(/[.:]$/, "")}: ${f.heading.text}` } };
    } else out.push(f);
  }
  return out;
}

/** Hangs blocks under sections and sections under chapters. */
export function buildChapters(source: readonly Flow[], opening: { title: string }): DraftChapter[] {
  const flow = joinLabels(source);
  const headings = flow.flatMap((f) => ("heading" in f ? [f.heading] : []));
  const top = chapterTier(headings);
  // Large type on the title pages says nothing about the levels inside a chapter.
  const inside = headings.slice(Math.max(0, headings.findIndex((h) => h.size === top)));
  const lower = [...new Set(inside.map((h) => h.size).filter((s) => top !== undefined && s < top))].sort((a, b) => b - a);
  const front: DraftChapter = { title: opening.title, role: "front", sections: [{ level: 0, blocks: [] }] };
  const chapters = [front];
  for (const f of flow) {
    const chapter = chapters[chapters.length - 1]!;
    if ("block" in f) chapter.sections[chapter.sections.length - 1]!.blocks.push(f.block);
    else if (top !== undefined && f.heading.size >= top) chapters.push({ title: f.heading.text, sections: [{ level: 0, blocks: [] }] });
    else chapter.sections.push({ title: f.heading.text, level: Math.min(6, Math.max(0, lower.indexOf(f.heading.size)) + 1), blocks: [] });
  }
  const used = chapters.filter((c) => c !== front || c.sections.some((s) => s.blocks.length > 0));
  if (used.length === 1) used[0]!.role = "body";
  return used;
}
