import { captionType, opensCaption } from "../caption.ts";
import { isLanguageTag } from "./code.ts";
import type { Box, PdfGraphic } from "./engine.ts";
import { countWords, type Column, type Metrics, type Row } from "./layout.ts";
import { fitStroke } from "./strokes.ts";
import type { Claim, Zone } from "./zones.ts";

/** The size of a line is that of most of its letters, which fonts of one size round in their own way. */
export const isAsLarge = (a: Row, b: Row) => Math.abs(a.size - b.size) < 0.25;

/**
 * A caption under or above a drawing, in the size of the text, and the words inside
 * the drawing. Text above the drawing stays, however short its last line is. The
 * drawing's white background isn't a panel. A frame with nothing but text in it
 * isn't a drawing, whatever its caption calls it.
 */
export function markFigures({ rows, graphics, left, right }: Column, { bodySize, leading }: Metrics, claim: Claim): void {
  const isBody = (r: Row) => Math.abs(r.size - bodySize) < 0.3 && !r.bold && r.x0 < left + bodySize * 2;
  // Text beside a figure is narrow, and the last line of a paragraph is short.
  const names = new Set(rows.filter((r, i) => namesParts(r) || (r.cells.length > 1 && rows[i - 1] && namesParts(rows[i - 1]!) && r.baseline - rows[i - 1]!.baseline < r.size * 1.5)));
  // Words in a justified line can stand as far apart as cells do, but not many of them.
  const isLong = (r: Row) => isBody(r) && !names.has(r) && r.cells.length < 5 && r.x1 - r.x0 > (right - left) * 0.5 && countWords(r) > 3;
  const isEnd = (r: Row, above: Row | undefined) => above !== undefined && isLong(above) && isBody(r) && countWords(r) > 0 && Math.abs(r.x0 - left) < 1 && r.baseline - above.baseline < leading * bodySize * 1.2;
  const prose = new Set(rows.filter((r, i) => isLong(r) || isEnd(r, rows[i - 1])));
  const isProse = (r: Row) => prose.has(r);
  const isNext = (r: Row, above: Row) => isAsLarge(r, above) && r.baseline - above.baseline < leading * bodySize * 1.2;
  // "The same as in" can go on with "Figure 2. Dots are" on the next line.
  const opensHere = (r: Row, above: Row | undefined) => opensCaption(r.text) && !(above && isNext(r, above) && countWords(above) > 3 && /[\p{L},]\s*$/u.test(above.text));
  /** Claims the caption that begins here, and says where it ends. */
  const claimCaption = (at: number, of: "figure" | "listing"): number => {
    const zone: Zone = { type: "caption", of };
    claim(at, zone);
    let n = at + 1;
    while (rows[n] && isAsLarge(rows[n]!, rows[at]!) && rows[n]!.baseline - rows[n - 1]!.baseline < leading * bodySize * 1.2 && !opensHere(rows[n]!, rows[n - 1])) claim(n++, zone);
    return n;
  };
  rows.forEach((caption, i) => {
    const above = rows[i - 1];
    const apart = !above || caption.baseline - above.baseline > leading * bodySize * 1.2 || !isProse(above);
    if (!apart || !opensHere(caption, above) || captionType(caption.text) !== "figure") return;
    const floor = rows.slice(0, i).filter(isProse).at(-1)?.baseline ?? 0;
    const shapes = drawnAbove(i, floor);
    if (shapes.length === 0) {
      const last = lastBelow(i);
      if (last === undefined) return;
      for (let n = claimCaption(i, "figure"); n <= last; n++) claim(n, { type: "figure" });
      return;
    }
    const top = topOf(shapes, graphics);
    let first = i;
    while (first > 0 && rows[first - 1]!.baseline > floor && rows[first - 1]!.baseline - rows[first - 1]!.size * 0.3 > top - bodySize * 0.5) first--;
    const isText = isFrame(shapes.filter((g) => g.box.x1 > left && g.box.x0 < right)) && readsAsText(rows.slice(first, i));
    // In small type, that of a chart between two lines is no listing.
    if (isText && caption.size < bodySize * 0.95) return;
    if (!isText) for (let n = first; n < i; n++) claim(n, { type: "figure" });
    // Under text, it is a caption like that of a listing.
    claimCaption(i, isText ? "listing" : "figure");
  });

  /** The shapes of the drawing above a caption. Some charts have their numbers between the two, in rows of cells. */
  function drawnAbove(caption: number, floor: number): PdfGraphic[] {
    const shapesOver = (row: Row) => shapesAbove(graphics, rows, { x0: left, x1: right, y0: floor, y1: row.top }, bodySize);
    const shapes = shapesOver(rows[caption]!);
    let at = caption;
    let over = shapes;
    while (over.length === 0 && at > 0 && rows[at - 1]!.baseline > floor && rows[at - 1]!.cells.length > 2) over = shapesOver(rows[--at]!);
    return at < caption && isFrame(over) ? shapes : over;
  }

  /** The last row of the drawing below a caption. One with a caption below it belongs to that. */
  function lastBelow(caption: number): number | undefined {
    const end = rows.findIndex((row, n) => n > caption && (!isAsLarge(row, rows[caption]!) || row.baseline - rows[n - 1]!.baseline > leading * bodySize * 1.2));
    const next = rows.findIndex((row, n) => n >= end && (isProse(row) || opensCaption(row.text)));
    if (end < 0 || (next >= 0 && !isProse(rows[next]!))) return undefined;
    const until = next < 0 ? rows.length : next;
    const place = turn({ x0: left, x1: right, y0: rows[end - 1]!.bottom, y1: rows[next]?.top ?? Infinity });
    const turned = graphics.map((g) => ({ ...g, box: turn(g.box) }));
    const shapes = shapesAbove(turned, rows.slice(end, until).map((row) => ({ ...row, baseline: -row.top })).reverse(), place, bodySize);
    if (shapes.length === 0) return undefined;
    const bottom = -topOf(shapes, turned);
    let last = end - 1;
    // In the size of the text, only the row right below the drawing can name its parts or, in the middle, an axis. What opens at the edge is text.
    const [from, to] = [Math.min(...shapes.map((g) => g.box.x0)), Math.max(...shapes.map((g) => g.box.x1))];
    const isInMiddle = (row: Row) => row.cells.length > 1 || Math.abs(row.x0 + row.x1 - from - to) < bodySize * 4;
    const isOfDrawing = (row: Row, above: number) => row.size < bodySize * 0.95 || (above < bottom && row.x0 > left + bodySize && isInMiddle(row));
    const isLabel = (row: Row, above: number) => row.baseline - Math.max(bottom, above) < bodySize * 2.5 && !row.bold && isShort(row, place) && isOfDrawing(row, above);
    while (last + 1 < until && (rows[last + 1]!.top < bottom || isLabel(rows[last + 1]!, rows[last]!.baseline))) last++;
    return last >= end ? last : undefined;
  }
}

