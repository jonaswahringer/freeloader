import type { Picture } from "../../format/schema.ts";
import { captionType, isCaptionLabel, opensCaption, opensTableCaption } from "../caption.ts";
import type { Box, PdfGraphic } from "./engine.ts";
import { findContents, LEADER } from "./contents.ts";
import type { Cell } from "./cells.ts";
import { countWords, type Column, type Metrics, type Row } from "./layout.ts";
import { findCounted, findPrograms } from "./programs.ts";
import { fitStroke } from "./strokes.ts";
import { findTables, type Table } from "./tables.ts";

export type Zone =
  | { type: "text" }
  | { type: "note" }
  /** `level` is 1 for the outermost, and missing when only the type tells headings apart. */
  | { type: "heading"; id: number; level: number | undefined }
  /** Words in a drawing. They are lost when the drawing isn't found. */
  | { type: "figure"; lost?: true }
  | { type: "caption"; of: "figure" | "table" | "listing"; picture?: Picture }
  /** Everything a formula is printed in. `label` is the row with its number, if it has one. */
  | { type: "equation"; id: number; label: Row | undefined; picture: Picture }
  | { type: "code"; id: number }
  /** A program in words, with signs and indents but no type of its own. */
  | { type: "program"; id: number }
  | { type: "box"; id: number }
  | { type: "quote"; id: number }
  | { type: "contents" }
  | { type: "table"; table: Table };

const TEXT: Zone = { type: "text" };

/**
 * Says for each row what it is part of, from what is drawn around it: a tinted
 * panel, ruled lines, a bar at the left, a short rule above the footnotes.
 */
export function findZones(column: Column, metrics: Metrics): Zone[] {
  const { rows, graphics } = column;
  const width = column.right - column.left;
  const zones: Zone[] = rows.map(() => TEXT);
  const claim = (i: number, zone: Zone) => { if (zones[i] === TEXT) zones[i] = zone; };

  markNotes(column, metrics, claim);
  [...findPrograms(rows, graphics, width), ...findCounted(rows, metrics.bodySize)].forEach(({ title, steps }, id) => {
    const zone: Zone = { type: "caption", of: "listing" };
    for (const row of title) claim(rows.indexOf(row), zone);
    for (const row of steps) claim(rows.indexOf(row), { type: "program", id });
  });
  markFigures(column, metrics, claim);
  markPanels(rows, graphics, width, metrics, claim);
  markCode(rows, zones, metrics, claim);
  markCaptions(rows, zones, metrics, claim);
  markFigureText(rows, zones, metrics, claim);
  for (const row of findContents(column)) claim(rows.indexOf(row), { type: "contents" });
  // Nobody can read a table as small as the numbers along the axes of a chart.
  const tables = findTables(rows, graphics, width, (row) => zones[rows.indexOf(row)] === TEXT && row.size > metrics.bodySize * 0.45);
  for (const table of tables) for (const row of table.printed) claim(rows.indexOf(row), { type: "table", table });
  for (const { printed } of tables) markTableNotes(rows, zones, rows.indexOf(printed[printed.length - 1]!), metrics, claim);
  markTextCaptions(rows, zones, metrics, claim);
  graphics.forEach((g, id) => {
    if (g.kind === "image" || g.box.x1 - g.box.x0 > 4 || g.box.y1 - g.box.y0 < metrics.bodySize * 1.5) return;
    rows.forEach((row, i) => {
      if (inside(row, g.box) && row.x0 > column.left + metrics.bodySize * 0.5 && row.x0 > g.box.x1 && row.x0 < g.box.x1 + metrics.bodySize * 2.5 && row.size > metrics.bodySize * 0.85) claim(i, { type: "quote", id });
    });
  });
  return zones;
}

export const LIST_MARKER = /^\s*(?:([•◦▪‣●○■])|(\d{1,3}|[a-z])([.)]))(?=\s|$)/;
const EQUATION_LABEL = /^\((?:[A-Z]\.?)?\d+(?:\.\d+)*[a-z]?\)$/;

/** The number at the right edge that names a formula. Beside a tall one it can be alone in its row. */
export function equationLabel(row: Row, column: Column): Cell | undefined {
  const last = row.cells[row.cells.length - 1]!;
  if (!EQUATION_LABEL.test(last.text.trim())) return undefined;
  return row.cells.length > 1 || last.box.x0 > (column.left + column.right) / 2 ? last : undefined;
}

