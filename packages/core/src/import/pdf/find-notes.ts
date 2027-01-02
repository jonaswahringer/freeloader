import { captionType } from "../caption.ts";
import { LEADER } from "./contents.ts";
import type { PdfGraphic } from "./engine.ts";
import { countWords, type Column, type Metrics, type Row } from "./layout.ts";
import { mostCommonNear } from "./statistics.ts";
import type { Piece } from "./text.ts";
import type { Claim, Zone } from "./zones.ts";

/** A sign in the line of the note itself. In the middle of a note, "§ 5" can open a line too. */
const SIGN = /^\s*([*∗†‡§¶♯+])\s*(?=\p{Lu}[\p{L}\s])/u;

/** The notes at the foot of a column: below a short rule, in small type with markers, or far below the text. */
export function markNotes({ page, rows, graphics, left, right }: Column, { bodySize: usual, leading }: Metrics, claim: Claim): void {
  // A list of the authors or an appendix can be in small type as a whole.
  const hasText = rows.some((r) => r.size > usual - 0.7 && countWords(r) > 3);
  const bodySize = hasText ? usual : Math.min(usual, mostCommonNear(rows, (r) => r.size, 0.25, (r) => r.text.length) ?? usual);
  const isSmaller = (r: Row) => r.size < bodySize - 0.7;
  const isSmall = (r: Row) => r.size < bodySize * 0.87;
  // Everything from the first note to the foot of the column is small print.
  const isFoot = (from: number, test = isSmaller) => from >= 0 && rows.slice(from).every((r) => test(r) && !r.mono && captionType(r.text) === undefined && !LEADER.test(r.text));
  const lines = graphics.filter((g) => g.kind !== "image" && g.box.y1 - g.box.y0 < 4 && g.box.x1 - g.box.x0 > bodySize);
  const isRule = ({ box }: PdfGraphic) => box.x0 < left + 4 && box.x1 > left && box.x1 - box.x0 < (right - left) * 0.5;
  // Lines side by side, or with others below them, are in a table.
  const rules = lines.filter((g) => isRule(g) && !lines.some((other) => other !== g && other.box.y0 > g.box.y0 - 1));
  let start = -1;
  for (const rule of rules) {
    const at = rows.findIndex((r) => r.top > rule.box.y0 - 2 && isSmaller(r));
    if (isFoot(at) && rows[at]!.top - rule.box.y1 < bodySize * 2) start = at;
  }
  // Without a rule, notes are the small rows at the foot that open with a raised number, or stand far below the text.
  if (start < 0) {
    const first = (test: (r: Row) => boolean) => { let i = rows.length; while (i > 0 && isFoot(i - 1, test)) i--; return i; };
    const small = first(isSmall);
    start = rows.findIndex((r, n) => n >= small && noteMarker(r) !== undefined);
    const smaller = first(isSmaller);
    const foot = rows.slice(smaller);
    const gap = smaller > 0 && smaller < rows.length ? rows[smaller]!.baseline - rows[smaller - 1]!.baseline : 0;
    const isApart = (spaces: number) => gap > leading * bodySize * spaces;
    // The first page has notes on the authors and on who may copy the text, and in others some are marked. More of them list where authors work.
    const marked = foot.filter((row) => noteMarker(row) !== undefined).length;
    const isBelowText = rows.slice(0, smaller).filter((row) => !isSmaller(row) && countWords(row) > 2).length > 3;
    const count = foot.length;
    // With a line between its rows, as wide as all of them, it is a table.
    const isTable = foot.length > 0 && lines.some(({ box }) => foot.every((r) => box.x0 < r.x0 && box.x1 > r.x1) && box.y0 > foot[0]!.baseline && box.y1 < foot.at(-1)!.baseline);
    const areAuthors = page === 1 && isApart(1.5) && count < 16 && isBelowText;
    if (areAuthors || (start < 0 && !isTable && ((isApart(1.8) && count < 5) || (isApart(1.5) && count < 16 && isBelowText && marked > 0 && marked < 5)))) start = smaller;
  }
  if (start < 0) return;
  for (let i = start; i < rows.length; i++) claim(i, { type: "note" });
}

/** Notes can also stand above a drawing or a table at the foot of a column. */
export function markNotesAbove(rows: readonly Row[], zones: readonly Zone[], { bodySize }: Metrics, claim: Claim): void {
  const isAside = (zone: Zone) => zone.type === "figure" || zone.type === "caption" || zone.type === "table";
  let end = rows.length;
  while (end > 0 && isAside(zones[end - 1]!)) end--;
  if (end === rows.length) return;
  let start = end;
  while (start > 0 && zones[start - 1]!.type === "text" && rows[start - 1]!.size < bodySize * 0.87) start--;
  const first = rows.findIndex((row, i) => i >= start && i < end && noteMarker(row) !== undefined);
  if (first >= 0) for (let i = first; i < end; i++) claim(i, { type: "note" });
}

/** The marker a footnote opens with: a number or sign, raised or in a smaller size, or a sign before a capital. */
export function noteMarker(row: Row): string | undefined {
  const [first, second] = row.cells.flatMap((c) => c.pieces);
  const text = first?.text.trim() ?? "";
  if (first && /^(\d{1,3}|[*∗†‡§¶♯])$/.test(text) && (first.script === "superscript" || first.size < row.size - 0.3 || (second !== undefined && first.size < second.size))) return text;
  return SIGN.exec(row.text)?.[1];
}

/** The first line of a note without its marker. */
export function withoutMarker(pieces: readonly Piece[], marker: string): Piece[] {
  const at = pieces.findIndex((p) => p.text.trim());
  const rest = pieces[at]!.text.trimStart().slice(marker.length);
  return [...(rest.trim() ? [{ ...pieces[at]!, text: rest }] : []), ...pieces.slice(at + 1)];
}
