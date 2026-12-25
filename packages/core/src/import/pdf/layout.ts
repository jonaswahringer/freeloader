import type { Box, PdfGraphic, PdfLine, PdfPage, PdfRun } from "./engine.ts";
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

/** One column of one page: the unit the reader's eye runs down. */
export interface Column {
  page: number;
  index: number;
  /** How many columns the page has. */
  of: 1 | 2;
  left: number;
  right: number;
  rows: Row[];
  graphics: PdfGraphic[];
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
  const content = pages.map((page) => page.lines.filter((line) => !furniture.has(line)));
  const bodySize = mostCommon(content.flat().flatMap((l) => l.runs), (r) => r.size, (r) => r.text.trim().length) ?? 10;
  const twoColumns = usesTwoColumns(pages, content, bodySize);

  const columns: Column[] = [];
  pages.forEach((page, p) => {
    const middle = page.width / 2;
    // A contents page or a wide table can use the full width in a two-column book.
    const wide = content[p]!.filter((l) => l.box.x0 < page.width * 0.4 && l.box.x1 > page.width * 0.6).length;
    const of = twoColumns && wide < Math.max(3, content[p]!.length * 0.1) ? 2 : 1;
    for (let index = 0; index < of; index++) {
      const mine = (box: Box) => of === 1 || ((box.x0 + box.x1) / 2 < middle ? 0 : 1) === index;
      const lines = content[p]!.filter((l) => mine(l.box));
      const rows = toRows(lines, p + 1, index);
      if (rows.length > 0) columns.push({ page: p + 1, index, of, left: 0, right: 0, rows, graphics: page.graphics.filter((g) => mine(g.box)) });
    }
  });
  setEdges(columns, bodySize);
  return { metrics: { bodySize, ...measure(columns, bodySize), columns: twoColumns ? 2 : 1 }, columns };
}

/**
 * Running heads and page numbers, found by where they are: the same baseline in
 * the top or bottom margin of many pages, with text that repeats there once
 * numbers are ignored. Text that repeats anywhere else is content (P-01).
 */
function findFurniture(pages: readonly PdfPage[]): Set<PdfLine> {
  const found = new Set<PdfLine>();
  if (pages.length < 3) return found;
  const slots = new Map<string, { page: number; line: PdfLine; key: string }[]>();
  pages.forEach((page, p) => {
    for (const line of page.lines) {
      const y = line.runs[0]!.baseline;
      const key = line.runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim().replace(/\d+/g, "#").replace(/^[ivxlc]+$/i, "#");
      // A bare page number is sometimes set close to the text.
      const margin = page.height * (key === "#" ? 0.16 : 0.1);
      if (y > margin && y < page.height - margin) continue;
      const slot = `${y < page.height / 2 ? "top" : "bottom"}${Math.round(y / 2)}`;
      slots.set(slot, [...(slots.get(slot) ?? []), { page: p, line, key }]);
    }
  });
  for (const slot of slots.values()) {
    const onPages = new Set(slot.map((s) => s.page)).size;
    if (onPages < Math.max(3, pages.length * 0.25)) continue;
    const counts = new Map<string, number>();
    for (const s of slot) counts.set(s.key, (counts.get(s.key) ?? 0) + 1);
    const repeated = slot.filter((s) => counts.get(s.key)! > 1).length;
    if (repeated >= slot.length * 0.6) for (const s of slot) found.add(s.line);
  }
  return found;
}

function usesTwoColumns(pages: readonly PdfPage[], content: readonly (readonly PdfLine[])[], bodySize: number): boolean {
  let left = 0, right = 0, total = 0;
  pages.forEach((page, p) => {
    for (const line of content[p]!) {
      const length = line.runs.reduce((n, r) => n + r.text.length, 0);
      if (length < 15 || Math.abs(line.runs[0]!.size - bodySize) > 0.3) continue;
      total += length;
      if (line.box.x1 < page.width * 0.51) left += length;
      else if (line.box.x0 > page.width * 0.49) right += length;
    }
  });
  return total > 0 && left + right > total * 0.7 && Math.min(left, right) > total * 0.15;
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
    group.sort((a, b) => a.cell.box.x0 - b.cell.box.x0);
    const runs = group.flatMap((g) => g.runs).filter((r) => r.text.trim());
    const main = group.reduce((a, b) => (b.cell.text.length > a.cell.text.length ? b : a)).main;
    const x0 = Math.min(...group.map((g) => g.cell.box.x0));
    const top = Math.min(...group.map((g) => g.cell.box.y0));
    const row: Row = {
      page, column, x0, top,
      cells: group.map((g) => g.cell),
      text: group.map((g) => g.cell.text.trim()).join(" "),
      x1: Math.max(...group.map((g) => g.cell.box.x1)),
      bottom: Math.max(...group.map((g) => g.cell.box.y1)),
      baseline: main.baseline, size: main.size,
      bold: runs.every((r) => r.bold), italic: runs.every((r) => r.italic), mono: runs.every((r) => r.mono),
      firstWord: firstWordWidth(group[0]!.runs),
      besideDropCap: false,
    };
    for (const cap of caps) {
      if (x0 < cap.box.x1 - 1 || top >= cap.box.y1 - main.size || top < cap.box.y0 - main.size) continue;
      row.besideDropCap = true;
      if (!cap.used) {
        cap.used = true;
        const first = row.cells[0]!;
        // The letter belongs to the word after it, unless the text starts with a space.
        first.pieces = [{ text: cap.text, strong: false, emphasis: false, code: false, size: main.size }, ...first.pieces];
        first.text = cap.text + first.text;
        row.text = cap.text + row.text;
        row.x0 = cap.box.x0;
      }
    }
    return row;
  });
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
  for (const parity of [0, 1]) for (const [of, index] of [[1, 0], [2, 0], [2, 1]] as const) {
    const alike = columns.filter((c) => c.of === of && c.index === index);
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

export function mostCommon<T, V>(items: readonly T[], value: (item: T) => V, weight: (item: T) => number = () => 1): V | undefined {
  const counts = new Map<V, number>();
  let best: V | undefined;
  for (const item of items) {
    const v = value(item);
    const n = (counts.get(v) ?? 0) + weight(item);
    counts.set(v, n);
    if (best === undefined || n > counts.get(best)!) best = v;
  }
  return best;
}
