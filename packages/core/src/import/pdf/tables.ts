import type { Box, PdfGraphic } from "./engine.ts";
import { LEADER } from "./contents.ts";
import type { Row } from "./layout.ts";
import { readGrid, type Grid } from "./table-grid.ts";

export interface Table extends Grid {
  /** Everything printed in it, from the top. */
  printed: readonly Row[];
}

interface Rule { x0: number; x1: number; y0: number; y1: number }

/** The tables of a column, found by the ruled lines above, in and below them. `isFree` says which rows may be in one. */
export function findTables(rows: readonly Row[], graphics: readonly PdfGraphic[], width: number, isFree: (row: Row) => boolean): Table[] {
  const shapes = graphics.filter((g) => g.kind !== "image").map((g) => g.box);
  const tables: Table[] = [];
  for (const group of alignedRules(shapes, width)) {
    const bands = group.slice(1).map((rule, n) => rows.filter((row) => isFree(row) && row.baseline > group[n]!.y0 && row.baseline < rule.y1));
    for (const part of split(bands, group)) {
      const printed = part.flat();
      const dividers = dividersOf(shapes, group[0]!, printed);
      const grid = readGrid(part, dividers);
      if (!grid || ALGORITHM.test(printed[0]!.text) || isDrawing(shapes, printed) || (group.length === 2 && isFormula(printed)) || printed.filter((row) => LEADER.test(row.text)).length * 3 > printed.length) continue;
      const header = headerAbove(rows, printed[0]!, grid.columns, isFree);
      tables.push(header ? { ...readGrid([[header], ...part], dividers)!, printed: [header, ...printed] } : { ...grid, printed });
    }
  }
  return tables;
}

/** A program in words is set between lines as well. */
const ALGORITHM = /^(?:algorithm|procedure|listing)\s+\d/i;

/** The lines of fractions are ruled as well. Above and below them, signs stand closer than lines of text do. */
function isFormula(printed: readonly Row[]): boolean {
  const tight = printed.filter((row, i) => i > 0 && row.baseline - printed[i - 1]!.baseline < Math.max(row.size, printed[i - 1]!.size) * 0.8);
  return tight.length > printed.length * 0.35;
}

/** Whether more is drawn among the rows than lines and backgrounds, as in a chart. */
function isDrawing(shapes: readonly Box[], printed: readonly Row[]): boolean {
  const [first, last] = [printed[0]!, printed[printed.length - 1]!];
  const marks = shapes.filter((b) => {
    const [width, height] = [b.x1 - b.x0, b.y1 - b.y0];
    return b.y0 > first.top && b.y1 < last.bottom && width < first.size * 0.8 && height < first.size * 0.6;
  });
  return marks.length > printed.length * 2;
}

/** Groups of horizontal lines with the same ends. A double line counts once. */
function alignedRules(shapes: readonly Box[], width: number): Rule[][] {
  const rules = shapes.filter((b) => b.y1 - b.y0 < 4 && b.x1 - b.x0 > width * 0.4).sort((a, b) => a.y0 - b.y0);
  const groups: Rule[][] = [];
  for (const rule of rules) {
    const group = groups.find((g) => Math.abs(g[0]!.x0 - rule.x0) < 3 && Math.abs(g[0]!.x1 - rule.x1) < 3);
    const last = group?.[group.length - 1];
    if (!group) groups.push([{ ...rule }]);
    else if (rule.y0 - last!.y1 < 4) last!.y1 = rule.y1;
    else group.push({ ...rule });
  }
  return groups.filter((g) => g.length > 1);
}

const hasCells = (rows: readonly Row[], share: number) => rows.filter((row) => row.cells.length > 1).length >= rows.length * share;

/**
 * Two tables can have lines of the same width, and so can the line under a running head:
 * running text between two lines is not in a table, and neither is what stands far from them.
 */
function split(bands: readonly Row[][], rules: readonly Rule[]): Row[][][] {
  const parts: Row[][][] = [[]];
  const width = rules[0]!.x1 - rules[0]!.x0;
  const isText = (row: Row) => row.cells.length === 1 && row.x1 - row.x0 > width * 0.8;
  const isLoose = (row: Row, before: number) => row.baseline - before > row.size * 3.2;
  bands.forEach((band, i) => {
    const isPart = band.length > 0 && band.filter(isText).length < 2
      && !band.some((row, n) => isLoose(row, band[n - 1]?.baseline ?? rules[i]!.y1))
      && rules[i + 1]!.y0 - band[band.length - 1]!.baseline < band[0]!.size * 2;
    if (isPart) parts[parts.length - 1]!.push(band);
    else parts.push([]);
  });
  return parts.filter((part) => part.length > 0 && hasCells(part.flat(), 0.35));
}

/** Where lines are drawn between columns, in one piece or one piece for each row. */
function dividersOf(shapes: readonly Box[], top: Rule, printed: readonly Row[]): number[] {
  const [y0, y1] = [printed[0]!.top, printed[printed.length - 1]!.bottom];
  const drawn = new Map<number, number>();
  for (const box of shapes) {
    if (box.x1 - box.x0 > 4 || box.y1 - box.y0 < 4 || box.y1 < y0 || box.y0 > y1 || box.x0 < top.x0 + 4 || box.x1 > top.x1 - 4) continue;
    const at = [...drawn.keys()].find((x) => Math.abs(x - box.x0) < 2) ?? box.x0;
    drawn.set(at, (drawn.get(at) ?? 0) + Math.min(box.y1, y1) - Math.max(box.y0, y0));
  }
  return [...drawn].filter(([, height]) => height > (y1 - y0) * 0.5).map(([x]) => x);
}

/** A header can stand above the first line. */
function headerAbove(rows: readonly Row[], first: Row, columns: number, isFree: (row: Row) => boolean): Row | undefined {
  const row = rows[rows.indexOf(first) - 1];
  const before = rows[rows.indexOf(first) - 2];
  if (!row || !isFree(row) || !row.bold || row.cells.length !== columns || first.baseline - row.baseline > row.size * 3) return undefined;
  return before && row.baseline - before.baseline < row.size * 1.5 ? undefined : row;
}
