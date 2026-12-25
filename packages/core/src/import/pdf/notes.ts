import type { Element } from "./elements.ts";
import type { Piece } from "./text.ts";

/**
 * Finds the raised number each footnote belongs to and marks it. A raised
 * number is also how powers are printed, so the number after a word or full
 * stop wins over one after a digit or a unit. Returns the notes nobody cites.
 */
export function linkNotes(elements: readonly Element[], notes: readonly Element[]): Element[] {
  const raised: { piece: Piece; score: number }[] = [];
  for (const element of elements) {
    if (element.kind === "code" || element.kind === "heading") continue;
    for (const entry of element.entries) for (const line of [...entry.lines, ...(entry.cells ?? []).flat()]) {
      line.forEach((piece, i) => {
        if (piece.script !== "superscript" || !/^\s*(\d{1,3}|[*†‡§¶])\s*$/.test(piece.text)) return;
        const before = line[i - 1]?.text.trimEnd() ?? "";
        const after = line[i + 1]?.text ?? "";
        const score = /[.,;:?!)\]”’"]$/.test(before) ? 4 : /\p{L}{3}$/u.test(before) ? 3 : /\p{L}$/u.test(before) ? 2 : /\d$/.test(before) ? 0 : 1;
        raised.push({ piece, score: score + (/^(\s|$|[.,;:)])/.test(after) ? 0.5 : 0) });
      });
    }
  }
  return notes.filter((note) => {
    const marker = note.entries[0]!.marker;
    const matches = raised.filter((r) => !r.piece.note && r.piece.text.trim() === marker);
    const best = matches.reduce<(typeof matches)[number] | undefined>((a, b) => (a && a.score >= b.score ? a : b), undefined);
    if (!best) return true;
    best.piece.note = marker;
    best.piece.script = undefined;
    return false;
  });
}

/** Numbers of the notes an element cites, in order. */
export function citedIn(element: Element): string[] {
  const out: string[] = [];
  for (const entry of element.entries) for (const line of [...entry.lines, ...(entry.cells ?? []).flat()]) for (const p of line) if (p.note) out.push(p.note);
  return out;
}
