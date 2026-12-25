import type { Span } from "./schema.ts";

/**
 * Text with inline spans, before it becomes a book item. Every operation keeps
 * the spans on the characters they were set on, so importers never do offset
 * arithmetic themselves.
 */
export interface RichText {
  readonly text: string;
  readonly spans: readonly Span[];
}

export const EMPTY: RichText = { text: "", spans: [] };

export function plain(text: string): RichText {
  return { text, spans: [] };
}

type Mark =
  | { type: Exclude<Span["type"], "link" | "noteRef"> }
  | { type: "noteRef"; label: string }
  | { type: "link"; href?: string; target?: string };

/** Marks the whole of `rich`. */
export function mark(rich: RichText, m: Mark): RichText {
  if (rich.text.length === 0) return rich;
  return { text: rich.text, spans: tidy([{ ...m, start: 0, end: rich.text.length } as Span, ...rich.spans]) };
}

export function concat(...parts: readonly RichText[]): RichText {
  let text = "";
  const spans: Span[] = [];
  for (const part of parts) {
    for (const s of part.spans) spans.push({ ...s, start: s.start + text.length, end: s.end + text.length });
    text += part.text;
  }
  return { text, spans: tidy(spans) };
}

export function slice(rich: RichText, start: number, end = rich.text.length): RichText {
  const spans: Span[] = [];
  for (const s of rich.spans) {
    const from = Math.max(s.start, start);
    const to = Math.min(s.end, end);
    if (to > from) spans.push({ ...s, start: from - start, end: to - start });
  }
  return { text: rich.text.slice(start, end), spans: tidy(spans) };
}

export function trim(rich: RichText): RichText {
  const start = rich.text.length - rich.text.trimStart().length;
  return slice(rich, start, Math.max(start, rich.text.trimEnd().length));
}

/**
 * Rebuilds the text by replacing every match, moving the spans with it. A
 * replacement keeps only the marks that covered all of what it replaces.
 */
export function replace(rich: RichText, pattern: RegExp, replacement: string): RichText {
  const matches = [...rich.text.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  if (matches.length === 0) return rich;
  let text = "";
  let at = 0;
  /** Where each match begins in the new text. */
  const placed: number[] = [];
  for (const { start, end } of matches) {
    text += rich.text.slice(at, start);
    placed.push(text.length);
    text += replacement;
    at = end;
  }
  text += rich.text.slice(at);

  /** The new place of an edge. One inside a match moves to the side the span has text on. */
  const moved = (offset: number, side: "start" | "end"): number => {
    let low = 0;
    for (let high = matches.length; low < high; ) {
      const middle = (low + high) >> 1;
      if (matches[middle]!.end <= offset) low = middle + 1;
      else high = middle;
    }
    // `low` is the first match that ends after the offset.
    const match = matches[low];
    if (match && offset > match.start) return placed[low]! + (side === "start" ? replacement.length : 0);
    return low === 0 ? offset : placed[low - 1]! + replacement.length + offset - matches[low - 1]!.end;
  };
  const spans = rich.spans.map((s): Span => ({ ...s, start: moved(s.start, "start"), end: moved(s.end, "end") }));
  return { text, spans: tidy(spans.filter((s) => s.end > s.start)) };
}

export function collapseWhitespace(rich: RichText): RichText {
  return trim(replace(rich, /\s+/g, " "));
}

export function without(rich: RichText, ...types: readonly Span["type"][]): RichText {
  return { text: rich.text, spans: rich.spans.filter((s) => !types.includes(s.type)) };
}

/** The same for marks that join when they touch. Two note markers side by side are two notes. */
function joinKey(span: Span): string | undefined {
  if (span.type === "noteRef") return undefined;
  return span.type === "link" ? JSON.stringify([span.href, span.target]) : span.type;
}

/** Sorts, and joins spans of one kind that touch, so equal content has equal spans. */
function tidy(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
  const out: Span[] = [];
  /** The last span of each mark, which is also the one that reaches furthest. */
  const latest = new Map<string, Span>();
  for (const span of sorted) {
    const key = joinKey(span);
    const before = key === undefined ? undefined : latest.get(key);
    if (before && before.end >= span.start) {
      before.end = Math.max(before.end, span.end);
      continue;
    }
    const own = { ...span };
    out.push(own);
    if (key !== undefined) latest.set(key, own);
  }
  return out;
}
