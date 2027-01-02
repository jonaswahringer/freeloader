import type { Picture } from "../../format/schema.ts";
import { captionType, isCaptionLabel, opensCaption, opensTableCaption } from "../caption.ts";
import type { Box, PdfGraphic } from "./engine.ts";
import { isLanguageTag } from "./code.ts";
import { findContents, LEADER } from "./contents.ts";
import type { Cell } from "./cells.ts";
import { countWords, type Column, type Metrics, type Row } from "./layout.ts";
import { isAsLarge, markFigures, markFigureText } from "./figures.ts";
import { findCounted, findPrograms } from "./programs.ts";
import { mostCommonNear } from "./statistics.ts";
import { findTables, type Table } from "./tables.ts";

export type Zone =
  | { type: "text" }
  | { type: "note" }
  /** `level` is 1 for the outermost, and missing when only the type tells headings apart. */
  | { type: "heading"; id: number; level: number | undefined }
  /** Words in a drawing. They are lost when the drawing isn't found. */
  | { type: "figure"; lost?: true }
  | { type: "caption"; of: "figure" | "table" | "listing" | "note"; picture?: Picture }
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
  markCaptions(column, zones, metrics, claim);
  markFigureText(column, zones, metrics, claim);
  for (const row of findContents(column)) claim(rows.indexOf(row), { type: "contents" });
  // Nobody can read a table as small as the numbers along the axes of a chart.
  const tables = findTables(rows, graphics, width, (row) => zones[rows.indexOf(row)] === TEXT && row.size > metrics.bodySize * 0.45);
  for (const table of tables) for (const row of table.printed) claim(rows.indexOf(row), { type: "table", table });
  for (const { printed } of tables) markSmallPrint(rows, zones, rows.indexOf(printed[printed.length - 1]!), metrics, claim);
  // A drawing that text follows has its caption above it.
  zones.forEach((zone, i) => { if (zone.type === "figure") markSmallPrint(rows, zones, i, metrics, claim); });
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

export type Claim = (index: number, zone: Zone) => void;

/** Whether a row's middle is within a shape's vertical extent. */
function inside(row: Row, box: Box): boolean {
  const middle = row.baseline - row.size * 0.3;
  return middle > box.y0 && middle < box.y1;
}

function markNotes({ page, rows, graphics, left, right }: Column, { bodySize: usual, leading }: Metrics, claim: Claim): void {
  // A list of the authors or an appendix can be in small type as a whole.
  const hasText = rows.some((r) => r.size > usual - 0.7 && countWords(r) > 3);
  const bodySize = hasText ? usual : Math.min(usual, mostCommonNear(rows, (r) => r.size, 0.25, (r) => r.text.length) ?? usual);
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

function markCaptions({ rows, graphics, left, right }: Column, zones: readonly Zone[], { bodySize }: Metrics, claim: Claim): void {
  // A table begins with a line, and can be as small as its caption.
  const rules = graphics.map((g) => g.box).filter((b) => b.y1 - b.y0 < 2 && b.x1 - b.x0 > (right - left) * 0.3);
  const goesOn = (a: Row, b: Row) => continuesCaption(a, b) && !rules.some((rule) => rule.y0 > a.baseline && rule.y1 < b.baseline - b.size * 0.5);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (zones[i]!.type !== "text") continue;
    const labelIsBold = row.cells[0]!.pieces.find((p) => p.text.trim())?.strong ?? false;
    // In the size of the text, "Example 2.3" opens a paragraph, as a theorem does.
    let of = row.size < bodySize * 0.95 || (labelIsBold && !row.bold && !/^example/i.test(row.text)) ? captionType(row.text) : undefined;
    // A bold line in small type directly above code is its caption, numbered or not.
    if (!of && row.bold && row.size < bodySize * 0.95) {
      let next = i + 1;
      while (rows[next] && zones[next]!.type === "text" && goesOn(rows[next - 1]!, rows[next]!)) next++;
      if (zones[next]?.type === "code" && rows[next]!.top - rows[next - 1]!.bottom < bodySize * 2) of = "listing";
    }
    if (!of) continue;
    // One object for all its rows, which tells it from a caption right below it.
    const zone: Zone = { type: "caption", of };
    claim(i, zone);
    const isBelowLabel = (next: Row) => isCaptionLabel(row.text) && next.cells.length === 1 && next.size < row.size + 0.15 && next.baseline - row.baseline < row.size * 1.8;
    if (rows[i + 1] && zones[i + 1]!.type === "text" && isBelowLabel(rows[i + 1]!)) claim(++i, zone);
    while (rows[i + 1] && zones[i + 1]!.type === "text" && goesOn(rows[i]!, rows[i + 1]!)) claim(++i, zone);
  }
}

/** Small print right below a table or a drawing says how to read it, as its caption does. */
function markSmallPrint(rows: readonly Row[], zones: readonly Zone[], last: number, { bodySize }: Metrics, claim: Claim): void {
  const zone: Zone = { type: "caption", of: "note" };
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
    for (let n = i + 1; isNext(n) && isSentences(rows[n]!) && rows[n]!.x1 < rows[n - 1]!.x1 + row.size * 3; n++) claim(n, zone);
  });
}

function continuesCaption(a: Row, b: Row): boolean {
  // "The same as in" can go on with "Figure 2 but larger" on the next line.
  const isNext = captionType(b.text) !== undefined && (opensCaption(b.text) || /[.:!?]\s*$/.test(a.text));
  return isAsLarge(a, b) && isSentences(b) && b.baseline - a.baseline < a.size * 1.6 && !isNext;
}

/** In a justified line, the space after a sentence can be as wide as that between two cells. */
const isSentences = ({ cells }: Row) => cells.slice(0, -1).every((cell) => /\p{L}{2}.*[.:?!]$/u.test(cell.text.trim()));