/** Upside down, so that what stands below can be searched like what stands above. */
const turn = ({ x0, x1, y0, y1 }: Box): Box => ({ x0, x1, y0: -y1, y1: -y0 });

/** Where the highest of the shapes begins. How far a stroke that was made to fit goes up is a guess. */
function topOf(shapes: readonly PdfGraphic[], graphics: readonly PdfGraphic[]): number {
  const exact = shapes.filter((g) => graphics.includes(g));
  return Math.min(...(exact.length > 0 ? exact : shapes).map((g) => g.box.y0));
}

/** Goes up from the caption through all shapes that follow each other without a gap for a line of text. The labels of a drawing can stand in one. */
function shapesAbove(graphics: readonly PdfGraphic[], rows: readonly Row[], place: Box, bodySize: number): PdfGraphic[] {
  // An underscore in a label can be drawn as well.
  const isSpeck = ({ x0, y0, x1, y1 }: Box) => Math.max(x1 - x0, y1 - y0) < bodySize * 0.5;
  const above = graphics.map((g) => fitStroke(g, place)).filter(({ box }) => box.y0 > place.y0 && box.y1 < place.y1 + bodySize && !isSpeck(box)).sort((a, b) => b.box.y1 - a.box.y1);
  const tables = tablesAbovePictures(graphics, bodySize);
  const shapes: PdfGraphic[] = [];
  let top = place.y1;
  for (const shape of above) {
    const gap = { ...place, y0: shape.box.y1, y1: top };
    const isNext = shape.box.y1 > top - bodySize * (shapes.length === 0 ? 4 : 1);
    // A table ends with a line, and has words above it that are none of a drawing. A frame has a drawing right above its line.
    const isFoot = isRule(shape.box, place) && !above.some(({ box }) => Math.min(box.x1 - box.x0, box.y1 - box.y0) > bodySize && Math.abs(box.y1 - shape.box.y1) < bodySize);
    if ((!isNext && isFoot) || tables.some((table) => shape.box.y1 > table.y0 && shape.box.y1 < table.y1 + 1)) break;
    if (isNext || areLabels(rows.filter((row) => row.baseline > gap.y0 && row.baseline < gap.y1), gap, bodySize)) top = shapes.push(shape) === 1 ? shape.box.y0 : Math.min(top, shape.box.y0);
  }
  return shapes;
}

/** A table can end right above a picture: three lines or more with the same ends, from the first to the last. */
function tablesAbovePictures(graphics: readonly PdfGraphic[], bodySize: number): Box[] {
  const rules = graphics.map((g) => g.box).filter((b) => b.y1 - b.y0 < 2 && b.x1 - b.x0 > bodySize * 5);
  const pictures = graphics.filter((g) => g.kind === "image" && g.box.y1 - g.box.y0 > bodySize * 2);
  return pictures.flatMap(({ box }) => {
    const last = rules.find((rule) => box.y0 > rule.y0 && box.y0 < rule.y1 + bodySize && box.x0 > rule.x0 - bodySize && box.x1 < rule.x1 + bodySize);
    const table = last ? rules.filter((rule) => rule.y1 <= last.y1 && Math.abs(rule.x0 - last.x0) < 1 && Math.abs(rule.x1 - last.x1) < 1) : [];
    const y0 = Math.min(...table.map((rule) => rule.y0));
    // A frame around another picture is none.
    return table.length > 2 && !pictures.some((g) => g.box.y0 > y0 && g.box.y1 < box.y0) ? [{ ...last!, y0 }] : [];
  });
}

