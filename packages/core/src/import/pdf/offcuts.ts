import { entryOf, splitRuns, type Entry } from "./cells.ts";
import type { PdfRun } from "./engine.ts";
import { partStacked } from "./fractions.ts";
import type { Dominant } from "./text.ts";

/**
 * Engines begin a new line where the pen jumps back, such as at an index below another one or
 * at the lower half of a fraction. Here such pieces return to the line of text they were cut from.
 */
export function joinOffcuts(groups: readonly Entry[][]): Entry[][] {
  const lines = groups.filter(isProse).map(lineOf);
  const rest = groups.filter((group) => !isProse(group)).map((group) => group.filter((entry) => {
    const line = lines.filter((l) => isOffcut(entry, l)).sort((a, b) => distance(entry, a.main) - distance(entry, b.main))[0];
    line?.entries.push(entry);
    if (line) line.x1 = Math.max(line.x1, entry.cell.box.x1);
    return !line;
  }));
  return groups.map((group) => (isProse(group) ? join(lines.shift()!) : rest.shift()!)).filter((group) => group.length > 0);
}

/** A line of text, and how far it reaches with the pieces that belong to it. */
interface Line { entries: Entry[]; main: Dominant; x0: number; x1: number }

function lineOf(group: readonly Entry[]): Line {
  const { main } = group.reduce((a, b) => (b.cell.text.length > a.cell.text.length ? b : a));
  return { entries: [...group], main, x0: Math.min(...group.map((e) => e.cell.box.x0)), x1: Math.max(...group.map((e) => e.cell.box.x1)) };
}

const isProse = (group: readonly Entry[]) => (group.map((e) => e.cell.text).join(" ").match(/\p{L}{3,}/gu)?.length ?? 0) >= 3;

/** Roots, brackets in parts and the like, which TeX hangs from their baseline. Many have no character of their own. */
const HANGING = /^[\s√\uFFFD\uE000-\uF8FF\u239B-\u23AD]+$/u;

/** A sign that is taller than the text, such as a sum, with the limits that were drawn along with it. */
const TALL = /^\s*[\uFFFD\uE000-\uF8FF∑∏∫⋃⋂]\S{0,4}\s*$/u;

/** Between the middles of the signs, as those of an index are lower than those of the text. */
function distance({ main, cell }: Entry, line: Dominant): number {
  const middle = main.baseline + main.size * (HANGING.test(cell.text) ? 0.6 : -0.3);
  return Math.abs(middle - (line.baseline - line.size * 0.3));
}

/** No other line of text has room so close to this one. */
function isOffcut(entry: Entry, { main, x0, x1 }: Line): boolean {
  const { box, text } = entry.cell;
  const opensLine = TALL.test(text) && Math.abs(box.x1 - x0) < main.size * 0.4;
  return entry.main.size < main.size * 1.05 && distance(entry, main) < main.size * 0.8 && (opensLine || (box.x0 > x0 && box.x0 < x1 + main.size * 2));
}

/** Joins the pieces that touch where one of them is an index. Table cells that touch stay apart. */
function join({ entries, main }: Line): Entry[] {
  const { size } = main;
  const isSmall = (entry: Entry, at: 0 | -1) => entry.runs.at(at)!.size < size * 0.85;
  const out: Entry[] = [];
  const joined = new Set<Entry>();
  for (const entry of [...entries].sort((a, b) => a.cell.box.x0 - b.cell.box.x0 || a.main.baseline - b.main.baseline)) {
    const last = out[out.length - 1];
    const touches = last && entry.cell.box.x0 - last.cell.box.x1 < size * 0.6 && (isSmall(last, -1) || isSmall(entry, 0) || entry.main.baseline !== last.main.baseline);
    if (!touches) { out.push(entry); continue; }
    const [a, b] = [last.cell.box, entry.cell.box];
    // What stands on the line can have a hole for it, and the rest stays whole.
    const around = last.runs.flatMap((run) => (run.baseline === main.baseline ? splitRuns([run], b.x0).flat() : [run]));
    const runs = [...around, ...spaceBetween(last, entry, size), ...entry.runs].sort((r, s) => r.x0 - s.x0 || r.size - s.size);
    joined.add(out[out.length - 1] = entryOf(runs, { y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }));
  }
  return out.map((entry) => (joined.has(entry) ? entryOf(partStacked(entry.runs, main), entry.cell.box) : entry));
}

/** The engine gives no space where it begins a new line. */
function spaceBetween({ cell, runs }: Entry, next: Entry, size: number): PdfRun[] {
  const [x0, x1] = [cell.box.x1, next.cell.box.x0];
  return x1 - x0 > size * 0.15 ? [{ ...runs.at(-1)!, text: " ", starts: [x0], x0, x1 }] : [];
}
