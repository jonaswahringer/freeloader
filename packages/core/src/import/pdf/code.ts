import type { Entry, TextLine } from "./elements.ts";
import type { Row } from "./layout.ts";
import type { Piece } from "./text.ts";

/** Further to the right than any code; only letters of a broken size lead there. */
const MAX_COLUMN = 400;

/** The name of the language, as it can stand in a corner of a panel. */
export function isLanguageTag(row: Row): boolean {
  return !row.mono && row.cells.length === 1 && /^[a-z][a-z0-9+#]{0,14}$/i.test(row.text.trim());
}

/** A printed line of code. Its indent is counted later, once all lines of the listing are known. */
export function codeEntry(row: Row, columnLeft: number): Entry {
  const [first, ...rest] = row.cells;
  const x = first!.box.x0;
  let text = first!.text.trimEnd();
  const advance = text.length > 0 ? (first!.box.x1 - x) / text.length : row.size * 0.6;
  for (const cell of rest) text = text.padEnd(columns(cell.box.x0 - x, advance)) + cell.text.trimEnd();
  return { lines: [[typed(text, row.size)]], printed: { x: x - columnLeft, advance } };
}

/** A step of a program in words. Its letters have no common width, and its formulas keep their style. */
export function programEntry(row: Row, columnLeft: number): Entry {
  const advance = row.size * 0.5;
  const pieces = row.cells.flatMap((cell, i) => {
    const before = row.cells[i - 1];
    return before ? [typed(" ".repeat(Math.max(1, columns(cell.box.x0 - before.box.x1, advance))), row.size), ...cell.pieces] : cell.pieces;
  });
  return { lines: [pieces], printed: { x: row.x0 - columnLeft, advance } };
}

const typed = (text: string, size: number): Piece => ({ text, strong: false, emphasis: false, code: false, size });

/** The lines as typed: an indent that is only drawn is turned back into spaces. */
export function codeLines(entries: readonly Entry[]): TextLine[] {
  const left = Math.min(...entries.flatMap((e) => (e.printed ? [e.printed.x] : [])));
  const space = spaceWidth(entries, left);
  return entries.map(({ lines, printed }) => {
    const pieces = lines.flat();
    return printed ? [typed(" ".repeat(columns(printed.x - left, space ?? printed.advance)), pieces[0]?.size ?? 0), ...pieces] : pieces;
  });
}

/**
 * LaTeX can set indents tighter than letters. The smallest indent is short enough
 * to count its spaces right all the same, and that gives the width of one.
 */
function spaceWidth(entries: readonly Entry[], left: number): number | undefined {
  let smallest: { width: number; spaces: number } | undefined;
  for (const { printed } of entries) {
    if (!printed) continue;
    const width = printed.x - left;
    const spaces = columns(width, printed.advance);
    if (spaces > 0 && (!smallest || width < smallest.width)) smallest = { width, spaces };
  }
  return smallest && smallest.width / smallest.spaces;
}

function columns(width: number, advance: number): number {
  return Math.min(MAX_COLUMN, Math.max(0, Math.round(width / advance) || 0));
}
