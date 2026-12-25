import type { Picture } from "../../format/schema.ts";
import { splitCell, type Cell, type Column, type Metrics, type Row } from "./layout.ts";
import type { Element, Entry, TextLine } from "./elements.ts";
import { pieceText, trimPieces, type Piece } from "./text.ts";
import { equationLabel, isLanguageTag, LIST_MARKER, noteMarker, type Zone } from "./zones.ts";

export interface ColumnContent {
  elements: Element[];
  notes: Element[];
  figureLabels: number;
  ornaments: number;
}

const ORNAMENT = /^[⁂*•·✦✧❦❧~–—\s]{1,9}$/;
const LEADER = /(?:[·.…]\s*){5,}/;
/** In a list of contents a title can be so long that only a few dots have room. */
const ENTRY_END = /\s*(?:[·.…]\s*){5,}$|(?:\s[·.…]){2,}\s*$/;
const ATTRIBUTION = /^(?:—|–|--)\s*(?=\S)/;
/** A dash marks an entry only below an entry with another marker; elsewhere it is speech or a source. */
const DASH = /^\s*[–—-](?=\s)/;

/** Reads one column from top to bottom into elements. `zones` says what each row is part of. */
export function readColumn(column: Column, zones: readonly Zone[], metrics: Metrics): ColumnContent {
  return new Reader(column, zones, metrics).read();
}

class Reader {
  readonly #column: Column;
  readonly #m: Metrics;
  readonly #zones: readonly Zone[];
  readonly #out: ColumnContent = { elements: [], notes: [], figureLabels: 0, ornaments: 0 };
  #at = 0;

  constructor(column: Column, zones: readonly Zone[], metrics: Metrics) {
    this.#column = column;
    this.#m = metrics;
    this.#zones = zones;
  }

  read(): ColumnContent {
    // Notes are read on their own: they can be printed between other rows.
    this.#notes(this.#column.rows.filter((_, i) => this.#zones[i]!.type === "note"));
    while (this.#at < this.#column.rows.length) this.#next();
    return this.#out;
  }

  #row(offset = 0): Row | undefined {
    return this.#column.rows[this.#at + offset];
  }

  /** Takes the row here, then those after it while they pass, skipping notes. */
  #take(test: (row: Row, zone: Zone, previous: Row | undefined) => boolean): Row[] {
    const taken: Row[] = [];
    for (; this.#at < this.#column.rows.length; this.#at++) {
      const zone = this.#zones[this.#at]!;
      if (zone.type === "note") continue;
      if (!test(this.#row()!, zone, taken[taken.length - 1]) && taken.length > 0) break;
      taken.push(this.#row()!);
    }
    return taken;
  }

  #next(): void {
    const zone = this.#zones[this.#at]!;
    const same = (z: Zone) => z.type === zone.type && "id" in z && "id" in zone && z.id === zone.id;
    switch (zone.type) {
      case "note": this.#at++; return;
      case "figure": this.#at++; this.#out.figureLabels++; return;
      case "caption": {
        const rows = this.#take((_, z, last) => z === zone || (z.type === "caption" && last !== undefined && z.of === zone.of && this.#isNear(last, this.#row()!)));
        this.#push("caption", rows, [{ lines: rows.map(linesOf) }], { picture: zone.picture });
        return;
      }
      case "code": return this.#code(this.#take((_, z) => same(z)));
      case "box": return this.#box(this.#take((_, z) => same(z)));
      case "equation": return this.#equation(this.#take((_, z) => same(z)), zone.label, zone.picture);
      case "table": return this.#table(zone.id);
      case "quote": return this.#quote(this.#take((_, z) => same(z)));
      default: this.#text();
    }
  }

  #isNear(a: Row, b: Row): boolean {
    return b.baseline - a.baseline < a.size * 1.6;
  }

