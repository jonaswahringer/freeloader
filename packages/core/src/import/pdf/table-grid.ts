import type { TextLine } from "./elements.ts";
import { splitCell, type Cell } from "./cells.ts";
import type { Row } from "./layout.ts";

/** A table as the book keeps it: rows of cells, each with its printed lines. */
export interface Grid {
  columns: number;
  rows: TextLine[][][];
  headerRows: number;
}

interface Span { x0: number; x1: number }

/** A line drawn between two columns, with the height of each of its pieces. */
export interface Divider { x: number; pieces: readonly { y0: number; y1: number }[] }

/** Whether a line is drawn between two rows, below some of their columns. */
type IsParted = (above: Row, below: Row) => boolean;

/** In a header any line can be one of these, in the body only one from the border of a column to that of another. */
export interface Parted { inHeader: IsParted; inBody: IsParted }

/** A span of white from the top of a table to its foot, which keeps two columns apart. */
type Gap = Span;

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
  /** Has words that stand apart, or nothing but figures. A heading across several columns has neither. */
  isRegular: boolean;
}

/** What one printed line adds to each column. */
type Filled = (Word[] | undefined)[];

interface Filling { line: Line; filled: Filled }

/** One row of the table with the printed lines it is made of. */
interface Group { lines: Filling[] }

/**
 * Reads rows of text as a table. Its columns are the spans of white that go through all
 * lines, and the lines drawn between them, `dividers`. `bands` are the rows between two ruled lines;
 * the first one is the header. Gives nothing when there is only one column.
 */
export function readGrid(bands: readonly (readonly Row[])[], dividers: readonly Divider[], parted: Parted): Grid | undefined {
  const lines = bands.map((band) => linesOf(band));
  // What stands above a line under some columns is the title of these.
  const [header = [], ...body] = lines;
  const names = header.filter((line, i) => !header.slice(i + 1).some((below) => parted.inHeader(line.row, below.row)));
  const gaps = findGaps([names, ...body], dividers, lines);
  if (gaps.length === 0) return undefined;
  const widths = widthsOf(lines.flat(), gaps);
  const filled = lines.map((band) => band.map((line) => ({ line, filled: fill(line, gaps, dividers) })));
  // With a line under each row, what stands between two lines is one row. Around groups or in a header with cells across several columns it is not.
  const isRuled = lines.length > 3;
  const isSpanned = lines[0]!.some((line, i) => i > 0 && parted.inHeader(lines[0]![i - 1]!.row, line.row)) || lines[0]!.some((line) => phrasesOf(line).some(({ x0, x1 }) => gaps.some((gap) => x0 < gap.x0 && x1 > gap.x1)));
  const groups = filled.map((band, i) => {
    const pieces = piecesOf(band, parted.inBody);
    return pieces.flatMap((lines) => {
      const isBetweenRules = pieces.length > 1 ? isFull(lines, widths) : isRuled;
      return isBetweenRules && !(i === 0 && isSpanned) && isOneRow(lines, widths) ? [{ lines }] : joinWrapped(lines, widths, parted, i === 0);
    });
  });
  return {
    columns: widths.length,
    rows: groups.flat().map((g) => cellsOf(g, widths.length)),
    headerRows: groups.length > 1 ? groups[0]!.length : 0,
  };
}

// MARK: Columns

const isWide = (gap: number, size: number) => gap > size * 0.5;

function linesOf(rows: readonly Row[]): Line[] {
  return rows.map((row) => {
    const words = row.cells.flatMap(wordsOf).sort((a, b) => a.x0 - b.x0);
    return { row, words, isRegular: phrasesOf({ row, words }).length > 1 || (words.length > 2 && words.every((w) => isFigure(w.text))) };
  });
}

