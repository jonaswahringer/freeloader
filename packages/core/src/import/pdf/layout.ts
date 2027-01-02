import { entryOf, splitCell, toCells, type Cell, type Entry } from "./cells.ts";
import type { Box, PdfGraphic, PdfLine, PdfPage, PdfRun } from "./engine.ts";
import { findFurniture } from "./furniture.ts";
import { joinOverprints, restoreLetters } from "./glyphs.ts";
import { withoutLineNumbers } from "./line-numbers.ts";
import { joinOffcuts } from "./offcuts.ts";
import { drawnUnderscores } from "./underscores.ts";
import { findGutters, splitPage, type Region } from "./regions.ts";
import { mostCommon, mostCommonNear } from "./statistics.ts";
import { joinPieces } from "./strokes.ts";
import { splitAtFigures } from "./wraps.ts";

/** Everything printed on one baseline of one column. */
export interface Row {
  page: number;
  column: number;
  cells: Cell[];
  text: string;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  baseline: number;
  /** Size of most of its characters. */
  size: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  /** Width of the first word, or of its first part when it may be hyphenated. */
  firstWord: number;
  /** Set beside a drop cap, so its left edge and its length say nothing. */
  besideDropCap: boolean;
}

/** One column of one page, or a part that goes across: the unit the reader's eye runs down. */
export interface Column {
  page: number;
  index: number;
  side: Region["side"];
  left: number;
  right: number;
  top: number;
  bottom: number;
  rows: Row[];
  graphics: PdfGraphic[];
  /** Where running heads and page numbers stand on the page. They are not among the rows. */
  furniture: readonly Box[];
}

export interface Metrics {
  bodySize: number;
  /** The largest size that a good part of the text is set in, in most documents the same. Some have an appendix in another. */
  largestText: number;
  /** Usual distance between baselines, as a multiple of the size. */
  leading: number;
  justified: boolean;
  columns: 1 | 2;
}

export interface Layout {
  metrics: Metrics;
  columns: Column[];
}

/** The colour of the whole page, which says nothing about what stands on it. */
const isPaper = ({ kind, box }: PdfGraphic, { width, height }: PdfPage) => kind === "fill" && box.x1 - box.x0 > width * 0.95 && box.y1 - box.y0 > height * 0.95;

/** Turns pages into columns of rows, in reading order and without running heads. */
export function layOut(pages: readonly PdfPage[]): Layout {
  const furniture = findFurniture(pages);
  const content = restoreLetters(pages.map((page) => drawnUnderscores(page.lines.filter((line) => !furniture.has(line)).map(joinOverprints), page.graphics)));
  const runs = content.flat().flatMap((l) => l.runs);
  const bodySize = mostCommonNear(runs, (r) => r.size, 0.25, (r) => r.text.trim().length) ?? 10;
  const gutters = findGutters(pages.map(({ width, graphics }, p) => ({ width, lines: content[p]!, graphics })), bodySize);

  const columns: Column[] = [];
  pages.forEach((page, p) => {
    const furnitureHere = page.lines.filter((line) => furniture.has(line)).map((line) => line.box);
    const graphics = joinPieces(page.graphics.filter((g) => !isPaper(g, page)).map(asLine));
    const gutter = gutters[p];
    const regions = gutter ? splitPage(content[p]!, graphics, gutter, p === 0) : splitAtFigures({ side: "full", top: -Infinity, bottom: Infinity, lines: content[p]!, graphics }, bodySize);
    regions.forEach(({ lines, ...region }, index) => {
      const rows = withoutLineNumbers(toRows(lines, p + 1, index), (row, x) => splitRow(row, x)?.[1] ?? row);
      if (rows.length > 0) columns.push({ ...region, page: p + 1, index, left: 0, right: 0, rows, furniture: furnitureHere });
    });
  });
  setEdges(columns, bodySize);
  return { metrics: { bodySize, largestText: largestText(runs, bodySize), ...measure(columns, bodySize), columns: gutters.some(Boolean) ? 2 : 1 }, columns };
}

function largestText(runs: readonly PdfRun[], bodySize: number): number {
  // What is in bold are titles, which can be a good part of all that is on a slide.
  const lettersAt = (size: number) => runs.filter((r) => !r.bold).reduce((n, r) => (Math.abs(r.size - size) < 0.25 ? n + r.text.trim().length : n), 0);
  const all = runs.reduce((n, r) => n + r.text.trim().length, 0);
  const sizes = [...new Set(runs.map((r) => r.size))].filter((size) => size > bodySize && size < bodySize * 1.3);
  return Math.max(bodySize, ...sizes.filter((size) => lettersAt(size) > all * 0.1));
}

