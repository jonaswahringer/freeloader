import type { TextLine } from "./elements.ts";
import { splitCell, type Cell } from "./cells.ts";
import type { Row } from "./layout.ts";

/** A table as the book keeps it: rows of cells, each with its printed lines. */
export interface Grid {
  columns: number;
  rows: TextLine[][][];
  headerRows: number;
}

/** A span of white from the top of a table to its foot, which keeps two columns apart. */
interface Gap { x0: number; x1: number }

interface Word {
  x0: number;
  x1: number;
  cell: Cell;
  text: string;
  /** Left edge of each character. */
  starts: number[];
  /** Was printed as one with the word before it, which fills its column, or with the one after it. */
  isCut?: true;
  isCutOff?: true;
}

/** One printed line of a table. */
interface Line {
  row: Row;
  words: Word[];
  /** Has words that stand apart. A heading across several columns has none. */
  isRegular: boolean;
}

/** What one printed line adds to each column. */
type Filled = (Word[] | undefined)[];

/** One row of the table with the printed lines it is made of. */
interface Group { lines: { line: Line; filled: Filled }[] }

/**
 * Reads rows of text as a table. Its columns are the spans of white that go through all
 * lines, and the drawn lines at `dividers`. `bands` are the rows between two ruled lines;
 * the first one is the header. Gives nothing when there is only one column.
 */
export function readGrid(bands: readonly (readonly Row[])[], dividers: readonly number[]): Grid | undefined {
  const lines = bands.map((band) => linesOf(band));
  const gaps = findGaps(lines, dividers);
  if (gaps.length === 0) return undefined;
  const widths = widthsOf(lines.flat(), gaps);
  const filled = lines.map((band) => band.map((line) => ({ line, filled: fill(line, gaps) })));
  // With a line under each row, what stands between two lines is one row. Between the header's or around groups it is not.
  const isRuled = lines.length > 3;
  const groups = filled.map((band) => (isRuled && isOneRow(band) ? [{ lines: band }] : joinWrapped(band, widths)));
  return {
    columns: widths.length,
    rows: groups.flat().map((g) => cellsOf(g, widths.length)),
    headerRows: groups.length > 1 ? groups[0]!.length : 0,
  };
}

// MARK: Columns

const isWide = (gap: number, size: number) => gap > size * 0.5;

function linesOf(rows: readonly Row[]): Line[] {
  const lines = rows.map((row) => ({ row, words: row.cells.flatMap(wordsOf).sort((a, b) => a.x0 - b.x0) }));
  const apart = ({ row, words }: (typeof lines)[number]) => words.filter((w, i) => i > 0 && isWide(w.x0 - words[i - 1]!.x1, row.size)).length;
  return lines.map((line) => ({ ...line, isRegular: apart(line) > 0 }));
}

function wordsOf(cell: Cell): Word[] {
  const words: Word[] = [];
  let open: Word | undefined;
  for (const run of cell.runs) [...run.starts].forEach((x0, i) => {
    const char = run.text[i]!;
    const x1 = run.starts[i + 1] ?? run.x1;
    if (!char.trim()) open = undefined;
    else if (open && x0 - open.x1 < run.size * 0.4) { open.x1 = Math.max(open.x1, x1); open.text += char; open.starts.push(x0); }
    else words.push(open = { x0, x1, cell, text: char, starts: [x0] });
  });
  return words;
}

function findGaps(bands: readonly (readonly Line[])[], dividers: readonly number[]): Gap[] {
  const all = bands.flat().filter((l) => l.isRegular);
  // The words of a header can be wider than the cells below them.
  const body = bands.slice(1).flat().filter((l) => l.isRegular);
  const regular = body.length > 1 ? body : all;
  const gaps = onlyColumns(whiteIn(regular), regular);
  const drawn = dividers.filter((x) => gaps.every((g) => x < g.x0 || x > g.x1)).map((x) => ({ x0: x, x1: x }));
  const both = [...gaps, ...drawn].sort((a, b) => a.x0 - b.x0);
  const filled = new Set(all.flatMap((l) => l.words).map((w) => columnAt(middle(w), both)));
  return both.filter((_, i) => filled.has(i + 1) && (i > 0 || filled.has(0)));
}