/** Words with no more than a space between them. */
function phrasesOf({ row, words }: Pick<Line, "row" | "words">): Span[] {
  const phrases: Span[] = [];
  for (const { x0, x1 } of words) {
    const last = phrases[phrases.length - 1];
    if (last && !isWide(x0 - last.x1, row.size)) last.x1 = Math.max(last.x1, x1);
    else phrases.push({ x0, x1 });
  }
  return phrases;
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

function findGaps(bands: readonly (readonly Line[])[], dividers: readonly Divider[], whole: readonly (readonly Line[])[]): Gap[] {
  const all = bands.flat().filter((l) => l.isRegular);
  // The words of a header can be wider than the cells below them.
  const body = bands.slice(1).flat().filter((l) => l.isRegular);
  const regular = body.length > 1 ? body : all;
  const empty = whiteIn(regular, 0).sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0));
  // Where nothing at all stands in such white, the columns begin and end right beside that.
  const usual = whiteIn(regular, Math.floor(regular.length / 6)).map((gap) => empty.find((e) => e.x0 >= gap.x0 && e.x1 <= gap.x1) ?? gap);
  const beside = besideLabels(body.length > 1 ? bands.slice(1) : bands).filter((c) => !usual.some((g) => c.x1 > g.x0 && c.x0 < g.x1));
  const gaps = onlyColumns([...usual, ...beside].sort((a, b) => a.x0 - b.x0), regular).filter((gap) => !isBesideSign(regular, gap));
  // A line drawn in the white says where one column ends and the next begins.
  const drawn = dividers.map(({ x }) => ({ x0: x, x1: x }));
  const white = gaps.filter((g) => drawn.every(({ x0 }) => x0 < g.x0 || x0 > g.x1));
  const both = [...white.filter((g) => drawn.length === 0 || isBetweenCells(g, drawn, whole)), ...drawn].sort((a, b) => a.x0 - b.x0);
  const filled = new Set(bands.flat().flatMap((l) => l.words).map((w) => columnAt(middle(w), both)));
  return withoutSpanned(both.filter((_, i) => filled.has(i + 1) && (i > 0 || filled.has(0))), all);
}

/** What stands here and there between two drawn lines, and never side by side, is one column. A label can stand in the middle of two rows. */
function isBetweenCells({ x0, x1 }: Gap, drawn: readonly Gap[], [header = [], ...body]: readonly (readonly Line[])[]): boolean {
  const from = Math.max(-Infinity, ...drawn.filter((d) => d.x0 <= x0).map((d) => d.x0));
  const to = Math.min(Infinity, ...drawn.filter((d) => d.x0 >= x1).map((d) => d.x0));
  // Numbers can stand close, the names of columns are of several words.
  const printed = [...header.map((line) => ({ row: line.row, spans: phrasesOf(line) })), ...body.flat().map(({ row, words }) => ({ row, spans: words }))];
  const rowsIn = (left: number, right: number) => printed.filter(({ spans }) => spans.some((s) => s.x0 > left - 1 && s.x1 < right + 1)).map(({ row }) => row);
  const sides = [rowsIn(from, x0), rowsIn(x1, to)] as const;
  const isNear = (step: number, size: number) => step > 0 && step < size * 0.8;
  const isBeside = (row: Row, others: readonly Row[]) => others.includes(row)
    || (others.some((o) => isNear(o.baseline - row.baseline, row.size)) && others.some((o) => isNear(row.baseline - o.baseline, row.size)));
  return sides[0].some((row) => isBeside(row, sides[1])) || sides[1].some((row) => isBeside(row, sides[0]));
}

/** A cell across two columns stands between them, where the other rows have nothing. That makes no column. */
function withoutSpanned(gaps: readonly Gap[], lines: readonly Line[]): Gap[] {
  // Words that run across a gap say nothing about the columns beside it.
  const filled = lines.map((line) => new Set(phrasesOf(line).flatMap((p) => (columnAt(p.x0, gaps) === columnAt(p.x1, gaps) ? [columnAt(middle(p), gaps)] : []))));
  const between = gaps.findIndex((_, c) => {
    if (c === 0) return false;
    const [own, others] = [filled.filter((f) => f.has(c)), filled.filter((f) => !f.has(c))];
    return own.every((f) => !f.has(c - 1) && !f.has(c + 1)) && others.filter((f) => f.has(c - 1) && f.has(c + 1)).length > own.length;
  });
  if (between < 1) return [...gaps];
  return withoutSpanned([...gaps.slice(0, between - 1), { x0: gaps[between - 1]!.x0, x1: gaps[between]!.x1 }, ...gaps.slice(between + 1)], lines);
}