const isRule = (box: Box, { x0, x1 }: Box) => box.y1 - box.y0 < 2 && box.x1 - box.x0 > (x1 - x0) * 0.3;

const isShort = (row: Row, { x0, x1 }: Pick<Box, "x0" | "x1">) => row.cells.every(({ box }) => box.x1 - box.x0 < (x1 - x0) * 0.4);

/** Whether all that stands between two drawings, or under one, are its labels: the numbers and the name of an axis, or what a part of it shows, as in "(a) Before the change". */
function areLabels(rows: readonly Row[], { x0, x1, y0, y1 }: Box, bodySize: number): boolean {
  const edges = [y0, ...rows.map((row) => row.baseline), y1];
  const isName = /^\(?[a-z]\)\s/i.test(rows[0]?.text ?? "") && rows.every((row) => row.size < bodySize * 0.95);
  return rows.length > 0 && rows.length < 4 && (isName || rows.every((row) => isShort(row, { x0, x1 }))) && !rows.some((row) => captionType(row.text)) && edges.every((y, i) => i === 0 || y - edges[i - 1]! < bodySize * 3);
}

/** "(a) Before   (b) After": the names of drawings that stand side by side. */
const namesParts = ({ cells }: Row) => cells.length > 1 && cells.filter((cell) => /^\s*\([a-z]\)/i.test(cell.text)).length > 1;

/** Whether nothing is drawn but a background, in one piece or in strips, and lines around it. */
function isFrame(shapes: readonly PdfGraphic[]): boolean {
  const EDGE = 4;
  const x0 = Math.min(...shapes.map((g) => g.box.x0)), x1 = Math.max(...shapes.map((g) => g.box.x1));
  return shapes.length > 0 && shapes.every(({ kind, box }) => {
    const [atLeft, atRight] = [box.x0 - x0 < EDGE, x1 - box.x1 < EDGE];
    return kind !== "image" && ((atLeft && atRight) || ((atLeft || atRight) && box.x1 - box.x0 < EDGE));
  });
}

/** Code, or lines of words that follow each other. The labels of a drawing are short, or stand here and there. */
function readsAsText(rows: readonly Row[]): boolean {
  if (rows.every((r) => r.mono || isLanguageTag(r))) return rows.some((r) => r.mono);
  const ofWords = rows.filter((r) => countWords(r) > 1).length;
  return ofWords * 2 >= rows.length && rows.every((r, i) => i === 0 || r.baseline - rows[i - 1]!.baseline < r.size * 3);
}

/** Whether something is drawn right below a caption, from its first to its last row, and nothing right above it. */
function isAboveDrawing(first: Row, last: Row, graphics: readonly PdfGraphic[], bodySize: number): boolean {
  const isNear = (gap: number) => gap > -bodySize && gap < bodySize * 4;
  // A chart can be drawn in many small pieces.
  const isAbove = ({ box }: PdfGraphic) => box.y0 < first.top && box.y1 > first.top - bodySize * 4;
  return graphics.some(({ box }) => box.y1 - box.y0 > bodySize * 1.5 && isNear(box.y0 - last.bottom)) && !graphics.some(isAbove);
}

/** Words drawn inside a figure: the small rows directly above its caption, or above what is drawn there. */
export function markFigureText({ rows, graphics }: Column, zones: readonly Zone[], { bodySize }: Metrics, claim: Claim): void {
  const tables = tablesAbovePictures(graphics, bodySize);
  const isInTable = (row: Row) => tables.some((table) => row.baseline > table.y0 && row.baseline < table.y1);
  rows.forEach((_, i) => {
    const zone = zones[i]!;
    const before = zones[i - 1];
    if (zone.type !== "caption" || zone.of !== "figure" || before === undefined || before.type === "caption") return;
    if (before.type !== "figure" && isAboveDrawing(rows[i]!, rows[zones.lastIndexOf(zone)]!, graphics, bodySize)) return;
    let at = i - 1;
    while (zones[at]?.type === "figure") at--;
    while (at >= 0 && zones[at]?.type === "text" && rows[at]!.size < bodySize * 0.8 && !isInTable(rows[at]!)) claim(at--, { type: "figure" });
    // A chart's title is larger than its labels, and bold.
    if (at >= 0 && at < i - 1 && zones[at]?.type === "text" && rows[at]!.bold && rows[at]!.size < bodySize) claim(at, { type: "figure" });
  });
}
