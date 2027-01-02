import type { Box, PdfGraphic, PdfLine } from "./engine.ts";
import type { Region } from "./regions.ts";

/** Fewer short lines in a row can end at one place by chance. */
const FEWEST_LINES = 4;

/** What is printed on one baseline in the size of the text, without what stands apart from it at either end. */
interface Printed { x0: number; x1: number; y0: number; y1: number; words: number }

/** Shorter lines than this are cells of a table, or a formula. */
const FEWEST_WORDS = 4;

/**
 * Cuts a page with one column where text runs around a figure: several lines of text in a row end
 * at one place well before the edge, or begin well after it, and something drawn stands there.
 * The text beside the figure is read first, then the figure with its caption.
 */
export function splitAtFigures(page: Region, bodySize: number): Region[] {
  const printed = printedLines(page.lines, bodySize);
  const [left, right] = [-farthest(printed.map((l) => -l.x0)), farthest(printed.map((l) => l.x1))];
  if (!(right - left > bodySize * 20)) return [page];
  const least = (right - left) * 0.2;
  const spaces: Box[] = [
    ...narrowRuns(printed, (l) => l.x0 < left + bodySize * 3, (l) => l.x1, right - least).map(({ x, ...span }) => ({ ...span, x0: x, x1: Infinity })),
    ...narrowRuns(printed, (l) => l.x1 > right - 2, (l) => -l.x0, -left - least).map(({ x, ...span }) => ({ ...span, x0: -Infinity, x1: -x })),
  ];
  const regions: Region[] = [];
  let rest = page;
  for (const space of spaces.sort((a, b) => a.y0 - b.y0)) {
    // A picture can have a white edge of its own.
    const isIn = (box: Box, apart: number) => box.x0 > space.x0 - apart && box.x1 < space.x1 + apart && box.y1 > space.y0 && box.y0 < space.y1;
    const [lines, graphics] = [rest.lines.filter((l) => isIn(l.box, 3)), rest.graphics.filter((g) => isIn(g.box, bodySize))];
    if (space.y0 < rest.top || lines.length === 0 || graphics.length === 0 || heightOf(graphics) < bodySize * 3) continue;
    const others = { ...rest, lines: rest.lines.filter((l) => !lines.includes(l)), graphics: rest.graphics.filter((g) => !graphics.includes(g)) };
    regions.push(between(others, rest.side, rest.top, space.y0), between(others, "beside", space.y0, space.y1), { side: "aside", top: space.y0, bottom: space.y1, lines, graphics });
    rest = between(others, rest.side, space.y1, rest.bottom);
  }
  return [...regions, rest].filter((region) => region.lines.length > 0);
}

function between({ lines, graphics }: Region, side: Region["side"], top: number, bottom: number): Region {
  const isWithin = ({ y0, y1 }: Box) => (y0 + y1) / 2 > top && (y0 + y1) / 2 <= bottom;
  return { side, top, bottom, lines: lines.filter((l) => isWithin(l.box)), graphics: graphics.filter((g) => isWithin(g.box)) };
}

/** How far two lines or more reach. */
const farthest = (ends: readonly number[]) => Math.max(...ends.filter((x, i) => ends.some((other, k) => k !== i && Math.abs(other - x) < 1)));

const heightOf = (graphics: readonly PdfGraphic[]) => Math.max(...graphics.map((g) => g.box.y1)) - Math.min(...graphics.map((g) => g.box.y0));

/** Lines of text one below the other that all reach the same place, short of `most`. The last line of a paragraph does not. */
function narrowRuns(printed: readonly Printed[], isText: (line: Printed) => boolean, reach: (line: Printed) => number, most: number): { x: number; y0: number; y1: number }[] {
  const runs: { x: number; lines: Printed[]; full: number; isOpen: boolean }[] = [];
  for (const line of printed) {
    const run = runs.at(-1);
    const isNext = run?.isOpen && line.y0 - run.lines.at(-1)!.y1 < (line.y1 - line.y0) * 1.5;
    const isFull = isText(line) && reach(line) < most && line.words >= FEWEST_WORDS;
    if (run && isNext && isFull && Math.abs(reach(line) - run.x) < 2) { run.lines.push(line); run.full++; }
    else if (run && isNext && run.full > 1 && isText(line) && reach(line) < run.x) run.lines.push(line);
    else if (isFull) runs.push({ x: reach(line), lines: [line], full: 1, isOpen: true });
    else if (run && isText(line)) run.isOpen = false;
  }
  return runs.filter((run) => run.full >= FEWEST_LINES).map(({ x, lines }) => ({ x, y0: lines[0]!.y0, y1: lines.at(-1)!.y1 }));
}

function printedLines(lines: readonly PdfLine[], bodySize: number): Printed[] {
  const text = lines.filter((l) => Math.abs(l.runs[0]!.size - bodySize) < 0.3).sort((a, b) => a.runs[0]!.baseline - b.runs[0]!.baseline || a.box.x0 - b.box.x0);
  const printed: Printed[] = [];
  let baseline = -Infinity;
  for (const { box, runs } of text) {
    const words = runs.map((r) => r.text).join("").match(/\p{L}{2,}/gu)?.length ?? 0;
    const last = printed.at(-1);
    const isSame = Math.abs(runs[0]!.baseline - baseline) < 0.5;
    if (last && isSame && box.x0 - last.x1 < bodySize) { last.x1 = Math.max(last.x1, box.x1); last.words += words; }
    else if (!isSame || box.x0 - last!.x1 >= bodySize) printed.push({ ...box, words });
    baseline = runs[0]!.baseline;
  }
  return printed;
}