/** Where nothing at all is printed beside labels that stand in the middle of their rows. A label with a line to itself is the title of a group. */
function besideLabels(bands: readonly (readonly Line[])[]): Gap[] {
  const isNear = (line: Line, other: Line | undefined) => other !== undefined && Math.abs(other.row.baseline - line.row.baseline) < line.row.size * 0.8;
  const beside = bands.flatMap((band) => band.filter((line, i) => line.isRegular || isNear(line, band[i - 1]) || isNear(line, band[i + 1])));
  const words = beside.flatMap((l) => l.words);
  return onlyColumns(whiteIn(bands.flat(), 0).filter((gap) => words.some((w) => w.x1 <= gap.x0) && words.some((w) => w.x0 >= gap.x1)), beside);
}

/** Where no more than `most` lines have something printed. In a long table, a few cells can be too wide for their column. */
function whiteIn(lines: readonly Line[], most: number): Gap[] {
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
    const starting = lines.filter((l) => l.words.some((w) => Math.abs(w.x0 - gap.x1) < 1));
    const around = lines.flatMap(({ row, words }) => {
      // A word right through it speaks against a column, unless the next cell starts within, as in other lines.
      if (words.some((w) => w.x0 < gap.x0 && w.x1 > gap.x1 && (starting.length < 2 || startAt(w, gap) < 0))) return [false];
      const whites = words.flatMap((w, i) => {
        const before = words[i - 1];
        return before && w.x0 > gap.x0 && before.x1 < gap.x1 + 1 && middle(before) > from && middle(w) < to ? [w.x0 - before.x1] : [];
      });
      return whites.length > 0 ? [isWide(Math.max(...whites), row.size)] : [];
    });
    return around.length === 0 || areFigures(lines, gap) ? 1 : around.filter(Boolean).length / around.length;
  });
  const least = Math.min(1, ...shares);
  return least > 0.5 ? [...gaps] : onlyColumns(gaps.filter((_, i) => i !== shares.indexOf(least)), lines);
}

/** Figures with a white between them in several lines are never one cell, however close, but for groups of three: "12 345", powers of ten: "1.5 10⁹", and ranges: "1202 - 2011". */
function areFigures(lines: readonly Line[], gap: Gap): boolean {
  const pairs = lines.flatMap(({ row, words }) => words.flatMap((w, i) => {
    const before = words[i - 1];
    return before && before.x1 <= gap.x0 + 0.5 && w.x0 >= gap.x1 - 0.5 && !isRange(words.slice(Math.max(0, i - 2), i + 1), row.size) && !isRange(words.slice(i - 1, i + 2), row.size) ? [{ before: before.text, after: w.text, isWide: isWide(w.x0 - before.x1, row.size) }] : [];
  }));
  const close = pairs.filter((p) => !p.isWide);
  const areGroups = close.every(({ before, after }) => /^\d{1,3}$/.test(before) && /^\d{3}\b/.test(after));
  const arePowers = close.length > 2 && close.every(({ after }) => /^10\d{1,2}$/.test(after));
  return pairs.length > 2 && !areGroups && !arePowers && close.every(({ before, after }) => !before.endsWith(",") && isFigure(before) && isFigure(after));
}

/** Numbers and their errors in one cell can stand apart as well: "18.36 ±  1.25". */
function isBesideSign(lines: readonly Line[], gap: Gap): boolean {
  const pairs = lines.flatMap(({ words }) => words.flatMap((w, i) => (i > 0 && words[i - 1]!.x1 <= gap.x0 + 0.5 && w.x0 >= gap.x1 - 0.5 ? [isAroundSign(words[i - 1]!, w)] : [])));
  return pairs.length > 1 && pairs.every(Boolean);
}

const isAroundSign = (before: Word, after: Word) => before.text.endsWith("±") || after.text.startsWith("±");

/** Two numbers with a dash between them that stands as close to both as words do. */
function isRange(words: readonly Word[], size: number): boolean {
  const [from, dash, to] = words;
  return to !== undefined && /^[-–—]$/.test(dash!.text) && /\d$/.test(from!.text) && /^\d/.test(to.text) && !isWide(dash!.x0 - from!.x1, size) && !isWide(to.x0 - dash!.x1, size);
}

