import { opensTableCaption } from "../caption.ts";
import type { Cell } from "./cells.ts";
import type { Box, PdfGraphic } from "./engine.ts";
import { splitRow, type Row } from "./layout.ts";
import { mostCommon } from "./statistics.ts";
import { readGrid, type Parted, type Divider, type Grid } from "./table-grid.ts";

export interface Table extends Grid {
  /** Everything printed in it, from the top. */
  printed: readonly Row[];
  /** Tables that stand to the right of it, in the same rows. */
  beside?: readonly Grid[];
  /** Text above or below the shorter ones of these, in rows that the longest one goes on in. */
  texts?: readonly (readonly Row[])[];
}

interface Rule { x0: number; x1: number; y0: number; y1: number; isDouble?: boolean }

/** Rows that may be a table: in bands between ruled lines, with the first of these lines. */
interface Part {
  bands: readonly Row[][];
  top: Rule;
  /** The share of rows that may stand as close to the one above as only signs in a formula do. */
  mostTight: number;
  /** Has lines within as well, which a frame around a chart has not. */
  isLined: boolean;
}

/** The tables of a column, found by the ruled lines above, in and below them. `isFree` says which rows may be in one. */
export function findTables(rows: readonly Row[], graphics: readonly PdfGraphic[], width: number, isFree: (row: Row) => boolean): Table[] {
  const shapes = graphics.filter((g) => g.kind !== "image").map((g) => g.box);
  const rules = rulesOf(shapes, width);
  const groups = alignedRules(rules, width);
  const sets = sideBySide(groups);
  const alone = groups.filter((group) => !sets.flat().includes(group) && hasTextBeside(group, rows.filter(isFree), rules)).map((group) => [group]);
  const beside = [...sets, ...alone].flatMap((sides) => readSides(sides, rows.filter(isFree), shapes, width));
  const taken = new Set(beside.flatMap((table) => table.printed));
  return apart([...beside, ...stackedTables(rows, shapes, width, (row) => isFree(row) && !taken.has(row))]);
}

/** A row stands in one table only: of two that share some, the longer one is right. */
function apart(tables: readonly Table[]): Table[] {
  const taken = new Set<Row>();
  return [...tables].sort((a, b) => b.printed.length - a.printed.length).filter(({ printed }) => {
    const isFree = !printed.some((row) => taken.has(row));
    if (isFree) for (const row of printed) taken.add(row);
    return isFree;
  });
}

/** The cells that begin after the end of a table's lines. */
const cellsAfter = ({ x1 }: Rule, row: Row) => row.cells.filter(({ box }) => box.x0 > x1 + row.size);

/** Whether text goes on beside a table, in the same rows and after the end of all lines. */
function hasTextBeside(group: readonly Rule[], rows: readonly Row[], rules: readonly Rule[]): boolean {
  const [top, bottom] = [group[0]!, group[group.length - 1]!];
  const printed = rows.filter((row) => row.baseline > top.y0 && row.baseline < bottom.y1);
  const isText = (row: Row) => cellsAfter(top, row).length === 1 && (cellsAfter(top, row)[0]!.text.match(/\p{L}{2,}/gu)?.length ?? 0) > 2;
  return printed.filter(isText).length * 2 > printed.length && !rules.some((rule) => rule.x1 > top.x1 + 3 && rule.y1 > top.y0 - 1 && rule.y0 < bottom.y1 + 1);
}

/** Groups of lines that stand next to each other, from the left, with no line across them. */
function sideBySide(groups: readonly Rule[][]): Rule[][][] {
  const reach = (group: readonly Rule[]) => ({ x0: group[0]!.x0, x1: group[0]!.x1, y0: group[0]!.y0, y1: group[group.length - 1]!.y1 });
  const sets: Rule[][][] = [];
  for (const group of [...groups].sort((a, b) => a[0]!.x0 - b[0]!.x0)) {
    const own = reach(group);
    const isNext = (other: readonly Rule[]) => {
      const { x1, y0, y1 } = reach(other);
      return x1 < own.x0 && Math.min(y1, own.y1) - Math.max(y0, own.y0) > Math.max(y1 - y0, own.y1 - own.y0) * 0.5;
    };
    const set = sets.find((others) => isNext(others[others.length - 1]!));
    if (set) set.push(group);
    else sets.push([group]);
  }
  return sets.filter((set) => set.length > 1 && !groups.some((group) => !set.includes(group) && set.every((side) => {
    const [all, one] = [reach(group), reach(side)];
    return all.x0 < one.x0 + 3 && all.x1 > one.x1 - 3 && all.y0 < one.y1 && all.y1 > one.y0;
  })));
}