type Claim = (index: number, zone: Zone) => void;

/** Whether a row's middle is within a shape's vertical extent. */
function inside(row: Row, box: Box): boolean {
  const middle = row.baseline - row.size * 0.3;
  return middle > box.y0 && middle < box.y1;
}

function markNotes({ page, rows, graphics, left, right }: Column, { bodySize, leading }: Metrics, claim: Claim): void {
  const isSmaller = (r: Row) => r.size < bodySize - 0.7;
  const isSmall = (r: Row) => r.size < bodySize * 0.87;
  // Everything from the first note to the foot of the column is small print.
  const isFoot = (from: number, test = isSmaller) => from >= 0 && rows.slice(from).every((r) => test(r) && !r.mono && captionType(r.text) === undefined && !LEADER.test(r.text));
  const lines = graphics.filter((g) => g.kind !== "image" && g.box.y1 - g.box.y0 < 4 && g.box.x1 - g.box.x0 > bodySize);
  const isRule = ({ box }: PdfGraphic) => box.x0 < left + 4 && box.x1 > left && box.x1 - box.x0 < (right - left) * 0.5;
  // Lines side by side, or with others below them, are in a table.
  const rules = lines.filter((g) => isRule(g) && !lines.some((other) => other !== g && other.box.y0 > g.box.y0 - 1));
  let start = -1;
  for (const rule of rules) {
    const at = rows.findIndex((r) => r.top > rule.box.y0 - 2 && isSmaller(r));
    if (isFoot(at) && rows[at]!.top - rule.box.y1 < bodySize * 2) start = at;
  }
  // Without a rule, notes are the small rows at the foot that open with a raised number, or stand far below the text.
  if (start < 0) {
    const first = (test: (r: Row) => boolean) => { let i = rows.length; while (i > 0 && isFoot(i - 1, test)) i--; return i; };
    const small = first(isSmall);
    start = rows.findIndex((r, n) => n >= small && noteMarker(r) !== undefined);
    const smaller = first(isSmaller);
    const gap = smaller > 0 && smaller < rows.length ? rows[smaller]!.baseline - rows[smaller - 1]!.baseline : 0;
    const isApart = (spaces: number) => gap > leading * bodySize * spaces;
    // The first page has notes on the authors and on who may copy the text, and in others some are marked. More of them list where authors work.
    const marked = rows.slice(smaller).filter((row) => noteMarker(row) !== undefined).length;
    const isBelowText = rows.slice(0, smaller).filter((row) => !isSmaller(row) && countWords(row) > 2).length > 3;
    const count = rows.length - smaller;
    if (start < 0 && ((isApart(1.8) && count < 5) || (isApart(1.5) && count < 16 && isBelowText && (page === 1 || (marked > 0 && marked < 5))))) start = smaller;
  }
  if (start < 0) return;
  for (let i = start; i < rows.length; i++) claim(i, { type: "note" });
}

/** The marker a footnote opens with: a number or sign, raised or in a smaller size. */
export function noteMarker(row: Row): string | undefined {
  const [first, second] = row.cells.flatMap((c) => c.pieces);
  const text = first?.text.trim() ?? "";
  if (!first || !/^(\d{1,3}|[*†‡§¶])$/.test(text)) return undefined;
  return first.script === "superscript" || first.size < row.size - 0.3 || (second !== undefined && first.size < second.size) ? text : undefined;
}

function markPanels(rows: readonly Row[], graphics: readonly PdfGraphic[], width: number, { bodySize }: Metrics, claim: Claim): void {
  const isPanel = ({ kind, box }: PdfGraphic) => kind === "fill" && box.x1 - box.x0 >= width * 0.6 && box.y1 - box.y0 > bodySize * 0.4;
  const panels = findPanels(graphics.map((g) => (isPanel(g) ? g.box : undefined)));
  graphics.forEach((g, i) => {
    const id = panels[i];
    if (id === undefined) return;
    const within = rows.map((r, i) => ({ r, i })).filter(({ r }) => inside(r, g.box));
    if (within.length === 0) return;
    if (within.some(({ r }) => r.mono) && within.every(({ r }) => r.mono || isLanguageTag(r))) {
      for (const { i } of within) claim(i, { type: "code", id });
    } else if (within.every(({ r }) => r.size > bodySize * 0.78) && within.some(({ r }) => r.size > bodySize * 0.87)) {
      for (const { i } of within) claim(i, { type: "box", id });
    }
  });
}