  #push(kind: Element["kind"], rows: readonly Row[], entries: Entry[], extra: Partial<Element> = {}): void {
    const first = rows[0]!;
    const last = rows[rows.length - 1]!;
    this.#out.elements.push({
      kind, page: first.page, column: this.#column.index, entries, first, last,
      indent: first.x0 - this.#column.left, textIndent: last.x0 - this.#column.left, right: this.#column.right,
      ...extra,
    });
  }

  // MARK: Zones

  #notes(rows: readonly Row[]): void {
    let entry: Entry | undefined;
    for (const row of rows) {
      const marker = noteMarker(row);
      if (marker !== undefined || !entry) {
        const pieces = linesOf(row);
        entry = { marker, lines: [marker === undefined ? pieces : pieces.slice(pieces.findIndex((p) => p.text.trim()) + 1)] };
        this.#out.notes.push({ kind: "footnote", page: row.page, column: this.#column.index, entries: [entry], first: row, last: row, indent: 0, textIndent: 0, right: this.#column.right });
      } else {
        entry.lines.push(linesOf(row));
        this.#out.notes[this.#out.notes.length - 1]!.last = row;
      }
    }
  }

  #code(rows: readonly Row[]): void {
    const tag = rows[0] && isLanguageTag(rows[0]) ? rows[0] : undefined;
    const body = rows.filter((r) => r.mono);
    if (body.length === 0) return;
    const left = Math.min(...body.map((r) => r.x0));
    const step = Math.min(...body.slice(1).map((r, i) => r.baseline - body[i]!.baseline).filter((d) => d > 1), body[0]!.size * 2);
    const entries: Entry[] = [];
    body.forEach((row, i) => {
      const above = body[i - 1];
      const blank = above ? Math.round((row.baseline - above.baseline) / step) - 1 : 0;
      for (let n = 0; n < blank; n++) entries.push({ lines: [] });
      entries.push({ lines: [[{ ...row.cells[0]!.pieces[0]!, text: codeText(row, left) }]] });
    });
    this.#push("code", body, entries, { language: tag?.text.trim().toLowerCase() });
  }

  #box(rows: readonly Row[]): void {
    const labelled = rows.length > 1 && rows[0]!.bold;
    const body = labelled ? rows.slice(1) : rows;
    const right = Math.max(...body.map((r) => r.x1));
    this.#push("box", rows, splitParagraphs(body, { left: body[0]!.x0, right, ragged: true }, this.#m).map((p) => ({ lines: p.rows.map(linesOf) })), labelled ? { label: [linesOf(rows[0]!)] } : {});
  }

  #table(id: number): void {
    const bands: { band: number; rows: Row[] }[] = [];
    const rows = this.#take((row, z) => {
      if (z.type !== "table" || z.id !== id) return false;
      const last = bands[bands.length - 1];
      if (last?.band === z.band) last.rows.push(row);
      else bands.push({ band: z.band, rows: [row] });
      return true;
    });
    // One rule per row: rows between two rules are one row with wrapped cells.
    // Rules only around the header: every printed row is a row.
    const ruled = bands.length > 2;
    const grid = ruled ? bands.map((b) => b.rows) : bands.flatMap((b) => b.rows.map((r) => [r]));
    const columns = columnsOf(rows);
    const header = this.#takeHeader(rows[0]!, columns.length);
    if (header) {
      grid.unshift([header]);
      rows.unshift(header);
    }
    const entries = grid.map((group): Entry => {
      const cells: TextLine[][] = columns.map(() => []);
      for (const row of group) {
        const printed = row.cells.length < columns.length ? row.cells.flatMap((c) => cutAtColumns(c, columns)) : row.cells;
        printed.forEach((cell, i) => {
          const at = printed.length === columns.length ? i : nearest(columns, cell.box);
          cells[at]!.push(cell.pieces);
        });
      }
      return { lines: [], cells };
    });
    this.#push("table", rows, entries, { headerRows: header || ruled ? 1 : bands.length > 1 ? bands[0]!.rows.length : 0 });
  }

  /** A header printed above the table's first rule was read as text; take it back. */
  #takeHeader(first: Row, columns: number): Row | undefined {
    const above = this.#out.elements[this.#out.elements.length - 1];
    const row = above?.last;
    if (above?.kind !== "paragraph" || !row || row !== above.first || row.cells.length !== columns || columns < 2 || !row.bold) return undefined;
    if (row.page !== first.page || first.baseline - row.baseline > row.size * 3) return undefined;
    this.#out.elements.pop();
    return row;
  }

  #quote(rows: readonly Row[]): void {
    const by = rows.findIndex((r, i) => i > 0 && ATTRIBUTION.test(r.text.trim()));
    const body = by < 0 ? rows : rows.slice(0, by);
    let label = by < 0 ? [] : rows.slice(by);
    if (label.length === 0) {
      const next = this.#row();
      if (next && ATTRIBUTION.test(next.text.trim()) && next.x0 > this.#column.left + this.#m.bodySize) {
        label = this.#take((r, z, last) => z.type !== "caption" && (!last || (Math.abs(r.size - last.size) < 0.15 && r.x0 > this.#column.left + this.#m.bodySize * 1.7 && r.baseline - last.baseline < r.size * 1.8)));
      }
    }
    const right = Math.max(...body.map((r) => r.x1));
    const lines = label.map(linesOf);
    if (lines[0]) lines[0] = dropPrefix(lines[0], ATTRIBUTION.exec(label[0]!.text.trim())![0].length);
    this.#push("quote", [...body, ...label], splitParagraphs(body, { left: Math.min(...body.map((r) => r.x0)), right, ragged: true }, this.#m).map((p) => ({ lines: p.rows.map(linesOf) })), lines.length > 0 ? { label: lines } : {});
  }

  // MARK: Rows without a zone

  #text(): void {
    const row = this.#row()!;
    if (this.#isContents(row)) return this.#contents();
    if (this.#isHeading(row)) return this.#heading();
    if (ORNAMENT.test(row.text) && row.x0 > this.#column.left + this.#m.bodySize * 2) {
      this.#at++;
      this.#out.ornaments++;
      return;
    }
    if (row.cells.length > 1 && equationLabel(row, this.#column)) return this.#equation(this.#equationRows(), row);
    if (this.#startsList(row)) return this.#list();
    const inset = row.x0 - this.#column.left > this.#m.bodySize * 1.7 && !row.besideDropCap;
    if (inset && row.italic) return this.#quote(this.#take((r, z, last) => z.type === "text" && r.italic && (!last || r.baseline - last.baseline < r.size * 1.9) && !ATTRIBUTION.test(r.text.trim())));
    const next = this.#row(1);
    if (inset && next && next.x0 - this.#column.left > this.#m.bodySize * 1.7 && next.baseline - row.baseline < row.size * 2) return this.#inset();
    this.#paragraphs();
  }

  /** Dots lead to a page number. Beside such lines, chapters have a number at the edge but no dots. */
  #isContents(row: Row): boolean {
    if (LEADER.test(row.text)) return true;
    const last = row.cells[row.cells.length - 1]!;
    return row.cells.length > 1 && /^\s*\d{1,4}\s*$/.test(last.text) && this.#column.rows.filter((r) => LEADER.test(r.text)).length > 2
      && this.#column.rows.some((r) => LEADER.test(r.text) && Math.abs(r.x1 - last.box.x1) < 2);
  }

  #isHeading(row: Row): boolean {
    const body = this.#m.bodySize;
    // A wide space after the number makes "2.1  Methods" two cells, and more if a long title is stretched to the edge.
    const numbered = (row.cells.length === 2 || row.size >= body * 1.3) && /^(?:\d+|[A-Z])(?:\.\d+)*\.?$/.test(row.cells[0]!.text.trim());
    if (row.mono || (row.cells.length > 1 && !numbered) || !/\p{L}/u.test(row.text)) return false;
    if (row.size >= body * 1.3) return true;
    const above = this.#row(-1);
    const apart = !above || row.baseline - above.baseline > this.#m.leading * body * 1.2;
    return row.bold && apart && (row.size > body * 1.03 || (row.italic && row.size >= body * 0.99));
  }

  #heading(): void {
    const first = this.#row()!;
    const rows = this.#take((r, z, last) => z.type === "text" && (!last || (Math.abs(r.size - first.size) < 0.15 && r.bold === first.bold && r.italic === first.italic && r.baseline - last.baseline < r.size * 1.5)));
    this.#push("heading", rows, [{ lines: rows.map(linesOf) }]);
  }

  #contents(): void {
    const rows = this.#take((r, z) => z.type === "text" && (this.#isContents(r) || /\s\d{1,4}$/.test(r.text)));
    this.#push("contents", rows, rows.map((row) => {
      const line = linesOf(row);
      const title = pieceText(line).replace(/\s+\d{1,4}\s*$/, "").replace(ENTRY_END, "");
      return { lines: [takeStart(line, title.length)] };
    }));
  }

  /** The rows of a formula that is only known by the number at its end. */
  #equationRows(): Row[] {
    const { left, right } = this.#column;
    return this.#take((r, z, last) => z.type === "text" && (!last
      // A long equation runs on below, still centred.
      || (r.italic && r.cells.length === 1 && r.x0 > left + this.#m.bodySize * 1.7 && right - r.x1 > this.#m.bodySize && r.baseline - last.baseline < r.size * 2)));
  }

  #equation(rows: readonly Row[], labelled: Row | undefined, picture?: Picture): void {
    const label = labelled && equationLabel(labelled, this.#column);
    const lines = rows.map((r) => r.cells.filter((c) => c !== label).flatMap((c) => c.pieces));
    this.#push("equation", rows, [{ lines }], { label: label && [label.pieces], picture });
  }

  #startsList(row: Row): boolean {
    const match = LIST_MARKER.exec(row.text);
    if (!match) return false;
    if (match[1]) return true;
    // "1995. It was" is a sentence. A list starts at one, or goes on from the
    // list before it, or from the page before.
    if (match[2] === "1" || match[2] === "a" || this.#out.elements.length === 0) return true;
    if (this.#out.elements[this.#out.elements.length - 1]!.kind === "numberedList") return true;
    const before = this.#out.elements.filter((e) => e.kind === "numberedList").at(-1)?.entries.at(-1)?.marker;
    return Number.parseInt(match[2]!, 10) === Number.parseInt(before ?? "", 10) + 1 && row.x0 > this.#column.left + this.#m.bodySize * 0.4;
  }

  #list(): void {
    const opener = this.#row()!;
    const kind = LIST_MARKER.exec(opener.text)![1] ? "bulletList" : "numberedList";
    const entries: Entry[] = [];
    let textX = 0;
    const rows = this.#take((row, zone, last) => {
      if (zone.type !== "text") return false;
      const match = LIST_MARKER.exec(row.text);
      if (match && Math.abs(row.x0 - opener.x0) < 3 && Boolean(match[1]) === (kind === "bulletList")) {
        const pieces = linesOf(row);
        const marker = match[0].trim();
        entries.push({ marker, lines: [dropPrefix(pieces, match[0].length)] });
        textX = row.cells[1]?.box.x0 ?? 0;
        return true;
      }
      // A list inside an entry of this one.
      const deeper = match?.[0] ?? DASH.exec(row.text)?.[0];
      if (last && deeper !== undefined && row.x0 > opener.x0 + this.#m.bodySize * 0.8 && Boolean(match?.[1] ?? deeper) === (kind === "bulletList")) {
        entries.push({ marker: deeper.trim(), depth: 1, lines: [dropPrefix(linesOf(row), deeper.length)] });
        textX = row.cells[1]?.box.x0 ?? 0;
        return true;
      }
      const hangs = row.x0 > opener.x0 + this.#m.bodySize * 0.4 && (textX === 0 || Math.abs(row.x0 - textX) < 4);
      if (!last || !hangs || row.baseline - last.baseline > this.#m.leading * this.#m.bodySize * 1.25 || Math.abs(row.size - last.size) > 0.3) return false;
      textX = row.x0;
      entries[entries.length - 1]!.lines.push(linesOf(row));
      return true;
    });
    this.#push(kind, rows, entries, textX ? { textIndent: textX - this.#column.left } : {});
  }

  /** Text set in from both sides: verse, or entries whose further lines hang. */
  #inset(): void {
    const left = this.#column.left + this.#m.bodySize * 1.7;
    const rows = this.#take((r, z, last) => z.type === "text" && r.x0 > left && r.cells.length === 1 && !this.#isHeading(r)
      && (!last || (Math.abs(r.size - last.size) < 0.15 && r.baseline - last.baseline < r.size * 2.2)));
    if (Math.max(...rows.map((r) => r.x1)) < this.#column.right - this.#m.bodySize * 2) {
      this.#push("verse", rows, rows.map((r) => ({ lines: [r.cells[0]!.pieces] })));
      return;
    }
    const edge = Math.min(...rows.map((r) => r.x0));
    const starts = (r: Row) => r.x0 < edge + 3 && !/^\s/.test(r.cells[0]!.text);
    let entry: Row[] = [];
    const close = () => {
      if (entry.length > 0) this.#push("paragraph", entry, [{ lines: entry.map(linesOf) }], starts(entry[0]!) ? { opens: true } : { continues: true });
      entry = [];
    };
    for (const row of rows) {
      if (starts(row)) close();
      entry.push(row);
    }
    close();
  }

  #paragraphs(): void {
    const first = this.#row()!;
    const next = this.#row(1);
    // Two rows with the same indent are a set-in block, such as the rest of a
    // list item at the top of a column, not two paragraphs of one line.
    const isBlock = !first.besideDropCap && first.x0 - this.#column.left > first.size * 0.5 && next !== undefined && Math.abs(next.x0 - first.x0) < 1 && this.#isNear(first, next);
    const left = isBlock ? first.x0 : this.#column.left;
    const rows = this.#take((r, z, last) => z.type === "text" && (!last || (Math.abs(r.size - first.size) < 0.4 && !this.#isHeading(r) && !this.#startsOther(r) && (!isBlock || Math.abs(r.x0 - left) < 1))));
    for (const p of splitParagraphs(rows, { left, right: this.#column.right }, this.#m)) {
      this.#push("paragraph", p.rows, [{ lines: p.rows.map(linesOf) }], { opens: p.indented });
    }
  }

  /** Whether a row in the middle of running text begins something else. */
  #startsOther(row: Row): boolean {
    if (row.besideDropCap) return false;
    const match = LIST_MARKER.exec(row.text);
    if (match && (match[1] || match[2] === "1") && (row.cells.length > 1 || match[1] || row.x0 > this.#column.left + this.#m.bodySize * 0.4)) return true;
    if (row.cells.length > 1 && equationLabel(row, this.#column)) return true;
    if (ORNAMENT.test(row.text) || LEADER.test(row.text)) return true;
    const inset = row.x0 - this.#column.left > this.#m.bodySize * 1.7;
    return inset && (row.italic || row.size < this.#m.bodySize - 0.3);
  }
}

// MARK: Rows and lines

function linesOf(row: Row): TextLine {
  const out: Piece[] = [];
  row.cells.forEach((cell, i) => {
    if (i > 0) out.push({ ...cell.pieces[0]!, text: " ", script: undefined });
    out.push(...cell.pieces.map((p) => ({ ...p })));
  });
  return out;
}

/** The first `count` characters of a line. */
function takeStart(line: TextLine, count: number): TextLine {
  let left = count < 0 ? Infinity : count;
  return trimPieces(line.map((p) => {
    const text = p.text.slice(0, left);
    left -= text.length;
    return { ...p, text };
  }));
}

/** Removes `count` characters and the spaces after them from the start of a line. */
function dropPrefix(line: TextLine, count: number): TextLine {
  const out = line.map((p) => ({ ...p }));
  let left = count + (pieceText(line).length - pieceText(line).trimStart().length);
  for (const p of out) {
    const n = Math.min(left, p.text.length);
    p.text = p.text.slice(n);
    left -= n;
  }
  return trimPieces(out);
}

/** Further to the right than any code; only letters of a broken size lead there. */
const MAX_CODE_COLUMN = 400;

/** The line as typed, with an indent that is only drawn turned back into spaces. */
function codeText(row: Row, left: number): string {
  const [first, ...rest] = row.cells;
  const text = first!.text.trimEnd();
  const advance = text.length > 0 ? (first!.box.x1 - first!.box.x0) / text.length : row.size * 0.6;
  const column = (cell: Cell) => Math.min(MAX_CODE_COLUMN, Math.max(0, Math.round((cell.box.x0 - left) / advance) || 0));
  let out = " ".repeat(column(first!)) + text;
  for (const cell of rest) out = out.padEnd(column(cell)) + cell.text.trimEnd();
  return out;
}

interface Extent { x0: number; x1: number }

/** The horizontal extent of each table column, from the rows that fill all of them. */
function columnsOf(rows: readonly Row[]): Extent[] {
  const count = Math.max(...rows.map((r) => r.cells.length));
  const full = rows.filter((r) => r.cells.length === count);
  return Array.from({ length: count }, (_, i) => ({
    x0: Math.min(...full.map((r) => r.cells[i]!.box.x0)),
    x1: Math.max(...full.map((r) => r.cells[i]!.box.x1)),
  }));
}

/** Two cells that touch arrive as one. The columns say where the second one starts. */
function cutAtColumns(cell: Cell, columns: readonly Extent[]): Cell[] {
  for (const c of columns) {
    if (c.x0 < cell.box.x0 + 3 || c.x0 > cell.box.x1 - 3) continue;
    const parts = splitCell(cell, c.x0);
    if (parts) return [parts[0], ...cutAtColumns(parts[1], columns)];
  }
  return [cell];
}

function nearest(columns: readonly Extent[], cell: Extent): number {
  const distance = (c: Extent) => Math.max(c.x0 - cell.x1, cell.x0 - c.x1);
  return columns.reduce((best, c, i) => (distance(c) < distance(columns[best]!) ? i : best), 0);
}

// MARK: Paragraphs

export interface Paragraph { rows: Row[]; indented: boolean }

/**
 * Splits running text where a new paragraph starts: at a first-line indent, at
 * a larger gap, or after a line that ends although the next word had room.
 */
export function splitParagraphs(rows: readonly Row[], edges: { left: number; right: number; ragged?: boolean }, metrics: Metrics): Paragraph[] {
  const out: Paragraph[] = [];
  let hangsAt: number | undefined;
  rows.forEach((row, i) => {
    const current = out[out.length - 1];
    const above = rows[i - 1];
    const indent = row.besideDropCap ? 0 : row.x0 - edges.left;
    const indented = indent > row.size * 0.5 && indent < row.size * 4;
    if (!current || !above) {
      out.push({ rows: [row], indented });
      return;
    }
    const gap = row.baseline - above.baseline > metrics.leading * row.size * 1.25;
    const ragged = !metrics.justified || opensWithTerm(current.rows[0]!) || edges.ragged === true;
    const ended = endsParagraph(above, row, edges.right, ragged);
    // A term in bold whose further lines are set in: a definition, not an indent.
    if (current.rows.length === 1 && indented && !gap && !ended && !current.indented && opensWithTerm(current.rows[0]!)) hangsAt = row.x0;
    const hangs = hangsAt !== undefined && Math.abs(row.x0 - hangsAt) < 2;
    const back = hangsAt !== undefined && !hangs;
    if (gap || (ended && !row.besideDropCap) || back || (indented && !hangs)) {
      hangsAt = undefined;
      out.push({ rows: [row], indented });
    } else current.rows.push(row);
  });
  return out;
}

/** Opens with words in bold, as an entry in a list of definitions does. */
export function opensWithTerm(row: Row): boolean {
  const pieces = row.cells[0]!.pieces.filter((p) => p.text.trim());
  return pieces.length > 1 && pieces[0]!.strong && !pieces[1]!.strong;
}

/**
 * True when `row` stops short of the right edge although the next word would
 * have fitted. Justified lines are stretched to the edge, so there any gap will do.
 */
export function endsParagraph(row: Row, next: Row, right: number, ragged: boolean): boolean {
  if (row.besideDropCap) return false;
  if (!ragged && right - row.x1 > row.size * 0.9) return true;
  // Room for a space and, if the word can be divided, a hyphen.
  return right - row.x1 > next.firstWord + row.size * 0.65;
}
