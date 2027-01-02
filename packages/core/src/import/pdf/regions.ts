import { opensCaption } from "../caption.ts";
import type { Box, PdfGraphic, PdfLine, PdfRun } from "./engine.ts";
import { mostCommon } from "./statistics.ts";

/** A part of a page that is read from its top to its foot before the next one. */
export interface Region {
  /** Where text runs around a figure, the text stands beside it and the figure aside. */
  side: "full" | "left" | "right" | "beside" | "aside";
  lines: PdfLine[];
  graphics: PdfGraphic[];
  /** Where it begins and ends on the page. The first and the last reach to the page's edges. */
  top: number;
  bottom: number;
}

/** The space between the two columns of a document, and what they look like. */
export interface Gutter {
  /** The outer edges of the columns. */
  left: number;
  right: number;
  /** The space itself. */
  x0: number;
  x1: number;
  bodySize: number;
}

interface Span { y0: number; y1: number }

const textOf = (line: PdfLine) => line.runs.map((r) => r.text).join("").trim();
const lengthOf = (line: PdfLine) => line.runs.reduce((n, r) => n + r.text.trim().length, 0);

interface Printed { width: number; lines: readonly PdfLine[]; graphics: readonly PdfGraphic[] }

/** A single page can have two columns by chance, such as in a wide table. */
const FEWEST_PAGES = 3;

/** The gutter of each page. Most of a document has two columns, or a part of it does, such as all before the appendix, or only its references. */
export function findGutters(pages: readonly Printed[], bodySize: number): (Gutter | undefined)[] {
  const gutters = guttersOfParts(pages, bodySize).map((gutter, i) => gutter ?? findOwnGutter(pages[i]!));
  // They can begin at the foot of the page before, and end at the head of the one after.
  return gutters.map((gutter, i) => gutter ?? [gutters[i - 1], gutters[i + 1]].find((other) => other && standsBeside(pages[i]!, other)));
}

function guttersOfParts(pages: readonly Printed[], bodySize: number): (Gutter | undefined)[] {
  const gutter = findGutter(pages, bodySize);
  if (gutter) return pages.map((page) => (isAcross(page, gutter) ? undefined : gutter));
  const gutters: (Gutter | undefined)[] = pages.map(() => undefined);
  const own = pages.map((page) => findGutter([page], bodySize));
  const isSame = (a: Gutter, b: Gutter | undefined) => b !== undefined && Math.abs(a.x0 - b.x0) < bodySize && Math.abs(a.x1 - b.x1) < bodySize;
  for (let from = 0; from < pages.length; from++) {
    const first = own[from];
    if (!first) continue;
    let to = from + 1;
    while (isSame(first, own[to])) to++;
    const gutter = to - from >= FEWEST_PAGES ? findGutter(pages.slice(from, to), bodySize) : undefined;
    // References in small type can follow.
    while (gutter && to < pages.length && standsBeside(pages[to]!, gutter)) to++;
    if (gutter) gutters.fill(gutter, from, to);
    from = to - 1;
  }
  return gutters;
}

/** Whether the text of a page stands on both sides of a gutter, in whatever size. */
function standsBeside({ lines }: Printed, { left, right, x0, x1 }: Gutter): boolean {
  const text = lines.filter((line) => lengthOf(line) >= 15 && (line.box.x1 < x1 || line.box.x0 > x0));
  const fills = (from: number, to: number) => text.filter(({ box }) => box.x0 > from - 2 && box.x1 < to + 2 && box.x1 - box.x0 > (to - from) * 0.8).length;
  return Math.min(fills(left, x0), fills(x1, right)) > Math.max(3, text.length * 0.2);
}

/** Whether much of the text on a page goes across both columns, and no lines fill the right one. */
function isAcross({ lines }: Printed, { x0, x1, right, bodySize }: Gutter): boolean {
  const text = lines.filter((line) => lengthOf(line) >= 15);
  const crossing = text.filter(({ box }) => box.x0 < x0 - bodySize && box.x1 > x1 + bodySize);
  const filling = lines.filter(({ box }) => Math.abs(box.x0 - x1) < bodySize && Math.abs(box.x1 - right) < bodySize);
  return crossing.length > text.length * 0.4 && filling.length < 2;
}

