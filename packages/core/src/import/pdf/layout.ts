import type { Box, PdfGraphic, PdfLine, PdfPage, PdfRun } from "./engine.ts";
import { findFurniture } from "./furniture.ts";
import { joinOverprints } from "./glyphs.ts";
import { findGutter, splitPage, type Region } from "./regions.ts";
import { mostCommon } from "./statistics.ts";
import { pieceText, piecesOf, type Piece } from "./text.ts";

/** A piece of a row: a table cell, a list marker, or the whole line. */
export interface Cell {
  box: Box;
  pieces: Piece[];
  text: string;
  runs: readonly PdfRun[];
}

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
  /** Usual distance between baselines, as a multiple of the size. */
  leading: number;
  justified: boolean;
  columns: 1 | 2;
}

export interface Layout {
  metrics: Metrics;
  columns: Column[];
}

/** Turns pages into columns of rows, in reading order and without running heads. */
export function layOut(pages: readonly PdfPage[]): Layout {
  const furniture = findFurniture(pages);
  const content = pages.map((page) => page.lines.filter((line) => !furniture.has(line)).map(joinOverprints));
  const bodySize = mostCommon(content.flat().flatMap((l) => l.runs), (r) => r.size, (r) => r.text.trim().length) ?? 10;
  const gutter = findGutter(pages.map(({ width }, p) => ({ width, lines: content[p]! })), bodySize);

  const columns: Column[] = [];
  pages.forEach((page, p) => {
    const furnitureHere = page.lines.filter((line) => furniture.has(line)).map((line) => line.box);
    const graphics = page.graphics.map(asLine);
    const regions = gutter ? splitPage(content[p]!, graphics, gutter) : [{ side: "full" as const, top: -Infinity, bottom: Infinity, lines: content[p]!, graphics }];
    regions.forEach(({ lines, ...region }, index) => {
      const rows = toRows(lines, p + 1, index);
      if (rows.length > 0) columns.push({ ...region, page: p + 1, index, left: 0, right: 0, rows, furniture: furnitureHere });
    });
  });
  setEdges(columns, bodySize);
  return { metrics: { bodySize, ...measure(columns, bodySize), columns: gutter ? 2 : 1 }, columns };
}

/** Some programs draw a ruled line as a picture of one dot, stretched. */
function asLine(graphic: PdfGraphic): PdfGraphic {
  const { kind, box } = graphic;
  return kind === "image" && Math.min(box.x1 - box.x0, box.y1 - box.y0) < 1.5 ? { box, kind: "fill" } : graphic;
}

function toRows(source: readonly PdfLine[], page: number, column: number): Row[] {
  const { lines, caps } = splitDropCaps(source);
  const cells = lines.flatMap((line) => toCells(line)).sort((a, b) => a.main.baseline - b.main.baseline || a.cell.box.x0 - b.cell.box.x0);
  const groups: (typeof cells)[] = [];
  for (const entry of cells) {
    const group = groups[groups.length - 1];
    const fits = group && entry.main.baseline - group[0]!.main.baseline < 2.6
      && group.every((o) => Math.abs(entry.main.baseline - o.main.baseline) < 0.3 || entry.cell.box.x0 > o.cell.box.x1 - 3 || entry.cell.box.x1 < o.cell.box.x0 + 3);
    if (fits) group.push(entry);
    else groups.push([entry]);
  }
  return groups.map((group) => {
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

interface Entry { cell: Cell; main: { size: number; baseline: number }; runs: readonly PdfRun[] }

/** Usually one cell; two where the pen jumped back, which separates touching table cells. */
function toCells(line: PdfLine): Entry[] {
  const groups: PdfRun[][] = [];
  for (const run of line.runs) {
    const group = groups[groups.length - 1];
    const last = group?.[group.length - 1];
    if (last && run.x0 > last.x1 - Math.max(run.size, last.size) / 4) group!.push(run);
    else groups.push([run]);
  }
  return groups.filter((g) => g.some((r) => r.text.trim())).map((runs) => entryOf(runs, line.box));
}

function entryOf(runs: readonly PdfRun[], box: Pick<Box, "y0" | "y1">): Entry {
  const size = mainSize(runs);
  const baseline = mostCommon(runs.filter((r) => r.size === size), (r) => r.baseline, (r) => r.text.length)!;
  const pieces = piecesOf(runs, { size, baseline });
  // Trailing spaces have a width but nothing is printed there.
  const last = runs[runs.length - 1]!;
  const printed = last.text.trimEnd().length;
  const x1 = printed < last.text.length ? last.starts[printed]! : last.x1;
  return { cell: { box: { x0: runs[0]!.x0, x1, y0: box.y0, y1: box.y1 }, pieces, text: pieceText(pieces), runs }, main: { size, baseline }, runs };
}

/**
 * The size of the text proper. Code in a line is often set smaller and long
 * indexes can outnumber the letters they hang from, so neither decides it.
 */
function mainSize(runs: readonly PdfRun[]): number {
  const letters = (list: readonly PdfRun[]) => list.reduce((n, r) => n + r.text.replace(/\s/g, "").length, 0);
  const prose = runs.filter((r) => !r.mono);
  const from = letters(prose) > 0 ? prose : runs;
  const sizes = [...new Set(from.map((r) => r.size))].sort((a, b) => b - a);
  return sizes.find((s) => letters(from.filter((r) => r.size === s)) >= letters(from) * 0.25) ?? sizes[0]!;
}

/** Cuts a cell in two at a position between two characters, where table columns touch. */
export function splitCell(cell: Cell, x: number): [Cell, Cell] | undefined {
  const [left, right]: [PdfRun[], PdfRun[]] = [[], []];
  for (const run of cell.runs) {
    const at = run.starts.findIndex((s) => s > x - 1.5);
    if (at < 0) left.push(run);
    else if (at === 0) right.push(run);
    else {
      left.push({ ...run, text: run.text.slice(0, at), starts: run.starts.slice(0, at), x1: run.starts[at]! });
      right.push({ ...run, text: run.text.slice(at), starts: run.starts.slice(at), x0: run.starts[at]! });
    }
  }
  const starts = right[0]?.x0;
  if (left.length === 0 || starts === undefined || Math.abs(starts - x) > 1.5) return undefined;
  return [entryOf(left, cell.box).cell, entryOf(right, cell.box).cell];
}

/** Text edges per column, apart for left and right pages, whose margins may differ. */
function setEdges(columns: Column[], bodySize: number): void {
  const isBody = (r: Row) => Math.abs(r.size - bodySize) < 0.3 && !r.bold && r.text.length > 20 && !r.besideDropCap;
  for (const parity of [0, 1]) for (const side of ["full", "left", "right"] as const) {
    const alike = columns.filter((c) => c.side === side);
    const group = alike.filter((c) => c.page % 2 === parity);
    if (group.length === 0) continue;
    const all = group.some((c) => c.rows.some(isBody)) ? group : alike;
    const rows = all.flatMap((c) => c.rows.filter(isBody));
    const left = mostCommon(rows, (r) => Math.round(r.x0)) ?? Math.min(...all.flatMap((c) => c.rows.map((r) => r.x0)));
    const ends = rows.map((r) => r.x1).sort((a, b) => a - b);
    const right = ends[Math.floor(ends.length * 0.95)] ?? Math.max(...all.flatMap((c) => c.rows.map((r) => r.x1)));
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