/**
 * The panel each shape is part of, named by its first shape. LaTeX paints the background
 * of a listing in one strip per line, which touch and are equally wide.
 */
function findPanels(shapes: readonly (Box | undefined)[]): (number | undefined)[] {
  const TOUCHING = 1;
  const panels: (number | undefined)[] = shapes.map(() => undefined);
  const lowest: { id: number; box: Box }[] = [];
  const down = shapes.flatMap((box, id) => (box ? [{ id, box }] : [])).sort((a, b) => a.box.y0 - b.box.y0);
  for (const { id, box } of down) {
    const above = lowest.find((l) => Math.abs(l.box.y1 - box.y0) < TOUCHING && Math.abs(l.box.x0 - box.x0) < TOUCHING && Math.abs(l.box.x1 - box.x1) < TOUCHING);
    if (above) above.box = box;
    else lowest.push({ id, box });
    panels[id] = above?.id ?? id;
  }
  return panels;
}

export function isLanguageTag(row: Row): boolean {
  return !row.mono && row.cells.length === 1 && /^[a-z][a-z0-9+#]{0,14}$/i.test(row.text.trim());
}

/** Code without a panel: monospaced rows in a row, or one that stands apart from the text. */
function markCode(rows: readonly Row[], zones: readonly Zone[], { bodySize, leading }: Metrics, claim: Claim): void {
  const loose = rows.map((row, i) => zones[i]!.type === "text" && row.mono);
  const isApart = (a: Row | undefined, b: Row | undefined) => !a || !b || b.baseline - a.baseline > leading * bodySize * 1.15;
  let start = 0;
  rows.forEach((row, i) => {
    if (!loose[i]) return;
    if (!loose[i - 1]) start = i;
    // Panels use their index as id, so negative ids are free.
    if (loose[i - 1] || loose[i + 1] || (isApart(rows[i - 1], row) && isApart(row, rows[i + 1]))) claim(i, { type: "code", id: -1 - start });
  });
}

/**
 * A caption under a drawing, in the size of the text, and the words inside the
 * drawing. Text above the drawing stays, however short its last line is. The
 * drawing's white background isn't a panel. A frame with nothing but text in it
 * isn't a drawing, whatever its caption calls it.
 */
function markFigures({ rows, graphics, left, right }: Column, { bodySize, leading }: Metrics, claim: Claim): void {
  const isBody = (r: Row) => Math.abs(r.size - bodySize) < 0.3 && !r.bold && r.x0 < left + bodySize * 2;
  // Text beside a figure is narrow, and the last line of a paragraph is short.
  const isLong = (r: Row) => isBody(r) && r.x1 - r.x0 > (right - left) * 0.5 && countWords(r) > 3;
  const isEnd = (r: Row, above: Row | undefined) => above !== undefined && isLong(above) && isBody(r) && countWords(r) > 0 && Math.abs(r.x0 - left) < 1 && r.baseline - above.baseline < leading * bodySize * 1.2;
  const prose = new Set(rows.filter((r, i) => isLong(r) || isEnd(r, rows[i - 1])));
  const isProse = (r: Row) => prose.has(r);
  rows.forEach((caption, i) => {
    const above = rows[i - 1];
    const apart = !above || caption.baseline - above.baseline > leading * bodySize * 1.2 || !isProse(above);
    if (!apart || !opensCaption(caption.text) || captionType(caption.text) !== "figure") return;
    const floor = rows.slice(0, i).filter(isProse).at(-1)?.baseline ?? 0;
    const shapes = shapesAbove(graphics, rows, { x0: left, x1: right, y0: floor, y1: caption.top }, bodySize);
    if (shapes.length === 0) return;
    // How far a stroke that was made to fit goes up is a guess.
    const exact = shapes.filter((g) => graphics.includes(g));
    const top = Math.min(...(exact.length > 0 ? exact : shapes).map((g) => g.box.y0));
    let first = i;
    while (first > 0 && rows[first - 1]!.baseline > floor && rows[first - 1]!.baseline - rows[first - 1]!.size * 0.3 > top - bodySize * 0.5) first--;
    const isText = isFrame(shapes.filter((g) => g.box.x1 > left && g.box.x0 < right)) && readsAsText(rows.slice(first, i));
    // In small type, that of a chart between two lines is no listing.
    if (isText && caption.size < bodySize * 0.95) return;
    if (!isText) for (let n = first; n < i; n++) claim(n, { type: "figure" });
    // Under text, it is a caption like that of a listing.
    const zone: Zone = { type: "caption", of: isText ? "listing" : "figure" };
    claim(i, zone);
    for (let n = i + 1; rows[n] && isAsLarge(rows[n]!, caption) && rows[n]!.baseline - rows[n - 1]!.baseline < leading * bodySize * 1.2 && !opensCaption(rows[n]!.text); n++) claim(n, zone);
  });
}

/** Goes up from the caption through all shapes that follow each other without a gap for a line of text. The labels of a drawing can stand in one. */
function shapesAbove(graphics: readonly PdfGraphic[], rows: readonly Row[], place: Box, bodySize: number): PdfGraphic[] {
  const above = graphics.map((g) => fitStroke(g, place)).filter(({ box }) => box.y0 > place.y0 && box.y1 < place.y1 + bodySize).sort((a, b) => b.box.y1 - a.box.y1);
  const shapes: PdfGraphic[] = [];
  let top = place.y1;
  for (const shape of above) {
    const gap = { ...place, y0: shape.box.y1, y1: top };
    const isNext = shape.box.y1 > top - bodySize * (shapes.length === 0 ? 4 : 1);
    // A table ends with a line, and has words above it that are none of a drawing. A frame has a drawing right above its line.
    const isFoot = isRule(shape.box, place) && !above.some(({ box }) => Math.min(box.x1 - box.x0, box.y1 - box.y0) > bodySize && Math.abs(box.y1 - shape.box.y1) < bodySize);
    if (!isNext && isFoot) break;
    if (isNext || areLabels(rows.filter((row) => row.baseline > gap.y0 && row.baseline < gap.y1), gap, bodySize)) top = shapes.push(shape) === 1 ? shape.box.y0 : Math.min(top, shape.box.y0);
  }
  return shapes;
}

const isRule = (box: Box, { x0, x1 }: Box) => box.y1 - box.y0 < 2 && box.x1 - box.x0 > (x1 - x0) * 0.3;

/** Whether all that stands between two drawings, or under one, are its labels: the numbers and the name of an axis, or what a part of it shows, as in "(a) Before the change". */
function areLabels(rows: readonly Row[], { x0, x1, y0, y1 }: Box, bodySize: number): boolean {
  const edges = [y0, ...rows.map((row) => row.baseline), y1];
  const isShort = (row: Row) => row.cells.every(({ box }) => box.x1 - box.x0 < (x1 - x0) * 0.4);
  const isName = /^\(?[a-z]\)\s/i.test(rows[0]?.text ?? "") && rows.every((row) => row.size < bodySize * 0.95);
  return rows.length > 0 && rows.length < 4 && (isName || rows.every(isShort)) && !rows.some((row) => captionType(row.text)) && edges.every((y, i) => i === 0 || y - edges[i - 1]! < bodySize * 3);
}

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

function markCaptions(rows: readonly Row[], zones: readonly Zone[], { bodySize }: Metrics, claim: Claim): void {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (zones[i]!.type !== "text") continue;
    const labelIsBold = row.cells[0]!.pieces.find((p) => p.text.trim())?.strong ?? false;
    // In the size of the text, "Example 2.3" opens a paragraph, as a theorem does.
    let of = row.size < bodySize * 0.95 || (labelIsBold && !row.bold && !/^example/i.test(row.text)) ? captionType(row.text) : undefined;
    // A bold line in small type directly above code is its caption, numbered or not.
    if (!of && row.bold && row.size < bodySize * 0.95) {
      let next = i + 1;
      while (rows[next] && zones[next]!.type === "text" && continuesCaption(rows[next - 1]!, rows[next]!)) next++;
      if (zones[next]?.type === "code" && rows[next]!.top - rows[next - 1]!.bottom < bodySize * 2) of = "listing";
    }
    if (!of) continue;
    // One object for all its rows, which tells it from a caption right below it.
    const zone: Zone = { type: "caption", of };
    claim(i, zone);
    const isBelowLabel = (next: Row) => isCaptionLabel(row.text) && next.cells.length === 1 && next.size < row.size + 0.15 && next.baseline - row.baseline < row.size * 1.8;
    if (rows[i + 1] && zones[i + 1]!.type === "text" && isBelowLabel(rows[i + 1]!)) claim(++i, zone);
    while (rows[i + 1] && zones[i + 1]!.type === "text" && continuesCaption(rows[i]!, rows[i + 1]!)) claim(++i, zone);
  }
}