/** Finds where two columns of text stand on the pages, if most of the text does. */
export function findGutter(pages: readonly Omit<Printed, "graphics">[], bodySize: number): Gutter | undefined {
  const ofText = pages.flatMap(({ width, lines }) => lines.filter((l) => lengthOf(l) >= 15 && Math.abs(l.runs[0]!.size - bodySize) <= 0.3).map((line) => ({ line, width })));
  const left = ofText.filter(({ line, width }) => line.box.x1 < width * 0.51);
  const right = ofText.filter(({ line, width }) => line.box.x0 > width * 0.49);
  const count = (list: typeof ofText) => list.reduce((n, { line }) => n + lengthOf(line), 0);
  if (count(left) + count(right) <= count(ofText) * 0.6 || Math.min(count(left), count(right)) <= count(ofText) * 0.15) return undefined;
  const edge = (list: typeof ofText, x: (box: Box) => number) => mostCommon(list, ({ line }) => Math.round(x(line.box)))!;
  return { left: edge(left, (b) => b.x0), right: edge(right, (b) => b.x1), x0: edge(left, (b) => b.x1), x1: edge(right, (b) => b.x0), bodySize };
}

/** How many lines fill each column of a page that is the only one with two. */
const FEWEST_LINES = 8;

/** The gutter of a page on which two columns of justified lines stand next to each other, in whatever size. Those of a table have lines drawn across both. */
function findOwnGutter({ width, lines, graphics }: Printed): Gutter | undefined {
  const long = lines.filter((line) => lengthOf(line) >= 15 && line.box.x1 - line.box.x0 > width * 0.25);
  const [left, right] = [long.filter(({ box }) => box.x1 < width * 0.51), long.filter(({ box }) => box.x0 > width * 0.49)];
  const edge = (list: readonly PdfLine[], x: (box: Box) => number) => mostCommon(list, ({ box }) => Math.round(x(box)));
  const endingAt = (list: readonly PdfLine[], end: number | undefined) => list.filter(({ box }) => end !== undefined && Math.abs(box.x1 - end) < 1);
  const sides = [left, right].map((list) => endingAt(list, edge(list, (box) => box.x1)));
  if (sides.some((side) => side.length < FEWEST_LINES)) return undefined;
  const full = sides.flat();
  const [x0, x1] = [Math.max(...sides[0]!.map(({ box }) => box.x1)), Math.min(...sides[1]!.map(({ box }) => box.x0))];
  const [top, bottom] = [Math.min(...full.map(({ box }) => box.y0)), Math.max(...full.map(({ box }) => box.y1))];
  if (graphics.some(({ box }) => box.y1 - box.y0 < 4 && box.x0 < x0 && box.x1 > x1 && box.y0 > top && box.y1 < bottom)) return undefined;
  return {
    left: Math.min(...sides[0]!.map(({ box }) => box.x0)), right: Math.max(...sides[1]!.map(({ box }) => box.x1)), x0, x1,
    bodySize: mostCommon(full, (line) => line.runs[0]!.size)!,
  };
}

/**
 * Cuts a page into what goes across both columns, such as the title, and the columns
 * above and below it. What goes across is read where it stands. The first page of a
 * document has its authors as well.
 */