/** The tables between lines that stand next to each other, as the ones at the left with the others beside them, or one with text beside it. */
function readSides(sides: readonly Rule[][], rows: readonly Row[], shapes: readonly Box[], width: number): Table[] {
  const [top, bottom] = [Math.min(...sides.map((s) => s[0]!.y0)), Math.max(...sides.map((s) => s[s.length - 1]!.y1))];
  const printed = rows.filter((row) => row.baseline > top && row.baseline < bottom);
  let rest: readonly Row[] = printed;
  const stacks = sides.map(([line], i) => {
    const end = sides[i + 1] ? (line!.x1 + sides[i + 1]![0]!.x0) / 2 : Math.min(...rest.flatMap((row) => cellsAfter(line!, row)).map(({ box }) => box.x0));
    const parts = rest.map((row) => splitRow(row, end) ?? (row.x0 < end ? [row, undefined] : [undefined, row]));
    rest = parts.flatMap(([, right]) => right ?? []);
    const own = parts.flatMap(([left]) => left ?? []);
    return { own, tables: stackedTables(own, shapes.filter((b) => b.x0 > line!.x0 - 4 && b.x1 < line!.x1 + 4), width, () => true) };
  });
  // Each side has as many, or they are no tables that stand in rows.
  if (stacks.some(({ tables }) => tables.length !== stacks[0]!.tables.length)) return [];
  return stacks[0]!.tables.map((first, i) => {
    const beside = stacks.slice(1).map(({ tables }) => tables[i]!);
    const lines = [first, ...beside].flatMap((table) => table.printed.map((row) => row.baseline));
    const isAmong = (row: Row) => row.baseline >= Math.min(...lines) - 1 && row.baseline <= Math.max(...lines) + 1;
    const texts = stacks.map(({ own, tables }) => own.filter((row) => isAmong(row) && !tables.some((table) => table.printed.includes(row))));
    return { ...first, beside, texts: [...texts, rest.filter(isAmong)].filter((text) => text.length > 0), printed: printed.filter(isAmong) };
  });
}

/** Tables below each other. */
function stackedTables(rows: readonly Row[], shapes: readonly Box[], width: number, isFree: (row: Row) => boolean): Table[] {
  const rules = rulesOf(shapes, width);
  const framed = alignedRules(rules, width).flatMap((group) => {
    const bands = group.slice(1).map((rule, n) => rows.filter((row) => isFree(row) && row.baseline > group[n]!.y0 && row.baseline < rule.y1));
    const mostTight = (part: readonly Row[][]) => {
      if (group.length === 2 || isDouble(group)) return 0.35;
      return isNarrow(group[0]!, width) && dividersOf(shapes, group[0]!, part.flat()).length === 0 ? 0 : 1;
    };
    return split(bands, group, shapes).map((part): Part => ({ bands: part, top: group[0]!, mostTight: mostTight(part), isLined: group.length > 2 }));
  });
  const read = framed.map((part) => ({ part, table: readPart(part, shapes) }));
  const between = new Set(read.flatMap(({ table }) => table?.printed ?? []));
  const isOutside = (row: Row) => isFree(row) && !between.has(row);
  const tables = read.flatMap(({ part, table }) => {
    const header = table && headerAbove(rows, table, part.top, isOutside);
    const more = table ? rowsBelow(rows, table, part.top, isOutside) : [];
    const bands = [...(header ? [header] : []), ...part.bands, ...(more.length > 0 ? [more] : [])];
    if (bands.length === part.bands.length) return table ?? [];
    // Below its header, which is above the first line, the next table can begin with the same one.
    const whole = atRepeatedHeader(bands).flatMap((own) => readPart({ ...part, bands: own }, shapes) ?? []);
    return whole.length > 0 ? whole : table ?? [];
  });
  const taken = new Set(tables.flatMap((table) => table.printed));
  for (const rule of rules) {
    const bands = aroundRule(rows, rule, rules, (row) => isFree(row) && !taken.has(row));
    if (!bands || isDrawing(marksIn(shapes, bands.flat(), bands[0]![0]!.size * 2), bands.flat())) continue;
    // Above regular rows, signs in the header can be raised or lowered.
    const isRegular = bands[1]!.length > 2 && !isFormula(bands[1]!, 0) && bands[1]!.every((row) => row.cells.length === bands[1]![0]!.cells.length);
    // No formula stands below several names in words.
    const isNamed = bands[0]!.some((row) => row.cells.length > 2 && row.cells.every((cell) => /\p{L}{3}/u.test(cell.text)));
    const mostTight = isRegular || isNamed ? 1 : 0;
    const table = readPart({ bands, top: rule, mostTight, isLined: false }, shapes);
    if (!table || table.printed.some((row) => neighbours(rows, row).some((other) => taken.has(other)))) continue;
    tables.push(table);
    for (const row of table.printed) taken.add(row);
  }
  return tables;
}