/** Where hardly any line has something printed. In a long table, a few cells can be too wide for their column. */
function whiteIn(lines: readonly Line[]): Gap[] {
  const most = Math.floor(lines.length / 6);
  const edges = lines.flatMap((l) => l.words).flatMap((w) => [{ x: w.x0, step: 1 }, { x: w.x1, step: -1 }]).sort((a, b) => a.x - b.x || b.step - a.step);
  const gaps: Gap[] = [];
  let printed = 0;
  let from: number | undefined;
  for (const { x, step } of edges) {
    const before = printed;
    printed += step;
    if (before === most + 1 && printed === most) from = x;
    else if (before === most && printed === most + 1 && from !== undefined && x - from > 0.5) gaps.push({ x0: from, x1: x });
  }
  return gaps;
}

/**
 * Drops white that is only the space between two words, in the lines that have something
 * on both sides. Columns stand further apart than that in most lines.
 */
function onlyColumns(gaps: readonly Gap[], lines: readonly Line[]): Gap[] {
  const shares = gaps.map((gap, i) => {
    const [from, to] = [gaps[i - 1]?.x1 ?? -Infinity, gaps[i + 1]?.x0 ?? Infinity];
    const around = lines.flatMap(({ row, words }) => {
      // A word right through it speaks against a column, unless the next cell starts within.
      if (words.some((w) => w.x0 < gap.x0 && w.x1 > gap.x1 && startAt(w, gap) < 0)) return [false];
      const next = words.findIndex((w) => middle(w) > middle(gap));
      const before = words[next - 1];
      return before && middle(before) > from && middle(words[next]!) < to ? [isWide(words[next]!.x0 - before.x1, row.size)] : [];
    });
    return around.length === 0 ? 1 : around.filter(Boolean).length / around.length;
  });
  const least = Math.min(1, ...shares);
  return least > 0.5 ? [...gaps] : onlyColumns(gaps.filter((_, i) => i !== shares.indexOf(least)), lines);
}

const middle = ({ x0, x1 }: { x0: number; x1: number }) => (x0 + x1) / 2;
const columnAt = (x: number, gaps: readonly Gap[]) => gaps.filter((g) => middle(g) < x).length;

/** How much room each column has: what its widest cell takes up. */
function widthsOf(lines: readonly Line[], gaps: readonly Gap[]): number[] {
  const words = lines.filter((l) => l.isRegular).flatMap((l) => l.words);
  return Array.from({ length: gaps.length + 1 }, (_, c) => {
    const own = words.filter((w) => columnAt(middle(w), gaps) === c);
    return own.length === 0 ? 0 : Math.max(...own.map((w) => w.x1)) - Math.min(...own.map((w) => w.x0));
  });
}

/** Words that run on across a gap belong to one cell, which stands in the column it starts in. */
function fill({ row, words: printed }: Line, gaps: readonly Gap[]): Filled {
  const filled: Filled = Array.from({ length: gaps.length + 1 });
  const words = printed.flatMap((word) => cutAt(word, gaps));
  const whites = words.map((w, i) => (i > 0 ? w.x0 - words[i - 1]!.x1 : Infinity));
  const phrases = whites.filter((white) => isWide(white, row.size)).length;
  const space = Math.min(row.size * 0.33, ...whites.filter((white) => white > row.size * 0.15)) * 1.3;
  // Where each column starts in this line: after the widest white that touches the gap.
  const starts = gaps.map((gap) => {
    const around = words.flatMap((w, i) => (i > 0 && w.x0 > gap.x0 && words[i - 1]!.x1 < gap.x1 + 1 ? [{ x: w.x0, white: whites[i]! }] : []));
    return around.length === 0 ? middle(gap) : around.reduce((a, b) => (b.white > a.white ? b : a)).x;
  });
  let column = 0;
  let phrase = -1;
  words.forEach((word, i) => {
    if (isWide(whites[i]!, row.size)) phrase++;
    // As many cells as columns: each has its own, wherever it stands.
    if (phrases === filled.length) column = phrase;
    else if (word.isCut || whites[i]! > space) column = Math.max(column, starts.filter((x) => word.x0 >= x).length);
    (filled[column] ??= []).push(word);
  });
  return filled;
}

/** Which character of a word stands where the column after a gap begins. */
const startAt = (word: Word, gap: Gap) => (gap.x0 > word.x0 ? word.starts.findIndex((x, i) => i > 0 && Math.abs(x - gap.x1) < 1) : -1);