/** A number, also with its error as in "0.97(6)", or the dash where there is none. */
const isFigure = (text: string) => /^(?:[+\-−–—]?[\d.,]*\d(?:[-−±]\d[\d.]*)?(?:\([\d.]+\))*%?|[\-−–—])$/.test(text);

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
function fill({ row, words: printed }: Line, gaps: readonly Gap[], dividers: readonly Divider[]): Filled {
  const filled: Filled = Array.from({ length: gaps.length + 1 });
  // A line with few cells can have one across several columns.
  const words = phrasesOf({ row, words: printed }).length * 2 > gaps.length + 1 ? printed.flatMap((word) => cutAt(word, gaps)) : printed;
  const beside = dividers.filter((d) => d.pieces.some((p) => p.y0 < row.baseline && p.y1 > row.baseline - row.size * 0.5));
  const isParted = words.map((w, i) => i > 0 && beside.some(({ x }) => x > middle(words[i - 1]!) && x < middle(w)));
  const whites = words.map((w, i) => (i > 0 ? w.x0 - words[i - 1]!.x1 : Infinity));
  const spoken = phrasesOf({ row, words });
  const tight = tightGaps(spoken, words, gaps);
  const opens = (w: Word) => (/\d/.test(w.text) && isFigure(w.text) ? gaps : tight).some((gap) => startsAt(w, gap));
  const startsCell = whites.map((white, i) => (isWide(white, row.size) && !(i > 0 && isAroundSign(words[i - 1]!, words[i]!))) || isParted[i]! || opens(words[i]!));
  const phrases = startsCell.filter(Boolean).length;
  // As many cells as columns: each has its own, wherever it stands. Words set far apart in one column are none.
  const isEach = phrases === filled.length && new Set(words.map((word) => columnAt(middle(word), gaps))).size * 2 > phrases;
  const space = Math.min(row.size * 0.33, ...whites.filter((white) => white > row.size * 0.15)) * 1.3;
  // Where each column starts in this line: right where its other cells do, or after the widest white that touches the gap.
  const starts = gaps.map((gap) => {
    if (tight.includes(gap)) return gap.x1 - 0.6;
    const around = words.flatMap((w, i) => (i > 0 && w.x0 > gap.x0 && words[i - 1]!.x1 < gap.x1 + 1 ? [{ x: w.x0, white: whites[i]!, isExact: startsAt(w, gap) && isWide(whites[i]!, row.size) }] : []));
    // Centred over its column, the first cell of a header can start in the white before it.
    if (around.length === 0) return spoken.some((p) => p.x0 > gap.x0 && p.x0 < gap.x1 && middle(p) > gap.x1) ? gap.x0 : middle(gap);
    return (around.find((a) => a.isExact) ?? around.reduce((a, b) => (b.white > a.white ? b : a))).x;
  });
  let column = 0;
  let phrase = -1;
  words.forEach((word, i) => {
    if (startsCell[i]) phrase++;
    if (isEach) column = phrase;
    else if (word.isCut || isParted[i] || opens(word) || whites[i]! > space) column = Math.max(column, starts.filter((x) => word.x0 >= x).length);
    (filled[column] ??= []).push(word);
  });
  return filled;
}

/** The gaps that a tight header runs across, when one of its words starts exactly where each of these columns does. */
function tightGaps(phrases: readonly Span[], words: readonly Word[], gaps: readonly Gap[]): Gap[] {
  const crossed = gaps.filter((gap) => gap.x0 < gap.x1 && phrases.some((p) => p.x0 < gap.x0 && p.x1 > gap.x1));
  return crossed.length > 1 && crossed.every((gap) => words.some((w) => startsAt(w, gap))) ? crossed : [];
}

const startsAt = (word: Word, gap: Gap) => Math.abs(word.x0 - gap.x1) < 0.6;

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

/** The parts of a band between lines under some columns. A label in the middle can stand beside such a line. */
function piecesOf(band: readonly Filling[], isParted: IsParted): Filling[][] {
  const pieces: Filling[][] = [];
  for (const next of band) {
    const last = pieces.at(-1);
    if (last && !last.some(({ line }) => isParted(line.row, next.line.row))) last.push(next);
    else pieces.push([next]);
  }
  return pieces;
}