function readPart({ bands, top, mostTight, isLined }: Part, shapes: readonly Box[]): Table | undefined {
  const printed = bands.flat();
  const marks = marksIn(shapes, printed);
  if (isAlgorithm(printed) || (isDrawing(marks, printed) && !(isLined && areDashes(marks))) || isFormula(printed, mostTight)) return undefined;
  const dividers = dividersOf(shapes, top, printed);
  const grid = readGrid(bands, dividers, partedBy(shapes, [top.x0, ...dividers.map(({ x }) => x), top.x1]));
  return grid && grid.rows.length > 1 && !isScattered(grid) ? { ...grid, printed } : undefined;
}

/** Lines below some columns of a table, whose columns have borders drawn at `borders`, or none but at its edges. */
function partedBy(shapes: readonly Box[], borders: readonly number[]): Parted {
  // Longer than the line of a fraction or the bar over a sign.
  const between = (above: Row, below: Row) => shapes.filter((b) => b.y1 - b.y0 < 2 && b.x1 - b.x0 > above.size * 2.5 && b.y0 > above.baseline && b.y1 < below.baseline - below.size * 0.5);
  const isBorder = (x: number) => borders.some((border) => Math.abs(x - border) < 2);
  return {
    inHeader: (above, below) => between(above, below).length > 0,
    inBody: (above, below) => borders.length > 2 && between(above, below).some((b) => isBorder(b.x0) && isBorder(b.x1)),
  };
}

/** The labels around a chart stand in many columns, and most of these are empty in each row. */
function isScattered({ rows, columns }: Grid): boolean {
  const filled = rows.flat().filter((cell) => cell.length > 0).length;
  return filled < rows.length * columns * 0.4;
}

/** The rows directly above and below. */
function neighbours(rows: readonly Row[], row: Row): Row[] {
  const at = rows.indexOf(row);
  return [rows[at - 1], rows[at + 1]].filter((other) => other !== undefined && Math.abs(other.baseline - row.baseline) < row.size * 2) as Row[];
}

/** A program in words is set between lines as well. */
function isAlgorithm(printed: readonly Row[]): boolean {
  const title = printed[0]!;
  return /^(?:algorithm|procedure|listing)\s+\d/i.test(title.text)
    || (title.cells.length === 1 && /^(?:algorithm|procedure)\b/i.test(title.text) && printed.some((row) => /^(?:input|output|require|ensure|data|result)s?\s*:/i.test(row.text)));
}

/** The rows of a table whose only line is the one below its header. */
function aroundRule(rows: readonly Row[], rule: Rule, rules: readonly Rule[], isFree: (row: Row) => boolean): Row[][] | undefined {
  // Groups of rows can stand further apart than lines of text.
  const fits = (row: Row | undefined, near: number): row is Row =>
    row !== undefined && isFree(row) && row.x0 > rule.x0 - 4 && row.x1 < rule.x1 + 4 && Math.abs(row.baseline - near) < row.size * (row.cells.length > 2 ? 2.6 : 2);
  const next = rows.findIndex((row) => row.baseline > rule.y1);
  const isIndex = (row: Row) => neighbours(rows, row).some((other) => row.size < other.size * 0.85 && Math.abs(other.baseline - row.baseline) < other.size * 0.8);
  // A cell in the middle of two lines.
  const isMiddle = (row: Row) => row.cells.length === 1 && neighbours(rows, row).some((other) => isBeside(row, other));
  // The words of a header between two lines can stand close to each other.
  const isFramed = (row: Row | undefined) => row !== undefined && rules.some((other) => Math.abs(other.x0 - rule.x0) < 1 && Math.abs(other.x1 - rule.x1) < 1 && other.y1 < row.baseline && other.y1 > row.top - row.size);
  const [above, below]: [Row[], Row[]] = [[], []];
  for (let i = next - 1; next > 0 && fits(rows[i], above[0]?.baseline ?? rule.y0) && (rows[i]!.cells.length > 1 || isIndex(rows[i]!) || isFramed(rows[i])); i--) above.unshift(rows[i]!);
  for (let i = next; next >= 0 && fits(rows[i], below.at(-1)?.baseline ?? rule.y1) && (rows[i]!.cells.length > 1 || isMiddle(rows[i]!) || isWrapped(rows[i]!, below)); i++) below.push(rows[i]!);
  return (above.some((row) => row.cells.length > 1) || (isFramed(above[0]) && below.length > 2)) && above.length > 0 && below.length > 0 ? [above, below] : undefined;
}