/** Some programs draw a ruled line as a picture of one dot, stretched. */
function asLine(graphic: PdfGraphic): PdfGraphic {
  const { kind, box } = graphic;
  return kind === "image" && Math.min(box.x1 - box.x0, box.y1 - box.y0) < 1.5 ? { box, kind: "fill" } : graphic;
}

/** Drawn apart from the letter it stands over, and a little higher. */
const ACCENT = /^\s*[ˆ˜¯˙¨´`ˇ˘]\s*$/;

function toRows(source: readonly PdfLine[], page: number, column: number): Row[] {
  const { lines, caps } = splitDropCaps(source);
  const cells = lines.flatMap((line) => toCells(line)).sort((a, b) => a.main.baseline - b.main.baseline || a.cell.box.x0 - b.cell.box.x0);
  const groups: (typeof cells)[] = [];
  for (const entry of cells) {
    const group = groups[groups.length - 1];
    const fits = group && entry.main.baseline - group[0]!.main.baseline < 2.6
      && group.every((o) => ACCENT.test(o.cell.text) || Math.abs(entry.main.baseline - o.main.baseline) < 0.3 || entry.cell.box.x0 > o.cell.box.x1 - 3 || entry.cell.box.x1 < o.cell.box.x0 + 3);
    if (fits) group.push(entry);
    else groups.push([entry]);
  }
  return joinOffcuts(groups).map((group) => {
    const row = rowOf(group.sort((a, b) => a.cell.box.x0 - b.cell.box.x0), page, column);
    for (const cap of caps) {
      if (row.x0 < cap.box.x1 - 1 || row.top >= cap.box.y1 - row.size || row.top < cap.box.y0 - row.size) continue;
      row.besideDropCap = true;
      if (!cap.used) {
        cap.used = true;
        const first = row.cells[0]!;
        // The letter belongs to the word after it, unless the text starts with a space.
        first.pieces = [{ text: cap.text, strong: false, emphasis: false, code: false, size: row.size }, ...first.pieces];
        first.text = cap.text + first.text;
        row.text = cap.text + row.text;
        row.x0 = cap.box.x0;
      }
    }
    return row;
  });
}

/** One row of what is printed on a baseline, from left to right. */
function rowOf(entries: readonly Entry[], page: number, column: number): Row {
  const cells = entries.map((e) => e.cell);
  const runs = entries.flatMap((e) => e.runs).filter((r) => r.text.trim());
  const main = entries.reduce((a, b) => (b.cell.text.length > a.cell.text.length ? b : a)).main;
  return {
    page, column, cells,
    text: cells.map((c) => c.text.trim()).join(" "),
    x0: Math.min(...cells.map((c) => c.box.x0)),
    x1: Math.max(...cells.map((c) => c.box.x1)),
    top: Math.min(...cells.map((c) => c.box.y0)),
    bottom: Math.max(...cells.map((c) => c.box.y1)),
    baseline: main.baseline, size: main.size,
    bold: runs.every((r) => r.bold), italic: runs.every((r) => r.italic), mono: runs.every((r) => r.mono),
    firstWord: firstWordWidth(entries[0]!.runs),
    besideDropCap: false,
  };
}

/** Signs, figures and single letters, as in a table or on an axis, are no words. */
export const countWords = (row: Row): number => row.text.match(/\p{L}{2,}/gu)?.length ?? 0;

/** Cuts a row in two at a position between two characters. */
export function splitRow(row: Row, x: number): [Row, Row] | undefined {
  const [left, right]: [Cell[], Cell[]] = [[], []];
  for (const cell of row.cells) {
    const parts = cell.box.x0 < x - 1 && cell.box.x1 > x + 1 ? splitCell(cell, x) : undefined;
    if (parts) { left.push(parts[0]); right.push(parts[1]); } else (cell.box.x0 < x - 1 ? left : right).push(cell);
  }
  if (left.length === 0 || right.length === 0) return undefined;
  const whole = (cells: readonly Cell[]) => rowOf(cells.map((c) => entryOf(c.runs, c.box)), row.page, row.column);
  return [whole(left), whole(right)];
}

function firstWordWidth(runs: readonly PdfRun[]): number {
  const [from, chars] = [runs[0]!.x0, runs.flatMap((r) => [...r.starts].map((x, i) => ({ x, c: r.text[i]! })))];
  const begin = chars.findIndex((c) => c.c.trim());
  const end = chars.findIndex((c, i) => i > begin && /[\s\u00AD]/.test(c.c));
  return (end < 0 ? runs[runs.length - 1]!.x1 : chars[end]!.x) - (chars[begin]?.x ?? from);
}

interface DropCap { box: Box; text: string; used: boolean }

function splitDropCaps(source: readonly PdfLine[]): { lines: PdfLine[]; caps: DropCap[] } {
  const usual = mostCommon(source.flatMap((l) => l.runs), (r) => r.size, (r) => r.text.length) ?? 10;
  const caps: DropCap[] = [];
  const lines = source.filter((line) => {
    const text = line.runs.map((r) => r.text).join("").trim();
    const isCap = line.runs[0]!.size > usual * 2.2 && /^[“"‘']?\p{Lu}$/u.test(text)
      && source.some((o) => o !== line && o.box.x0 >= line.box.x1 - 2 && o.box.y0 > line.box.y0 - usual && o.box.y1 < line.box.y1);
    if (isCap) caps.push({ box: line.box, text, used: false });
    return !isCap;
  });
  return { lines, caps };
}

/** Where lines end: as far as all but a few reach, unless many end at one place well before that. */
function usualEnd(rows: readonly Row[], bodySize: number): number | undefined {
  const ends = rows.map((r) => r.x1).sort((a, b) => a - b);
  const reach = ends[Math.floor(ends.length * 0.95)];
  const edge = mostCommon(ends, Math.round);
  if (reach === undefined || edge === undefined || reach - edge < bodySize * 0.6) return reach;
  return ends.filter((x) => Math.abs(x - edge) < 1).length > Math.max(4, ends.length * 0.25) ? edge : reach;
}

/** Where lines start: at the most common place, or to the left of it where a good part of them do, as around a long list. */
function usualStart(rows: readonly Row[]): number | undefined {
  const edge = mostCommon(rows, (r) => Math.round(r.x0));
  if (edge === undefined) return undefined;
  const countAt = (x: number) => rows.filter((r) => Math.round(r.x0) === x).length;
  const least = Math.max(3, countAt(edge) * 0.3);
  return Math.min(edge, ...[...new Set(rows.map((r) => Math.round(r.x0)))].filter((x) => x < edge && countAt(x) >= least));
}

/** Text edges per column, apart for left and right pages, whose margins may differ. What stands at a figure has its own. */
function setEdges(columns: Column[], bodySize: number): void {
  const isBody = (r: Row) => Math.abs(r.size - bodySize) < 0.3 && !r.bold && countWords(r) > 2 && !r.besideDropCap;
  const groups = (["full", "left", "right"] as const).flatMap((side) => {
    const alike = columns.filter((c) => c.side === side);
    return [0, 1].map((parity) => ({ alike, group: alike.filter((c) => c.page % 2 === parity) }));
  });
  const single = columns.filter((c) => c.side === "beside" || c.side === "aside").map((c) => ({ alike: [c], group: [c] }));
  for (const { alike, group } of [...groups, ...single]) {
    if (group.length === 0) continue;
    const all = group.some((c) => c.rows.some(isBody)) ? group : alike;
    const rows = all.flatMap((c) => c.rows.filter(isBody));
    const left = usualStart(rows) ?? Math.min(...all.flatMap((c) => c.rows.map((r) => r.x0)));
    const right = usualEnd(rows, bodySize) ?? Math.max(...all.flatMap((c) => c.rows.map((r) => r.x1)));
    for (const c of group) { c.left = left; c.right = right; }
  }
}

function measure(columns: readonly Column[], bodySize: number): { leading: number; justified: boolean } {
  const steps: number[] = [];
  let full = 0, total = 0;
  for (const c of columns) c.rows.forEach((row, i) => {
    if (Math.abs(row.size - bodySize) > 0.3 || row.x0 > c.left + 2 || row.text.length < 20) return;
    total++;
    if (Math.abs(row.x1 - c.right) < bodySize * 0.4) full++;
    const next = c.rows[i + 1];
    if (next && Math.abs(next.size - bodySize) < 0.3) steps.push(Math.round((next.baseline - row.baseline) * 2) / 2);
  });
  const step = mostCommon(steps, (s) => s) ?? bodySize * 1.3;
  return { leading: step / bodySize, justified: full > total * 0.6 };
}
