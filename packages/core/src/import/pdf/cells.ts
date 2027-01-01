import type { Box, PdfLine, PdfRun } from "./engine.ts";
import { mostCommon } from "./statistics.ts";
import { pieceText, piecesOf, type Dominant, type Piece } from "./text.ts";

/** A piece of a row: a table cell, a list marker, or the whole line. */
export interface Cell {
  box: Box;
  pieces: Piece[];
  text: string;
  runs: readonly PdfRun[];
}

/** A cell with the size and the baseline of its text proper. */
export interface Entry {
  cell: Cell;
  main: Dominant;
  runs: readonly PdfRun[];
}

/** Usually one cell; two where the pen jumped back, which separates touching table cells. */
export function toCells(line: PdfLine): Entry[] {
  const groups: PdfRun[][] = [];
  for (const run of line.runs) {
    const group = groups[groups.length - 1];
    const last = group?.[group.length - 1];
    if (last && run.x0 > last.x1 - Math.max(run.size, last.size) / 4) group!.push(run);
    else groups.push([run]);
  }
  return groups.filter((g) => g.some((r) => r.text.trim())).map((runs) => entryOf(runs, line.box));
}

export function entryOf(runs: readonly PdfRun[], box: Pick<Box, "y0" | "y1">): Entry {
  const size = mainSize(runs);
  const baseline = mostCommon(runs.filter((r) => r.size === size), (r) => r.baseline, (r) => r.text.length)!;
  const pieces = piecesOf(runs, { size, baseline });
  // An accent can come after what stands beside it.
  const x1 = Math.max(...runs.map(printedEnd));
  return { cell: { box: { x0: runs[0]!.x0, x1, y0: box.y0, y1: box.y1 }, pieces, text: pieceText(pieces), runs }, main: { size, baseline }, runs };
}

/** Trailing spaces have a width but nothing is printed there. */
function printedEnd({ text, starts, x1 }: PdfRun): number {
  const printed = text.trimEnd().length;
  return printed < text.length ? starts[printed]! : x1;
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
  const [left, right] = splitRuns(cell.runs, x);
  const starts = right[0]?.x0;
  if (left.length === 0 || starts === undefined || Math.abs(starts - x) > 1.5) return undefined;
  return [entryOf(left, cell.box).cell, entryOf(right, cell.box).cell];
}

/** Parts the characters before a position from those after it. */
export function splitRuns(runs: readonly PdfRun[], x: number): [left: PdfRun[], right: PdfRun[]] {
  const [left, right]: [PdfRun[], PdfRun[]] = [[], []];
  for (const run of runs) {
    const at = run.starts.findIndex((s) => s > x - 1.5);
    if (at < 0) left.push(run);
    else if (at === 0) right.push(run);
    else {
      left.push({ ...run, text: run.text.slice(0, at), starts: run.starts.slice(0, at), x1: run.starts[at]! });
      right.push({ ...run, text: run.text.slice(at), starts: run.starts.slice(at), x0: run.starts[at]! });
    }
  }
  return [left, right];
}