/** Goes on with a cell of the row above, but not with the first one. */
function isWrapped(row: Row, before: readonly Row[]): boolean {
  const last = before.filter((other) => other.cells.length > 1).at(-1);
  return last !== undefined && row.baseline - before[before.length - 1]!.baseline < row.size * 1.3 && last.cells.slice(1).some((cell) => Math.abs(cell.box.x0 - row.x0) < 1);
}

const isDouble = (group: readonly Rule[]) => group.every((rule) => rule.isDouble);

/** How far below the one above, as a multiple of its size, a row can be that belongs to it, with a line between them. */
const FARTHEST = 3.2;

const isNarrow = ({ x0, x1 }: Rule, width: number) => x1 - x0 < width * 0.4;

/** The lines of fractions are ruled as well. Above and below them, more signs than a share stand closer than lines of text do. */
function isFormula(printed: readonly Row[], share: number): boolean {
  const tight = printed.filter((row, i) => i > 0 && row.baseline - printed[i - 1]!.baseline < Math.max(row.size, printed[i - 1]!.size) * 0.8);
  return tight.length > printed.length * share;
}

/** Small shapes among the rows of a table, or as close to them as said. */
function marksIn(shapes: readonly Box[], printed: readonly Row[], close = 0): Box[] {
  const [first, last] = [printed[0]!, printed[printed.length - 1]!];
  return shapes.filter((b) => {
    const [width, height] = [b.x1 - b.x0, b.y1 - b.y0];
    return b.y0 > first.top - close && b.y1 < last.bottom + close && width < first.size * 0.8 && height < first.size * 0.6;
  });
}

/** Nothing but the dashes of lines: many marks side by side. */
const areDashes = (marks: readonly Box[]) => marks.every((mark) =>
  marks.filter((other) => Math.abs(other.y0 - mark.y0) < 0.1).length >= 20);

/** In a chart, more is drawn among the words than lines and backgrounds. */
const isDrawing = (marks: readonly Box[], printed: readonly Row[]) => marks.length > printed.length * 2;

const rulesOf = (shapes: readonly Box[], width: number): Rule[] => shapes.filter((b) => b.y1 - b.y0 < 4 && b.x1 - b.x0 > width * 0.1).sort((a, b) => a.y0 - b.y0);

/**
 * Groups of horizontal lines with the same ends. A double line counts once. Two short lines
 * can be anything, such as fractions in two formulas; three, or two double ones, are a narrow table.
 */
function alignedRules(rules: readonly Rule[], width: number): Rule[][] {
  const groups: Rule[][] = [];
  for (const rule of rules) {
    const group = groups.find((g) => Math.abs(g[0]!.x0 - rule.x0) < 3 && Math.abs(g[0]!.x1 - rule.x1) < 3);
    const last = group?.[group.length - 1];
    if (!group) groups.push([{ ...rule }]);
    else if (rule.y0 - last!.y1 < 4) Object.assign(last!, { y1: rule.y1, isDouble: true });
    else group.push({ ...rule });
  }
  return groups.filter((g) => g.length > (isNarrow(g[0]!, width) && !isDouble(g) ? 2 : 1) && !groups.some((other) => isUnder(g, other)));
}

/** Single lines under some columns of a table, such as in the headers of several ones, with lines of its full width between them. */
function isUnder(part: readonly Rule[], whole: readonly Rule[]): boolean {
  const [{ x0, x1, y0 }, { y1 }] = [part[0]!, part[part.length - 1]!];
  return part !== whole && !isDouble(part) && whole[0]!.x0 < x0 + 3 && whole[0]!.x1 > x1 - 3 && whole.filter((rule) => rule.y0 > y0 && rule.y1 < y1).length > 1;
}