/** Small print right below a table says how to read it, as its caption does. */
function markTableNotes(rows: readonly Row[], zones: readonly Zone[], last: number, { bodySize }: Metrics, claim: Claim): void {
  const zone: Zone = { type: "caption", of: "table" };
  for (let i = last + 1; zones[i] === TEXT && rows[i]!.size < bodySize * 0.95 && captionType(rows[i]!.text) === undefined; i++) {
    const [row, above] = [rows[i]!, rows[i - 1]!];
    if (row.baseline - above.baseline > row.size * (i === last + 1 ? 3 : 1.8) || !(i === last + 1 || isAsLarge(row, above))) return;
    claim(i, zone);
  }
}

/** A caption in the size of the text, apart from the text above it: that of a table, or of a figure whose drawing was not found. */
function markTextCaptions(rows: readonly Row[], zones: readonly Zone[], { leading }: Metrics, claim: Claim): void {
  const isNext = (i: number) => zones[i]?.type === "text" && isAsLarge(rows[i]!, rows[i - 1]!) && rows[i]!.baseline - rows[i - 1]!.baseline < leading * rows[i]!.size * 1.2;
  rows.forEach((row, i) => {
    const of = opensTableCaption(row.text) ? "table" : opensCaption(row.text) ? "figure" : undefined;
    if (!of || zones[i]!.type !== "text" || (i > 0 && isNext(i))) return;
    const zone: Zone = { type: "caption", of };
    claim(i, zone);
    // A short line is the last one.
    for (let n = i + 1; isNext(n) && rows[n]!.x1 < rows[n - 1]!.x1 + row.size * 3; n++) claim(n, zone);
  });
}