/** In a row of wrapped cells most columns have fewer lines than the longest, in several rows they have about the same. */
function isOneRow(band: readonly Filling[], widths: readonly number[]): boolean {
  const cells = band[0]!.filled.map((_, column) => band.flatMap((l) => (l.filled[column] ? [textIn(l.filled[column])] : [])));
  const counts = cells.map((c) => c.length);
  if (cells.some((c) => c.some((text, i) => i > 0 && isHyphenated(c[i - 1]!, text)))) return true;
  if (band.some((line, i) => i > 0 && startsAnew(line, band.slice(0, i), widths))) return false;
  // A number is short enough for one line, unless nearly all others have only that one.
  if (counts.filter((n) => n > 1).length * 4 > counts.length && cells.some((c) => c.length > 1 && c.filter(hasLetters).length * 4 < c.length)) return false;
  return counts.filter((n) => n === Math.max(...counts)).length * 2 <= counts.length;
}

/** Has something in each column, after a line that its words would have fit into, or after a label that has ended. */
function startsAnew({ filled }: Filling, before: readonly Filling[], widths: readonly number[]): boolean {
  const above = before[before.length - 1]!;
  if (filled.some((words) => !words)) return false;
  if (!above.filled[0]) return before.some((line) => line.filled[0]);
  return above.filled.every((words) => words) && widths.some((width, column) => {
    const [words, last] = [filled[column]!, above.filled[column]!];
    return last.length > 2 && Math.abs(last[0]!.x0 - words[0]!.x0) < 1 && hasRoom(last, words[0]!, above.line.row.size * 0.25, width);
  });
}

/** Those of "1.5E-07" and "5% to 7%" are parts of numbers. */
const hasLetters = (text: string) => /\p{L}/u.test(text.replace(/(?<=\d)[Ee](?=[+\-−]?\d)|(?<=\d%?) to (?=[+\-−]?\d)/g, ""));

/** In no column would two lines fit into one. */
function isFull(band: readonly Filling[], widths: readonly number[]): boolean {
  return widths.every((width, column) => {
    const lines = band.flatMap(({ line, filled }) => (filled[column] ? [{ words: filled[column], space: line.row.size * 0.25 }] : []));
    return lines.slice(1).every(({ words, space }, i) => !hasRoom(lines[i]!.words, { x0: words[0]!.x0, x1: words.at(-1)!.x1 }, space, width));
  });
}

/** Whether more words would fit on the line of the ones above. */
const hasRoom = (above: readonly Word[], { x0, x1 }: Span, space: number, width: number) => above.at(-1)!.x1 - above[0]!.x0 + space + x1 - x0 <= width;

/** A raised or lowered sign belongs to the word it touches, also where that one reaches into the next column. */
function attached({ line, filled }: Filling, last: Filling): Filling {
  if (Math.abs(line.row.baseline - last.line.row.baseline) >= last.line.row.size * 0.5) return { line, filled };
  const moved: Filled = filled.map(() => undefined);
  filled.forEach((words, column) => words?.forEach((word) => {
    const touched = last.filled.findIndex((others) => others?.some((other) => word.x0 > other.x0 && word.x0 < other.x1 + 1));
    (moved[touched < 0 ? column : touched] ??= []).push(word);
  }));
  return { line, filled: moved };
}

/** A word that is cut at the end of a line goes on in the next one. */
const isHyphenated = (above: string, below: string) => /\p{L}{2}-$/u.test(above) && /^\p{L}\p{Ll}/u.test(below);

/** A cell with more text than fits in its column goes on in the next printed line. */
function joinWrapped(lines: readonly Filling[], widths: readonly number[], { inHeader }: Parted, isHeader: boolean): Group[] {
  const groups: Group[] = [];
  // Where several rows begin with a cell in each column, a line without some of them can go on with all others.
  const beginFull = !isHeader && lines.filter(({ filled }) => filled.every(Boolean)).length > 2;
  for (const [i, next] of lines.entries()) {
    const group = groups[groups.length - 1];
    const isParted = isHeader && group !== undefined && inHeader(group.lines.at(-1)!.line.row, next.line.row);
    if (group && !isTitle(next, lines[i + 1]) && !isParted && goesOn(group, next, widths, isHeader, beginFull)) group.lines.push(attached(next, group.lines[group.lines.length - 1]!));
    else groups.push({ lines: [next] });
  }
  return groups;
}