/** Many rows have cells side by side, or the header has and most rows stand beside one another, as a cell in the middle of two lines does. */
function hasCells(rows: readonly Row[]): boolean {
  const inCells = rows.filter((row) => row.cells.length > 1);
  const beside = rows.filter((row, i) => row.cells.length === 1 && [rows[i - 1], rows[i + 1]].some((other) => other && isBeside(row, other)));
  return inCells.length >= rows.length * 0.35 || (inCells[0] === rows[0] && inCells.length + beside.length > rows.length * 0.7);
}

const isBeside = (a: Row, b: Row) => Math.abs(a.baseline - b.baseline) < Math.max(a.size, b.size) * 0.8 && (a.x1 < b.x0 || b.x1 < a.x0);

/**
 * Two tables can have lines of the same width, and so can the line under a running head:
 * running text or a caption between two lines is not in a table, and neither is what stands far from them.
 */
function split(bands: readonly Row[][], rules: readonly Rule[], shapes: readonly Box[]): Row[][][] {
  const parts: Row[][][] = [[]];
  const width = rules[0]!.x1 - rules[0]!.x0;
  const rows = bands.flat();
  const isText = (row: Row) => row.cells.length === 1 && row.x1 - row.x0 > width * 0.8;
  // What says how to use the table below it is larger than both.
  const usual = mostCommon(rows, (row) => row.size) ?? 0;
  const isSentence = (band: readonly Row[]) => band.every((row) => row.cells.length === 1 && row.size > usual * 1.15) && /\p{L}{2}[.:]$/u.test(band.at(-1)!.text.trim());
  const isLoose = (row: Row, before: number, size: number) => row.baseline - before > size * FARTHEST;
  // Lines between the columns say as much as cells do, below a header in words. In a chart there are numbers.
  const isParted = (part: readonly Row[][]) => part.length > 1 && part[0]!.some((row) => row.cells.length > 1 && /\p{L}{3}/u.test(row.text)) && dividersOf(shapes, rules[0]!, part.flat()).length > 0;
  bands.forEach((band, i) => {
    // Two lines with only a little white between them part the halves of one table.
    if (band.length === 0 && rules[i + 1]!.y0 - rules[i]!.y1 < (rows[0]?.size ?? 0) * 1.5) return;
    const isPart = band.length > 0 && band.filter(isText).length < 2 && !isSentence(band) && !band.some((row) => opensTableCaption(row.text))
      && !band.some((row, n) => isLoose(row, band[n - 1]?.baseline ?? rules[i]!.y1, Math.max(...band.map((r) => r.size))))
      && rules[i + 1]!.y0 - band[band.length - 1]!.baseline < band[0]!.size * 2;
    if (isPart) parts[parts.length - 1]!.push(band);
    else parts.push([]);
  });
  return parts.flatMap(atRepeatedHeader).filter((part) => part.length > 0 && (hasCells(part.flat()) || isParted(part)));
}

/** The corner of a table can have a name of its own. */
const isSame = (row: Row, header: Row) => row.cells.length === header.cells.length && row.cells.slice(1).every((cell, i) => cell.text.trim() === header.cells[i + 1]!.text.trim());

/** The names of columns are different ones, or the same few words for each group of them. */
function areNames(texts: readonly string[]): boolean {
  const different = new Set(texts).size;
  return texts.slice(1).every((text) => /\p{L}/u.test(text)) && (different === texts.length || (different > 2 && texts.every((text) => /\p{L}{3}/u.test(text))));
}

/** Where the header is printed again, another table begins. A title on a line of its own can stand above it. */
function atRepeatedHeader(part: Row[][]): Row[][][] {
  const columns = Math.max(0, ...part.flat().map((row) => row.cells.length));
  // It names each column, where a line for some of them can stand in the middle as well.
  const header = part[0]?.find((row) => row.cells.length > 2 && row.cells.length >= columns - 1 && areNames(row.cells.map((cell) => cell.text.trim())));
  const again = header ? part.findIndex((band, i) => i > 1 && band.some((row) => isSame(row, header))) : -1;
  if (again < 0) return [part];
  const isTitle = (band: readonly Row[]) => band.length === 1 && band[0]!.cells.length === 1;
  return [part.slice(0, isTitle(part[again - 1]!) ? again - 1 : again), ...atRepeatedHeader(part.slice(again))];
}

