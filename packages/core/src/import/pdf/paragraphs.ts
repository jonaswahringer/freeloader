import type { Metrics, Row } from "./layout.ts";
import { mostCommon } from "./statistics.ts";
import { pieceText, type Piece } from "./text.ts";

export interface Paragraph { rows: Row[]; indented: boolean }

/** The edges of running text. A block is set in as a whole, and ragged lines end where they will. */
export interface Edges { left: number; right: number; ragged?: boolean; isBlock?: boolean }

/**
 * Splits running text where a new paragraph starts: at a first-line indent, at
 * a larger gap, or after a line that ends although the next word had room.
 */
export function splitParagraphs(rows: readonly Row[], edges: Edges, metrics: Metrics): Paragraph[] {
  const out: Paragraph[] = [];
  let hangsAt: number | undefined;
  let above: Row | undefined;
  /** Limits of a sum push the next line down. */
  let isPushed = false;
  for (const [i, row] of rows.entries()) {
    const current = out[out.length - 1];
    const indent = row.besideDropCap ? 0 : row.x0 - edges.left;
    const indented = indent > row.size * 0.5 && indent < row.size * 4;
    if (!current || !above) {
      out.push({ rows: [row], indented });
      above = row;
      continue;
    }
    if (isBetweenLines(above, row, rows[i + 1], metrics)) {
      current.rows.push(row);
      isPushed = true;
      continue;
    }
    const leading = metrics.leading * (isPushed && !endsSentence(above) ? 1.6 : 1);
    isPushed = false;
    const gap = row.baseline - above.baseline > leading * row.size * 1.25;
    // Further than a line that is set in itself goes no indent, only what hangs from that line.
    const isDeeper = current.rows.length === 1 && (current.indented || edges.isBlock === true) && hangsFrom(above, row);
    const ragged = !metrics.justified || opensWithTerm(current.rows[0]!) || edges.ragged === true || isDeeper;
    const ended = endsParagraph(above, row, edges.right, ragged);
    // A term in bold or a marker whose further lines are set in: a definition or a point, not an indent.
    const opener = current.rows[0]!;
    const isHanging = isDeeper || (!current.indented && opensWithTerm(opener)) || (opensWithMarker(opener) && row.x0 > opener.x0 + row.size * 0.5);
    if (current.rows.length === 1 && indented && !gap && !ended && isHanging) hangsAt = row.x0;
    const hangs = hangsAt !== undefined && Math.abs(row.x0 - hangsAt) < 2;
    // Right below a line of the same paragraph that is set in just as far.
    const isLevel = current.rows.length > 1 && Math.abs(row.x0 - above.x0) < 1;
    const back = (hangsAt !== undefined && !hangs) || isNextPoint(current.rows, row) || (Math.abs(row.x0 - edges.left) < 2 && opensWithTitle(row) && endsSentence(above));
    if (back || (!runsOn(above, row, edges, leading) && (gap || (ended && !row.besideDropCap) || (indented && !hangs && !isLevel)))) {
      hangsAt = undefined;
      out.push({ rows: [row], indented });
    } else current.rows.push(row);
    above = row;
  }
  return out;
}

/** Set in further than the line above, which ends no sentence. */
export const hangsFrom = (above: Row, row: Row) => row.x0 > above.x0 + row.size * 0.5 && row.x0 < above.x0 + row.size * 4 && !endsSentence(above);

/** The edges of a block that is set in from both sides, when its lines fill it from one to the other. */
export function justifiedEdges(rows: readonly Row[]): { left: number; right: number } | undefined {
  const [left, right] = [mostCommon(rows, (r) => Math.round(r.x0)), mostCommon(rows, (r) => Math.round(r.x1))];
  if (rows.length < 4 || left === undefined || right === undefined) return undefined;
  // A hyphen or a full stop can stand out a little.
  const full = rows.filter((r) => Math.abs(r.x1 - right) < 2);
  return full.length >= rows.length * 0.6 && full.some((r) => Math.abs(r.x0 - left) < 1.5) ? { left, right } : undefined;
}

/** Opens with words in bold, as an entry in a list of definitions does. */
export function opensWithTerm(row: Row): boolean {
  const pieces = row.cells[0]!.pieces.filter((p) => p.text.trim());
  return pieces.length > 1 && pieces[0]!.strong && !pieces[1]!.strong;
}

/** Opens with a title in bold or italics, as in "Motion simulation. The data". What goes on in the same style after a formula is a sentence. */
function opensWithTitle(row: Row): boolean {
  const pieces = row.cells[0]!.pieces.filter((p) => p.text.trim());
  const isOther = (p: Piece) => p.strong !== pieces[0]!.strong || p.emphasis !== pieces[0]!.emphasis;
  const end = pieces.findIndex(isOther);
  const text = pieces.slice(Math.max(0, end)).find((p) => /\p{L}{2}/u.test(p.text));
  return end > 0 && (pieces[0]!.strong || pieces[0]!.emphasis) && text !== undefined && isOther(text)
    && /^\p{Lu}.*\p{L}{3}.*[.:]$/u.test(pieceText(pieces.slice(0, end)).trim());
}