export function splitPage(source: readonly PdfLine[], graphics: readonly PdfGraphic[], gutter: Gutter, isFirst = false): Region[] {
  const lines = source.flatMap((line) => splitAtGutter(line, gutter));
  const spans = wideSpans(lines, graphics, gutter);
  const regions: Region[] = [];
  let top = -Infinity;
  spans.forEach((span, i) => {
    // The columns reach down to where their last line ends.
    const above = lines.filter((l) => middle(l) > top && middle(l) < span.y0);
    const start = above.length > 0 ? (Math.max(...above.map((l) => l.box.y1)) + span.y0) / 2 : top;
    const end = spans[i + 1] || lines.some((l) => middle(l) > span.y1) ? span.y1 : Infinity;
    if (above.length > 0) regions.push(...columnsIn(top, start));
    regions.push(regionOf("full", start, end, () => true));
    top = end;
  });
  if (top < Infinity) {
    const end = isFirst ? endOfAuthors(lines.filter((l) => middle(l) > top), gutter) : undefined;
    if (end !== undefined) regions.push(...columnsIn(top, end));
    regions.push(...columnsIn(end ?? top, Infinity));
  }
  return regions.filter((r) => r.lines.length > 0);

  function columnsIn(from: number, to: number): Region[] {
    const isLeft = ({ x0, x1 }: Box) => x0 + x1 < gutter.x0 + gutter.x1;
    return [regionOf("left", from, to, isLeft), regionOf("right", from, to, (box) => !isLeft(box))];
  }

  function regionOf(side: Region["side"], from: number, to: number, isMine: (box: Box) => boolean): Region {
    const within = (box: Box) => (box.y0 + box.y1) / 2 > from && (box.y0 + box.y1) / 2 <= to;
    return {
      side, top: from, bottom: to,
      lines: lines.filter((l) => middle(l) > from && middle(l) <= to && isMine(l.box)),
      graphics: graphics.filter((g) => within(g.box) && isMine(g.box)),
    };
  }
}

/**
 * Names stand side by side below the title, each with a place of work. They are read before
 * the columns, which begin below some white. No line of them fills a column.
 */
function endOfAuthors(lines: readonly PdfLine[], { left, right, x0, x1, bodySize }: Gutter): number | undefined {
  const down = [...lines].sort((a, b) => middle(a) - middle(b));
  const isFull = ({ box }: PdfLine) => (Math.abs(box.x0 - left) < 2 && Math.abs(box.x1 - x0) < 2) || (Math.abs(box.x0 - x1) < 2 && Math.abs(box.x1 - right) < 2);
  let end = -Infinity;
  for (const [i, line] of down.entries()) {
    if (i > 0 && line.box.y0 - end > bodySize * 2) {
      const above = down.slice(0, i);
      const isLeft = ({ box }: PdfLine) => box.x0 + box.x1 < x0 + x1;
      return above.some(isLeft) && !above.every(isLeft) ? (end + line.box.y0) / 2 : undefined;
    }
    if (isFull(line)) return undefined;
    end = Math.max(end, line.box.y1);
  }
  return undefined;
}

const middle = (line: PdfLine) => (line.box.y0 + line.box.y1) / 2;

/** Two lines side by side arrive as one when they almost touch. */
function splitAtGutter(line: PdfLine, { x0, x1 }: Gutter): PdfLine[] {
  if (line.box.x0 > x0 || line.box.x1 < x1) return [line];
  const [left, right]: [PdfRun[], PdfRun[]] = [[], []];
  for (const run of line.runs) {
    const at = run.starts.findIndex((x, i) => x > x1 - 2 && run.text[i]!.trim() !== "");
    if (run.x1 <= x1 - 2 || at < 0) left.push(run);
    else if (at === 0) right.push(run);
    else {
      left.push({ ...run, text: run.text.slice(0, at), starts: run.starts.slice(0, at), x1: run.starts[at]! });
      right.push({ ...run, text: run.text.slice(at), starts: run.starts.slice(at), x0: run.starts[at]! });
    }
  }
  const end = left.flatMap((r) => [...r.text].flatMap((c, i) => (c.trim() ? [r.starts[i + 1] ?? r.x1] : []))).at(-1);
  const start = right[0]?.x0;
  if (end === undefined || start === undefined || end > x0 + 2 || start > x1 + 2 + (x1 - x0)) return [line];
  return [{ box: { ...line.box, x1: end }, runs: left }, { box: { ...line.box, x0: start }, runs: right }];
}