/** The lines drawn between columns, in one piece or one piece for each row. */
function dividersOf(shapes: readonly Box[], top: Rule, printed: readonly Row[]): Divider[] {
  const [y0, y1] = [printed[0]!.top, printed[printed.length - 1]!.bottom];
  const drawn: { x: number; pieces: Box[] }[] = [];
  for (const box of shapes) {
    if (box.x1 - box.x0 > 4 || box.y1 - box.y0 < 4 || box.y1 < y0 || box.y0 > y1 || box.x0 < top.x0 + 4 || box.x1 > top.x1 - 4) continue;
    const same = drawn.find(({ x }) => Math.abs(x - box.x0) < 2);
    if (same) same.pieces.push(box);
    else drawn.push({ x: box.x0, pieces: [box] });
  }
  const height = (pieces: readonly Box[]) => pieces.reduce((sum, p) => sum + Math.min(p.y1, y1) - Math.max(p.y0, y0), 0);
  return drawn.filter(({ pieces }) => height(pieces) > (y1 - y0) * 0.35);
}

/** Each cell starts where one of the table does. */
const isAligned = (row: Row, printed: readonly Row[]) => row.cells.every(({ box }) => printed.some((other) => other.cells.some((cell) => Math.abs(cell.box.x0 - box.x0) < 1)));

/** A header can stand above the first line: in bold, or with a few cells that each stand over a column. The first column often has none. */
function headerAbove(rows: readonly Row[], { printed, columns }: Table, { x0, x1 }: Rule, isFree: (row: Row) => boolean): Row[] | undefined {
  const header: Row[] = [];
  let next = printed[0]!;
  let row = rows[rows.indexOf(next) - 1];
  while (row && isFree(row) && !endsCaption(rows, row) && next.baseline - row.baseline < row.size * (header.length > 0 ? 1.5 : FARTHEST) && row.x0 > x0 - 4 && row.x1 < x1 + 4) {
    header.unshift(row);
    next = row;
    row = rows[rows.indexOf(next) - 1];
  }
  const isFull = (own: Row) => (own.bold ? own.cells.length === columns : own.cells.length >= columns - 1 && (own.cells.length > 2 || (own.cells.length === columns && isAligned(own, printed))));
  const isHeader = (own: Row) => isFull(own) || namesColumns(own, printed);
  return header.length < 4 && header.some(isHeader) && !(row && isFree(row) && next.baseline - row.baseline < next.size * 1.5 && !endsCaption(rows, row)) ? header : undefined;
}

/** The names of more than half of the columns, each over one of its own in most rows. The columns at the left can have none. */
function namesColumns({ cells: names }: Row, printed: readonly Row[]): boolean {
  const over = (one: Cell, others: readonly Cell[]) => others.filter((other) => one.box.x0 < other.box.x1 && one.box.x1 > other.box.x0).length;
  const isNamed = ({ cells }: Row) => names.length * 2 > cells.length && names.every((name) => over(name, cells) === 1) && cells.every((cell) => over(cell, names) < 2);
  return names.length > 2 && printed.filter(isNamed).length * 2 > printed.length;
}

/** Whether a row is the last one of a table's caption, which can be as large as the text. */
export function endsCaption(rows: readonly Row[], last: Row): boolean {
  let row: Row | undefined = last;
  for (let lines = 0; row && lines < 5; lines++) {
    if (opensTableCaption(row.text)) return true;
    const above: Row | undefined = rows[rows.indexOf(row) - 1];
    row = above && row.cells.length === 1 && row.baseline - above.baseline < row.size * 1.5 ? above : undefined;
  }
  return false;
}

/** Rows below the last line, where none is drawn at the foot of the table. */
function rowsBelow(rows: readonly Row[], { printed, columns }: Table, { x1 }: Rule, isFree: (row: Row) => boolean): Row[] {
  const x0 = Math.min(...printed.map((row) => row.x0));
  const more: Row[] = [];
  let last = printed[printed.length - 1]!;
  for (const row of rows.slice(rows.indexOf(last) + 1)) {
    const isFull = row.cells.length > 2 ? row.cells.length >= columns - 2 : row.cells.length === columns && isAligned(row, printed);
    if (!isFree(row) || !isFull || Math.abs(row.x0 - x0) >= 1 || row.x1 >= x1 + 4 || row.baseline - last.baseline >= row.size * 1.8) break;
    more.push(row);
    last = row;
  }
  return more;
}
