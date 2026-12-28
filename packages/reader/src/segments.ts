import type { Piece } from "./pieces.ts";

export type InlineStyle = "strong" | "emphasis" | "code" | "superscript" | "subscript" | "link";

/** Text in one style. A screen draws the segments of a line one after the other. */
export interface Segment {
  text: string;
  styles: readonly InlineStyle[];
  /** Where a link out of the book leads. A book can come from anyone, so check it before opening it. */
  href?: string;
}

/** The characters from `start` to `end`, cut where the style changes. */
export function segments(piece: Pick<Piece, "text" | "spans">, start: number, end: number): Segment[] {
  const spans = piece.spans.filter((s) => s.start < end && s.end > start);
  const cuts = new Set([start, end]);
  for (const span of spans) {
    cuts.add(Math.max(start, span.start));
    cuts.add(Math.min(end, span.end));
  }
  const edges = [...cuts].sort((a, b) => a - b);
  return edges.slice(0, -1).map((from, i) => {
    const to = edges[i + 1]!;
    const own = spans.filter((s) => s.start <= from && s.end >= to);
    const styles = own.map((s): InlineStyle => (s.type === "noteRef" ? "superscript" : s.type));
    const href = own.find((s) => s.type === "link")?.href;
    return { text: piece.text.slice(from, to), styles: [...new Set(styles)], ...(href === undefined ? {} : { href }) };
  });
}