/** One of many lines that end at the edge of a column, whatever their size, such as those of references. The caption of a figure has fewer. */
function isInBlock(line: PdfLine, lines: readonly PdfLine[], { left, right, x0, x1 }: Gutter): boolean {
  const fills = ({ box }: PdfLine) => [[left, x0], [x1, right]].some(([from, to]) => Math.abs(box.x1 - to!) < 2 && box.x0 > from! - 2 && box.x1 - box.x0 > (to! - from!) * 0.75);
  const isNear = ({ box }: PdfLine) => Math.abs(box.x1 - line.box.x1) < 2 && Math.abs(box.y0 - line.box.y0) < (line.box.y1 - line.box.y0) * 8;
  return fills(line) && lines.filter((other) => isNear(other) && fills(other)).length > 4;
}

/**
 * Long formulas in two columns are set across both, with a line over the left column before
 * them, whose end turns up, and one over the right column after them, whose start turns down.
 * They can begin on the page before, or go on to the next one.
 */
function markedSpans(lines: readonly PdfLine[], graphics: readonly PdfGraphic[], { left, right, x0, x1 }: Gutter): Span[] {
  const boxes = graphics.map((g) => g.box);
  const isNear = (a: number, b: number) => Math.abs(a - b) < 2;
  const over = (from: number, to: number) => boxes.filter((b) => b.y1 - b.y0 < 2 && isNear(b.x0, from) && isNear(b.x1, to));
  const uprights = boxes.filter((b) => b.x1 - b.x0 < 2 && b.y1 - b.y0 > 3);
  const uprightsAt = (x: number, rule: Box) => uprights.filter((b) => isNear((b.x0 + b.x1) / 2, x) && b.y0 < rule.y1 + 2 && b.y1 > rule.y0 - 2);
  // A frame around a table or a program has an upright line at both ends, or one that goes on past the rule.
  const turnsOnce = (rule: Box, free: number, end: number, edge: "y0" | "y1") =>
    uprightsAt(free, rule).length === 0 && uprightsAt(end, rule).length > 0 && uprightsAt(end, rule).every((b) => b.y1 - b.y0 < 12 && isNear(b[edge], rule[edge]));
  const opening = over(left, x0).filter((rule) => turnsOnce(rule, rule.x0, rule.x1, "y1")).map((rule) => rule.y1);
  const closing = over(x1, right).filter((rule) => turnsOnce(rule, rule.x1, rule.x0, "y0")).map((rule) => rule.y0);
  const ends = [...lines.map((l) => l.box.y0), ...lines.map((l) => l.box.y1)];
  const spans = opening.map((y0) => ({ y0, y1: Math.min(...closing.filter((y) => y > y0), Math.max(...ends)) }));
  const first = Math.min(...closing);
  return first < Math.min(...opening) ? [{ y0: Math.min(...ends), y1: first }, ...spans] : spans;
}

/**
 * Tables whose two columns of text stand where those of the page do: below a header between two
 * lines, each line has one beside it. Those of a page seldom do, or they fill their columns.
 */
function pairedSpans(lines: readonly PdfLine[], rules: readonly Box[], gutter: Gutter): Span[] {
  const isLeft = ({ box }: PdfLine) => box.x0 + box.x1 < gutter.x0 + gutter.x1;
  const isBeside = (a: PdfLine, b: PdfLine) => isLeft(a) !== isLeft(b) && Math.abs(a.runs[0]!.baseline - b.runs[0]!.baseline) < 1;
  const groups = rules.map((rule) => rules.filter((r) => Math.abs(r.x0 - rule.x0) < 3 && Math.abs(r.x1 - rule.x1) < 3)).filter((group) => group.length > 2);
  return groups.flatMap((group) => {
    const within = (from: Box, to: Box) => lines.filter((l) => middle(l) > from.y0 && middle(l) < to.y1);
    const [header, all] = [within(group[0]!, group[1]!), within(group[0]!, group.at(-1)!)];
    const isTable = header.length === 2 && all.length > 4 && all.every((line) => all.some((other) => isBeside(line, other)) && !isInBlock(line, lines, gutter));
    return isTable ? [{ y0: group[0]!.y0, y1: group.at(-1)!.y1 }] : [];
  });
}

