import type { Metrics, Row } from "./layout.ts";
import { mostCommon } from "./statistics.ts";

export interface Paragraph { rows: Row[]; indented: boolean }

/**
 * Splits running text where a new paragraph starts: at a first-line indent, at
 * a larger gap, or after a line that ends although the next word had room.
 */
export function splitParagraphs(rows: readonly Row[], edges: { left: number; right: number; ragged?: boolean }, metrics: Metrics): Paragraph[] {
  const out: Paragraph[] = [];
  let hangsAt: number | undefined;
  let above: Row | undefined;
  for (const row of rows) {
    const current = out[out.length - 1];
    const indent = row.besideDropCap ? 0 : row.x0 - edges.left;
    const indented = indent > row.size * 0.5 && indent < row.size * 4;
    if (!current || !above) {
      out.push({ rows: [row], indented });
      above = row;
      continue;
    }
    if (isBetweenLines(above, row, metrics)) {
      current.rows.push(row);
      continue;
    }
    const gap = row.baseline - above.baseline > metrics.leading * row.size * 1.25;
    const ragged = !metrics.justified || opensWithTerm(current.rows[0]!) || edges.ragged === true;
    const ended = endsParagraph(above, row, edges.right, ragged);
    // A term in bold whose further lines are set in: a definition, not an indent.
    if (current.rows.length === 1 && indented && !gap && !ended && !current.indented && opensWithTerm(current.rows[0]!)) hangsAt = row.x0;
    const hangs = hangsAt !== undefined && Math.abs(row.x0 - hangsAt) < 2;
    const back = hangsAt !== undefined && !hangs;
    if (back || (!runsOn(above, row, edges, metrics) && (gap || (ended && !row.besideDropCap) || (indented && !hangs)))) {
      hangsAt = undefined;
      out.push({ rows: [row], indented });
    } else current.rows.push(row);
    above = row;
  }
  return out;
}

/** The edges of a block that is set in from both sides, when its lines fill it from one to the other. */
export function justifiedEdges(rows: readonly Row[]): { left: number; right: number } | undefined {
  const [left, right] = [mostCommon(rows, (r) => Math.round(r.x0)), mostCommon(rows, (r) => Math.round(r.x1))];
  if (rows.length < 4 || left === undefined || right === undefined) return undefined;
  const full = rows.filter((r) => Math.abs(r.x1 - right) < 1.5);
  return full.length >= rows.length * 0.6 && full.some((r) => Math.abs(r.x0 - left) < 1.5) ? { left, right } : undefined;
}

/** Opens with words in bold, as an entry in a list of definitions does. */
export function opensWithTerm(row: Row): boolean {
  const pieces = row.cells[0]!.pieces.filter((p) => p.text.trim());
  return pieces.length > 1 && pieces[0]!.strong && !pieces[1]!.strong;
}

/**
 * True when `row` stops short of the right edge although the next word would
 * have fitted. Justified lines are stretched to the edge, so there any gap will do.
 */
export function endsParagraph(row: Row, next: Row, right: number, ragged: boolean): boolean {
  if (row.besideDropCap) return false;
  if (!ragged && right - row.x1 > row.size * 0.9) return true;
  // Room for a space and, if the word can be divided, a hyphen.
  return right - row.x1 > next.firstWord + row.size * 0.65;
}

/** Signs of a formula in the text, such as limits or a denominator, closer to the line above than the next one can be. */
export function isBetweenLines(above: Row, row: Row, { leading, bodySize }: Metrics): boolean {
  return row.baseline - above.baseline < leading * bodySize * 0.8 && !/\p{L}{3}/u.test(row.text);
}

/** A sentence that stops near the edge and goes on below, whatever the lines look like. Small letters say so most clearly. */
export function runsOn(above: Row, row: Row, { left, right }: { left: number; right: number }, { leading }: Metrics): boolean {
  const step = row.baseline - above.baseline;
  if (step <= 0 || step >= leading * row.size * 1.7 || Math.abs(row.size - above.size) >= 0.4 || opensWithTerm(row) || /[.!?:;]["”’)\]]*\d*$/.test(above.text.trim())) return false;
  const room = right - above.x1;
  if (startsSmall(row)) return room < (right - left) * 0.25 || Math.abs(above.x1 - row.x1) < 1.5;
  return room < above.size * 1.5 && step < leading * row.size * 1.25;
}

/** Opens with a word in small letters, which no sentence does. A single letter can be a sign in a formula. */
export const startsSmall = (row: Row) => /^\p{Ll}{2,}(?![\p{L}\p{N}(])/u.test(row.text.trim());