/** The size of a line is that of most of its letters, which fonts of one size round in their own way. */
const isAsLarge = (a: Row, b: Row) => Math.abs(a.size - b.size) < 0.25;

function continuesCaption(a: Row, b: Row): boolean {
  // "The same as in" can go on with "Figure 2 but larger" on the next line.
  const isNext = captionType(b.text) !== undefined && (opensCaption(b.text) || /[.:!?]\s*$/.test(a.text));
  return isAsLarge(a, b) && isSentences(b) && b.baseline - a.baseline < a.size * 1.6 && !isNext;
}

/** In a justified line, the space after a sentence can be as wide as that between two cells. */
const isSentences = ({ cells }: Row) => cells.slice(0, -1).every((cell) => /\p{L}{2}.*[.:?!]$/u.test(cell.text.trim()));

/** Words drawn inside a figure: the small rows directly above its caption, or above what is drawn there. */
function markFigureText(rows: readonly Row[], zones: readonly Zone[], { bodySize }: Metrics, claim: Claim): void {
  rows.forEach((_, i) => {
    const zone = zones[i]!;
    const before = zones[i - 1];
    if (zone.type !== "caption" || zone.of !== "figure" || before === undefined || before.type === "caption") return;
    let at = i - 1;
    while (zones[at]?.type === "figure") at--;
    while (at >= 0 && zones[at] === TEXT && rows[at]!.size < bodySize * 0.8) claim(at--, { type: "figure" });
    // A chart's title is larger than its labels, and bold.
    if (at >= 0 && at < i - 1 && zones[at] === TEXT && rows[at]!.bold && rows[at]!.size < bodySize) claim(at, { type: "figure" });
  });
}