/** From where to where something goes across both columns, from the top. */
function wideSpans(lines: readonly PdfLine[], graphics: readonly PdfGraphic[], gutter: Gutter): Span[] {
  const { x0, x1, bodySize } = gutter;
  const width = gutter.right - gutter.left;
  const isOver = (box: Box) => box.x0 < x0 - bodySize && box.x1 > x1 + bodySize;
  const crosses = (box: Box) => isOver(box) && (box.x1 - box.x0 > width * 0.7 || Math.abs((box.x0 + box.x1) / 2 - (x0 + x1) / 2) < width * 0.1);
  // A line of text that begins at the edge of the page needs to go no further than into the next column.
  const isWide = lines.map(({ box }) => crosses(box) || (Math.abs(box.x0 - gutter.left) < 2 && box.x1 > x1 + bodySize * 3));
  const isText = (l: PdfLine) => Math.abs(l.runs[0]!.size - bodySize) < 0.3 && l.box.x1 - l.box.x0 > (x0 - gutter.left) * 0.75;
  const prose = lines.filter((l, i) => !isWide[i] && (isText(l) || isInBlock(l, lines, gutter)));
  const proseIn = ({ y0, y1 }: Span) => prose.filter((l) => middle(l) > y0 && middle(l) < y1);
  const isClear = (span: Span) => proseIn(span).length === 0;
  // Long cells can begin anywhere and go over the gutter, as no line of a column does.
  const isOverGutter = (span: Span) => proseIn(span).every(({ box }) => isOver(box));
  // The last line of a text that goes across can be as long as a line of a column.
  const hasColumns = (span: Span) => proseIn(span).length > 1;

  const across: Span[] = lines.filter((l, i) => isWide[i] && isClear(l.box)).map((l) => ({ y0: l.box.y0, y1: l.box.y1 }));
  const shapes = graphics.filter((g) => crosses(g.box));
  // The box of a stroke with corners can be far larger than what is printed, see `fitStroke`.
  across.push(...shapes.filter(({ kind, box }) => kind !== "stroke" && box.y1 - box.y0 > 4 && isClear(box)).map((g) => g.box));
  // Columns begin and end at the edges of the page, so what stands between lines set in from both is no part of them.
  const isSetIn = (rule: Box, span: Span) => rule.x0 > gutter.left + bodySize && rule.x1 < gutter.right - bodySize && proseIn(span).every(({ box }) => box.x0 > rule.x0 - 1 && box.x1 < rule.x1 + 1);
  // A table goes from the first to the last of its ruled lines.
  const rules = shapes.map((g) => g.box).filter((box) => box.y1 - box.y0 <= 4).sort((a, b) => a.y0 - b.y0);
  rules.forEach((rule, i) => {
    const next = rules.slice(i + 1).find((r) => Math.abs(r.x0 - rule.x0) < 3 && Math.abs(r.x1 - rule.x1) < 3);
    const between = next && { y0: rule.y0, y1: next.y1 };
    if (between && (isOverGutter(between) || isSetIn(rule, between)) && lines.some((l) => middle(l) > between.y0 && middle(l) < between.y1)) across.push(between);
  });

  across.push(...pairedSpans(lines, rules, gutter), ...markedSpans(lines, graphics, gutter));

  const spans: Span[] = [];
  for (const span of across.sort((a, b) => a.y0 - b.y0)) {
    const last = spans[spans.length - 1];
    if (last && !hasColumns({ y0: last.y1, y1: span.y0 })) last.y1 = Math.max(last.y1, span.y1);
    else spans.push({ ...span });
  }
  // The labels of a drawing stand above its caption, and the last line of a text can be short.
  if (spans[0] && !hasColumns({ y0: -Infinity, y1: spans[0].y0 })) spans[0].y0 = -Infinity;
  const down = [...lines].sort((a, b) => middle(a) - middle(b));
  for (const span of spans) for (const line of down) {
    // A short caption stands a little further below.
    const isNext = middle(line) > span.y1 && line.runs[0]!.baseline - span.y1 < bodySize * (opensCaption(textOf(line)) ? 2.5 : 1.1);
    if (isNext && !lines.some((l) => l !== line && l.box.y1 > middle(line) && l.box.y0 < middle(line))) span.y1 = line.box.y1;
  }
  return spans;
}
