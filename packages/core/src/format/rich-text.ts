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

/** Rebuilds the text by replacing every match, moving the spans with it. */
export function replace(rich: RichText, pattern: RegExp, replacement: string): RichText {
  const parts: RichText[] = [];
  let at = 0;
  for (const match of rich.text.matchAll(pattern)) {
    parts.push(slice(rich, at, match.index));
    const covered = slice(rich, match.index, match.index + match[0].length);
    // A replacement keeps only the marks that covered all of what it replaces.
    const whole = covered.spans.filter((s) => s.start === 0 && s.end === covered.text.length);
    parts.push({ text: replacement, spans: replacement ? whole.map((s) => ({ ...s, start: 0, end: replacement.length })) : [] });
    at = match.index + match[0].length;
  }
  if (at === 0 && parts.length === 0) return rich;
  parts.push(slice(rich, at));
  return concat(...parts);
}

export function collapseWhitespace(rich: RichText): RichText {
  return trim(replace(rich, /\s+/g, " "));
}

export function without(rich: RichText, ...types: readonly Span["type"][]): RichText {
  return { text: rich.text, spans: rich.spans.filter((s) => !types.includes(s.type)) };
}

function sameMark(a: Span, b: Span): boolean {
  if (a.type !== b.type) return false;
  if (a.type === "link" && b.type === "link") return a.href === b.href && a.target === b.target;
  // Two note markers side by side are two notes.
  return a.type !== "noteRef";
}

/** Sorts, and joins spans of one kind that touch, so equal content has equal spans. */
function tidy(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
  const out: Span[] = [];
  for (const span of sorted) {
    const joined = lastIndex(out, (o) => o.end >= span.start && sameMark(o, span));
    if (joined >= 0) {
      const o = out[joined]!;
      out[joined] = { ...o, end: Math.max(o.end, span.end) };
    } else out.push({ ...span });
  }
  return out;
}

function lastIndex<T>(list: readonly T[], test: (value: T) => boolean): number {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i]!)) return i;
  return -1;
}