/** A label alone is the title of the rows below it, when theirs are indented. */
function isTitle({ line, filled }: Filling, below: Filling | undefined): boolean {
  const indent = (below?.filled[0]?.[0]?.x0 ?? 0) - (filled[0]?.[0]?.x0 ?? Infinity);
  return indent > line.row.size * 0.5 && filled.slice(1).every((words) => words === undefined) && below!.filled.filter(Boolean).length > 1;
}

function goesOn(group: Group, { line, filled }: Filling, widths: readonly number[], isHeader: boolean, beginFull: boolean): boolean {
  const last = group.lines[group.lines.length - 1]!;
  const step = line.row.baseline - last.line.row.baseline;
  const size = Math.max(line.row.size, last.line.row.size);
  const own = filled.flatMap((words, column) => (words ? [{ words, isLabel: column === 0, above: group.lines.filter((l) => l.filled[column]).at(-1)?.filled[column], width: widths[column]! }] : []));
  // Raised or lowered signs, and a cell set between the lines of its neighbours.
  if (step < size * 0.5 || (step < size * 0.85 && own.every((c) => !c.above || areBeside(c.above, c.words)))) return true;
  if (step < size * 1.5 && own.some((c) => c.above && isHyphenated(textIn(c.above), textIn(c.words)))) return true;
  // A cell in the middle of two lines, which fill the same columns without it, has both beside it.
  const first = group.lines[0]!;
  const isSame = filled.every((words, column) => (words === undefined) === (first.filled[column] === undefined));
  const isInWords = isHeader && ![...group.lines.map((l) => l.line), line].some(({ row }) => /\d/.test(withoutBrackets(row.text)));
  if (isInWords && group.lines.length === 2 && step < size * 0.85 && last.line.row.baseline - first.line.row.baseline < size * 0.85 && isSame) return true;
  // Sentences that go on in small letters, in however many columns.
  if (step < size * 1.5 && own.every(({ words, above }) => above !== undefined && above.length > 2 && !/[.:;!?]$/.test(textIn(above)) && /^\p{Ll}{2}/u.test(textIn(words)))) return true;
  // Names of two lines stand beside one of a single line.
  const areNames = isHeader && widths.length > 2 && group.lines.length === 1 && own.length < last.filled.filter(Boolean).length;
  if (areNames && step < size * 1.35 && own.every(({ words, above }) => above !== undefined && [above, words].every((part) => /\p{L}{3}/u.test(textIn(part))))) return true;
  const all = group.lines.reduce((n, l) => Math.max(n, l.filled.filter(Boolean).length), 0);
  if (own.length * 2 > widths.length && widths.length > 2) {
    // Most cells go on at once only where each of them was full, and some of them of several words. One that begins like the one above is another.
    return beginFull && step < size * 1.5 && own.length < all && own.some(({ above }) => above !== undefined && above.length > 2)
      && own.filter(({ words }) => /\p{L}{2}/u.test(textIn(words))).length * 2 > own.length
      && own.every(({ words, above, width }) => above !== undefined && above[0]!.text !== words[0]!.text && !hasRoom(above, words[0]!, size * 0.25, width));
  }
  return step < size * 1.5 && own.length < all && own.every(({ words, above, width, isLabel }) => {
    const text = textIn(words);
    // A sentence or a list beside its label is not over yet.
    const isOpen = above !== undefined && (/\p{L}{3}\)?,$/u.test(textIn(above)) || /^[(\[]?\p{Ll}{2,}(?![\p{L}\p{N}_(])/u.test(text) || (!isLabel && widths.length === 2 && above.length > 3));
    return above !== undefined && /\p{L}{2}|^[(\[]/u.test(text) && (isOpen || !hasRoom(above, words[0]!, size * 0.25, width));
  });
}

/** What is said of a name in brackets, as in "Process heat (21.6%)", is no name. */
const withoutBrackets = (text: string) => text.replace(/\([^()]*\)|\[[^[\]]*\]/g, "");

const textIn = (words: readonly Word[]) => words.map((w) => w.text).join(" ");

/** Whether two parts of a cell have their own room each, such as a sign and a fraction next to it. */
const areBeside = (a: readonly Word[], b: readonly Word[]) => a[a.length - 1]!.x1 <= b[0]!.x0 + 0.5 || b[b.length - 1]!.x1 <= a[0]!.x0 + 0.5;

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
