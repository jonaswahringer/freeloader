import type { Piece } from "./pieces.ts";

/** One set line. `end` is the offset in the piece's text just after its last character. */
export interface Line {
  end: number;
  height: number;
}

/** What the screen says about a piece: how its text breaks into lines, and how high they are. */
export interface MeasuredPiece {
  lines: readonly Line[];
  /** Dropped when the piece starts a page. */
  spaceBefore: number;
}

/** Part of a piece on a page: the characters from `start` to `end`. */
export interface Slice {
  piece: number;
  start: number;
  end: number;
  spaceBefore: number;
}

export interface Page {
  slices: Slice[];
}

interface Row {
  piece: number;
  start: number;
  end: number;
  height: number;
  spaceBefore: number;
  /** A page may start here. */
  mayStartPage: boolean;
}

/**
 * Fills pages with lines. Titles stay with the text below them, and a paragraph
 * leaves at least two lines on either side of a page break. When a page has no
 * such break, it is filled to the last line that fits.
 */
export function paginate(pieces: readonly Piece[], measured: readonly MeasuredPiece[], pageHeight: number): Page[] {
  const rows = toRows(pieces, measured);
  const pages: Page[] = [];
  let first = 0;
  while (first < rows.length) {
    const overflow = firstRowBelow(rows, first, pageHeight);
    let next = overflow;
    if (overflow < rows.length) {
      while (next > first && !rows[next]!.mayStartPage) next--;
      if (next === first) next = overflow;
    }
    pages.push({ slices: toSlices(rows.slice(first, next)) });
    first = next;
  }
  return pages;
}

function toRows(pieces: readonly Piece[], measured: readonly MeasuredPiece[]): Row[] {
  return pieces.flatMap((_, index) => {
    const { lines, spaceBefore } = measured[index]!;
    const followsTitle = index > 0 && pieces[index - 1]!.keepWithNext;
    return lines.map((line, n): Row => ({
      piece: index,
      start: n === 0 ? 0 : lines[n - 1]!.end,
      end: line.end,
      height: line.height,
      spaceBefore: n === 0 ? spaceBefore : 0,
      mayStartPage: n === 0 ? !followsTitle : n >= 2 && n <= lines.length - 2,
    }));
  });
}

/** Always past `first`: a line higher than the page gets a page of its own. */
function firstRowBelow(rows: readonly Row[], first: number, pageHeight: number): number {
  let used = rows[first]!.height;
  let index = first + 1;
  for (; index < rows.length; index++) {
    used += rows[index]!.spaceBefore + rows[index]!.height;
    if (used > pageHeight) break;
  }
  return index;
}

function toSlices(rows: readonly Row[]): Slice[] {
  const slices: Slice[] = [];
  for (const row of rows) {
    const last = slices.at(-1);
    if (last?.piece === row.piece) last.end = row.end;
    else slices.push({ piece: row.piece, start: row.start, end: row.end, spaceBefore: last ? row.spaceBefore : 0 });
  }
  return slices;
}