/** "(1) The first", "(a) The first", "(ii) The second". */
const opensWithMarker = (row: Row) => /^\s*\((?:\d{1,2}|[a-z]|[ivx]{2,4})\)\s/i.test(row.text);

/** Below finished text, a marker that stands out to its left, or the one that follows the marker this text opens with. */
function isNextPoint(rows: readonly Row[], row: Row): boolean {
  const [opener, above] = [rows[0]!, rows[rows.length - 1]!];
  const standsOut = rows.length > 1 && opensWithMarker(row) && above.x0 - row.x0 > row.size * 0.5;
  return (standsOut || follows(opener.text, row.text)) && endsSentence(above);
}

const MARKERS = [[..."abcdefghijklmnopqrstuvwxyz"], ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"], Array.from({ length: 30 }, (_, i) => `${i + 1}`)];

/** "(b)" after "(a)", "iii." after "ii.", "(c3)" after "(c2)". */
function follows(a: string, b: string): boolean {
  const [first, second] = [a, b].map((text) => /^\s*(\(?)([A-Za-z](?=\d))?(\d{1,2}|[a-z]|[ivx]{2,4})([).])\s/.exec(text));
  return first != null && second != null && [1, 2, 4].every((n) => first[n] === second[n])
    && MARKERS.some((list) => list.includes(first[3]!) && list.indexOf(second[3]!) === list.indexOf(first[3]!) + 1);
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

/** Signs of a formula in the text, such as a denominator, closer to the line above than the next one can be, or small ones above or below a sign in the lines around them. */
export function isBetweenLines(above: Row, row: Row, below: Row | undefined, { leading, bodySize }: Metrics): boolean {
  const line = leading * bodySize;
  const step = row.baseline - above.baseline;
  // Small names such as "min" or "ind" are signs as well.
  const isSmall = row.size < above.size * 0.85;
  if ((isSmall ? /\p{L}{4}/u : /\p{L}{3}/u).test(row.text)) return false;
  if (step < line * 0.8) return true;
  if (!isSmall || !below || Math.abs(below.size - above.size) >= 0.4 || below.baseline - above.baseline >= line * 2) return false;
  const isLimit = row.x0 > above.x0 && row.x1 < above.x1 && step < line * 1.3;
  return isLimit || below.baseline - row.baseline < line * 0.8;
}

/** Large brackets, roots and sums. Most have no character of their own, and they push lines apart. */
const TALL_SIGN = /[\uFFFD\uE000-\uF8FF∑∏]/u;

/** A sentence that stops near the edge and goes on below, whatever the lines look like. Small letters say so most clearly. */
export function runsOn(above: Row, row: Row, { left, right }: { left: number; right: number }, leading: number): boolean {
  const step = row.baseline - above.baseline;
  const isPushed = TALL_SIGN.test(above.text) || TALL_SIGN.test(row.text);
  if (step <= 0 || step >= leading * row.size * (isPushed ? 2.3 : 1.7) || Math.abs(row.size - above.size) >= 0.4) return false;
  if (isDivided(above.text)) return true;
  if (opensWithTerm(row) || endsSentence(above)) return false;
  const room = right - above.x1;
  // No paragraph ends with a comma.
  const isOpen = /,$/.test(above.text.trim()) && Math.abs(row.x0 - left) < 2;
  if (startsSmall(row) || isOpen) return room < (right - left) * 0.25 || Math.abs(above.x1 - row.x1) < 1.5;
  return room < above.size * 1.5 && step < leading * row.size * (isPushed ? 2.1 : 1.5);
}

/** Ends within a word, as in "Benjamin-" before "Bona". */
export const isDivided = (text: string) => /\p{L}{2}[-\u2010\u00AD]$/u.test(text.trimEnd());

const ABBREVIATION = /(?:\bet al|\bi\.e|\be\.g|\bcf|\bvs|\b(?:Fig|Eq|Ref|Sec|Tab)s?|\bresp)\.$/;

/** Ends with a full stop or the like. The number of a note can follow, or the box at the end of a proof. */
const endsSentence = (row: Row) => !ABBREVIATION.test(row.text.trim()) && /[.!?:;]["”’)\]]*(?:\d*|\s*[^\p{L}\p{N}\p{P}\s]{1,2})$/u.test(row.text.trim());

/** Opens with a word in small letters, which no sentence does. A single letter can be a sign in a formula. */
export const startsSmall = (row: Row) => /^\p{Ll}{2,}(?![\p{L}\p{N}(])/u.test(row.text.trim());