/** A cell that fills its column touches the next one, whose text starts where the others in that column do. */
function cutAt(word: Word, gaps: readonly Gap[]): Word[] {
  const at = gaps.map((gap) => startAt(word, gap)).find((i) => i > 0);
  if (at === undefined) return [word];
  const [x, letters] = [word.starts[at]!, [...word.text]];
  const rest: Word = { ...word, x0: x, text: letters.slice(at).join(""), starts: word.starts.slice(at), isCut: true };
  return [{ ...word, x1: x, text: letters.slice(0, at).join(""), starts: word.starts.slice(0, at), isCutOff: true }, ...cutAt(rest, gaps)];
}

// MARK: Rows

/** In a row of wrapped cells most columns have fewer lines than the longest, in several rows they have about the same. */
function isOneRow(band: readonly { filled: Filled }[]): boolean {
  const cells = band[0]!.filled.map((_, column) => band.flatMap((l) => (l.filled[column] ? [l.filled[column].map((w) => w.text).join(" ")] : [])));
  const counts = cells.map((c) => c.length);
  // A number is short enough for one line.
  if (cells.some((c) => c.length > 1 && !c.some((text) => /\p{L}/u.test(text)))) return false;
  return counts.filter((n) => n === Math.max(...counts)).length * 2 <= counts.length;
}

/** A cell with more text than fits in its column goes on in the next printed line. */
function joinWrapped(lines: readonly { line: Line; filled: Filled }[], widths: readonly number[]): Group[] {
  const groups: Group[] = [];
  for (const next of lines) {
    const group = groups[groups.length - 1];
    if (group && goesOn(group, next, widths)) group.lines.push(next);
    else groups.push({ lines: [next] });
  }
  return groups;
}

function goesOn(group: Group, { line, filled }: { line: Line; filled: Filled }, widths: readonly number[]): boolean {
  const last = group.lines[group.lines.length - 1]!;
  const step = line.row.baseline - last.line.row.baseline;
  const size = Math.max(line.row.size, last.line.row.size);
  const own = filled.flatMap((words, column) => (words ? [{ words, above: group.lines.filter((l) => l.filled[column]).at(-1)?.filled[column], width: widths[column]! }] : []));
  // Raised or lowered signs, and a cell set between the lines of its neighbours.
  if (step < size * 0.5 || (step < size * 0.85 && own.every((c) => !c.above))) return true;
  if (own.length * 2 > widths.length && widths.length > 2) return false;
  const all = group.lines.reduce((n, l) => Math.max(n, l.filled.filter(Boolean).length), 0);
  return step < size * 1.5 && own.length < all && own.every(({ words, above, width }) => {
    const text = words.map((w) => w.text).join(" ");
    const room = above ? width - (above[above.length - 1]!.x1 - above[0]!.x0) : 0;
    return above !== undefined && /\p{L}{2}|^[(\[]/u.test(text) && words[0]!.x1 - words[0]!.x0 + size * 0.25 > room;
  });
}

// MARK: Cells

function cellsOf({ lines }: Group, columns: number): TextLine[][] {
  return Array.from({ length: columns }, (_, c) => lines.flatMap(({ filled }) => (filled[c] ? [textOf(filled[c])] : [])));
}

/** The pieces of some words of a row, which can come from several cells or be a part of one. */
function textOf(words: readonly Word[]): TextLine {
  const out: TextLine = [];
  let last: Word | undefined;
  for (const cell of new Set(words.map((w) => w.cell))) {
    const own = words.filter((w) => w.cell === cell);
    const part = cutOut(cell, own[0]!, own[own.length - 1]!);
    if (last && own[0]!.x0 - last.x1 > part.pieces[0]!.size * 0.2) out.push({ ...part.pieces[0]!, text: " ", script: undefined });
    out.push(...part.pieces);
    last = own[own.length - 1]!;
  }
  return out;
}

/** The part of a cell from one of its words to another. */
function cutOut(cell: Cell, first: Word, last: Word): Cell {
  const part = (first.x0 > cell.box.x0 + 1 && splitCell(cell, first.x0)?.[1]) || cell;
  const after = last.isCutOff ? last.x1 : wordsOf(part).find((w) => w.x0 > last.x1 - 0.5)?.x0;
  return (after !== undefined && splitCell(part, after)?.[0]) || part;
}
