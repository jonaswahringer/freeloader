import type { Picture } from "../../format/schema.ts";
import type { Column, Metrics, Row } from "./layout.ts";
import { codeEntry, isLanguageTag, programEntry } from "./code.ts";
import { LEADER } from "./contents.ts";
import type { Element, Entry, TextLine } from "./elements.ts";
import { noteMarker, withoutMarker } from "./find-notes.ts";
import { hangsFrom, isBetweenLines, isDivided, justifiedEdges, runsOn, splitParagraphs, startsSmall, type Edges } from "./paragraphs.ts";
import { pieceText, trimPieces, type Piece } from "./text.ts";
import { equationLabel, LIST_MARKER, type Zone } from "./zones.ts";

export interface ColumnContent {
  elements: Element[];
  notes: Element[];
  figureLabels: number;
  /** Lines in figures whose drawing was not found. */
  lostLabels: number;
  ornaments: number;
}

const ORNAMENT = /^[⁂*•·✦✧❦❧~–—\s]{1,9}$/;
/** In a list of contents a title can be so long that only a few dots have room. */
const ENTRY_END = /\s*(?:[·.…]\s*){5,}$|(?:\s[·.…]){2,}\s*$/;
const ATTRIBUTION = /^(?:—|–|--)\s*(?=\S)/;
const DASH = /^\s*[–—-](?=\s)/;

/** Reads one column from top to bottom into elements. `zones` says what each row is part of. */
export function readColumn(column: Column, zones: readonly Zone[], metrics: Metrics): ColumnContent {
  return new Reader(column, zones, metrics).read();
}

class Reader {
  readonly #column: Column;
  readonly #m: Metrics;
  readonly #zones: readonly Zone[];
  readonly #out: ColumnContent = { elements: [], notes: [], figureLabels: 0, lostLabels: 0, ornaments: 0 };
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
      case "figure": this.#at++; this.#out[zone.lost ? "lostLabels" : "figureLabels"]++; return;
      case "caption": {
        const rows = this.#take((_, z) => z === zone);
        this.#push("caption", rows, [{ lines: rows.map(linesOf) }], { picture: zone.picture });
        return;
      }
      case "heading": {
        const rows = this.#take((_, z) => same(z));
        this.#push("heading", rows, [{ lines: rows.map(linesOf) }], { level: zone.level });
        return;
      }
      case "code": return this.#code(this.#take((_, z) => same(z)));
      case "program": {
        const steps = this.#take((_, z) => same(z));
        return this.#push("code", steps, steps.map((row) => programEntry(row, this.#column.left)));
      }
      case "box": return this.#box(this.#take((_, z) => same(z)));
      case "equation": return this.#equation(this.#take((_, z) => same(z)), zone.label, zone.picture);
      case "table": {
        const { table } = zone;
        const rows = this.#take((_, z) => z.type === "table" && z.table === table);
        // Something else can stand between two of its rows, but it is one table.
        if (rows[0] !== table.printed[0]) break;
        for (const grid of [table, ...(table.beside ?? [])]) this.#push("table", rows, grid.rows.map((cells) => ({ lines: [], cells })), { headerRows: grid.headerRows });
        for (const text of table.texts ?? []) this.#split(text, { left: Math.min(...text.map((row) => row.x0)), right: Math.max(...text.map((row) => row.x1)), ragged: true });
        return;
      }
      case "contents": return this.#contents();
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
      indent: first.x0 - this.#column.left, textIndent: last.x0 - this.#column.left, left: this.#column.left, right: this.#column.right,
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
        entry = { marker, lines: [marker === undefined ? pieces : withoutMarker(pieces, marker)] };
        this.#out.notes.push({ kind: "footnote", page: row.page, column: this.#column.index, entries: [entry], first: row, last: row, indent: 0, textIndent: 0, left: this.#column.left, right: this.#column.right });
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
    const step = Math.min(...body.slice(1).map((r, i) => r.baseline - body[i]!.baseline).filter((d) => d > 1), body[0]!.size * 2);
    const entries: Entry[] = [];
    body.forEach((row, i) => {
      const above = body[i - 1];
      const blank = above ? Math.round((row.baseline - above.baseline) / step) - 1 : 0;
      for (let n = 0; n < blank; n++) entries.push({ lines: [] });
      entries.push(codeEntry(row, this.#column.left));
    });
    this.#push("code", body, entries, { language: tag?.text.trim().toLowerCase() });
  }

  #box(rows: readonly Row[]): void {
    const labelled = rows.length > 1 && rows[0]!.bold;
    const body = labelled ? rows.slice(1) : rows;
    const right = Math.max(...body.map((r) => r.x1));
    this.#push("box", rows, splitParagraphs(body, { left: body[0]!.x0, right, ragged: true }, this.#m).map((p) => ({ lines: p.rows.map(linesOf) })), labelled ? { label: [linesOf(rows[0]!)] } : {});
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

  #contents(): void {
    const rows = this.#take((r, z) => z.type === "contents" || (z.type === "text" && /\s\d{1,4}$/.test(r.text)));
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

  /** A dash marks an entry where the lines below hang from it or open with one as well. Elsewhere it is speech, a source or a part of a sentence. */
  #opensWithDash(row: Row): boolean {
    const next = this.#column.rows[this.#column.rows.indexOf(row) + 1];
    if (!DASH.test(row.text) || row.text.trimStart().startsWith("—") || row.x0 - this.#column.left < this.#m.bodySize * 0.4 || !next) return false;
    const step = next.x0 - row.x0;
    return (step > row.size * 0.5 && step < row.size * 2 && this.#isNear(row, next)) || (Math.abs(step) < 1 && DASH.test(next.text) && !this.#isSpeech(row));
  }

  /** What people say to each other: whole sentences after dashes, of which some ask or call and others answer, or one goes on at the edge as a paragraph does. */
  #isSpeech(row: Row): boolean {
    const { rows, right } = this.#column;
    const isSpoken = (other: Row | undefined): other is Row => other !== undefined && DASH.test(other.text) && Math.abs(other.x0 - row.x0) < 1;
    let [from, to] = [rows.indexOf(row), rows.indexOf(row)];
    while (isSpoken(rows[from - 1])) from--;
    while (isSpoken(rows[to + 1])) to++;
    const spoken = rows.slice(from, to + 1).map((other) => other.text.trim());
    const [last, after] = [rows[to]!, rows[to + 1]];
    const isCalled = (text: string) => /[?!]["”’]?$/.test(text);
    const areSentences = spoken.every((text) => /^[–—-]\s*["“‘]?\p{Lu}.*[.?!…,]["”’]?$/u.test(text));
    return (areSentences && spoken.some(isCalled) && !spoken.every(isCalled))
      || (after !== undefined && right - last.x1 < row.size * 4 && after.x0 < row.x0 - row.size * 0.4 && this.#isNear(last, after) && startsSmall(after));
  }

  #startsList(row: Row): boolean {
    if (this.#opensWithDash(row)) return true;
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

  /** The next row that is not set in further than "1." opens with "2.". */
  #isCounted(row: Row): boolean {
    const below = this.#column.rows.slice(this.#column.rows.indexOf(row) + 1).find((other) => other.x0 < row.x0 + row.size * 0.4);
    return below !== undefined && LIST_MARKER.exec(below.text)?.[2] === "2" && Math.abs(below.x0 - row.x0) < 1;
  }

  #list(): void {
    const opener = this.#row()!;
    const main = LIST_MARKER.exec(opener.text);
    const kind = !main || main[1] ? "bulletList" : "numberedList";
    const entries: Entry[] = [];
    let textX = 0;
    const rows = this.#take((row, zone, last) => {
      if (zone.type !== "text") return false;
      const match = LIST_MARKER.exec(row.text) ?? (main ? null : DASH.exec(row.text));
      const isBullet = match !== null && match[2] === undefined;
      if (match && Math.abs(row.x0 - opener.x0) < 3 && isBullet === (kind === "bulletList")) {
        const pieces = linesOf(row);
        const marker = match[0].trim();
        entries.push({ marker, lines: [dropPrefix(pieces, match[0].length)] });
        textX = row.cells[1]?.box.x0 ?? 0;
        return true;
      }
      // A list inside an entry of this one. A number that opens no count is a part of the text, as in "(205–990)".
      const deeper = match?.[0] ?? DASH.exec(row.text)?.[0];
      const isNext = !match?.[2] || /^[1ai]$/.test(match[2]) || entries.at(-1)?.depth === 1;
      if (last && deeper !== undefined && row.x0 > opener.x0 + this.#m.bodySize * 0.8 && kind === "bulletList" && isNext) {
        entries.push({ marker: deeper.trim(), depth: 1, lines: [dropPrefix(linesOf(row), deeper.length)] });
        textX = row.cells[1]?.box.x0 ?? 0;
        return true;
      }
      const hangs = row.x0 > opener.x0 + this.#m.bodySize * 0.4 && (textX === 0 || Math.abs(row.x0 - textX) < 4);
      if (!last || !hangs || row.baseline - last.baseline > this.#m.leading * this.#m.bodySize * 1.25 || !isSameSize(last, row)) return false;
      textX = row.x0;
      entries[entries.length - 1]!.lines.push(linesOf(row));
      return true;
    });
    this.#push(kind, rows, entries, textX ? { textIndent: textX - this.#column.left } : {});
  }

  /** Text set in from both sides: verse, or entries whose further lines hang. */
  #inset(): void {
    const left = this.#column.left + this.#m.bodySize * 1.7;
    const start = this.#at;
    const block = this.#take((r, z, last) => z.type === "text" && r.x0 > left
      && (!last || isBetweenLines(last, r, this.#row(1), this.#m) || (Math.abs(r.size - last.size) < 0.4 && r.baseline - last.baseline < r.size * 2.2)));
    const edges = justifiedEdges(block) ?? this.#edgesOfRest(block);
    if (edges) return this.#split(block, edges);
    this.#at = start;
    const rows = this.#take((r, z, last) => z.type === "text" && r.x0 > left && r.cells.length === 1
      && (!last || (Math.abs(r.size - last.size) < 0.15 && r.baseline - last.baseline < r.size * 2.2)));
    // The first line of a text that is set in less than these, as an abstract below the places of work.
    const next = this.#row();
    const last = rows[rows.length - 1]!;
    if (rows.length > 1 && next && startsSmall(next) && this.#isNear(last, next) && Math.abs(last.x1 - next.x1) < 1.5) {
      this.#at = this.#column.rows.indexOf(last);
      rows.pop();
    }
    // A label with its text beside it, which goes on below, is no line of verse.
    const isLabelled = rows.length > 1 && rows[0]!.cells.length > 1;
    if (!isLabelled && Math.max(...rows.map((r) => r.x1)) < this.#column.right - this.#m.bodySize * 2) {
      this.#push("verse", rows, rows.map((r) => ({ lines: [linesOf(r)] })));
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

  /** The edges of a few lines below each other that reach to the edge of the column, such as the rest of an entry from the column before. */
  #edgesOfRest(rows: readonly Row[]): { left: number; right: number } | undefined {
    const { right } = this.#column;
    const left = rows[0]!.x0;
    return rows.length > 1 && rows.every((r, i) => Math.abs(r.x0 - left) < 1 && (i === rows.length - 1 || Math.abs(r.x1 - right) < 2)) ? { left, right } : undefined;
  }

  #paragraphs(): void {
    const first = this.#row()!;
    const next = this.#row(1);
    // Two rows that are both set in are a block, such as the rest of a list item at the
    // top of a column, not two paragraphs of one line. Its first line can be set in further.
    const isBlock = !first.besideDropCap && next !== undefined && this.#isNear(first, next) && next.x0 - this.#column.left > first.size * 0.5
      && (Math.abs(first.x0 - next.x0) < 1 || (first.x0 > next.x0 && first.x0 - next.x0 < first.size * 2 && !LIST_MARKER.test(next.text)));
    const left = isBlock ? next.x0 : this.#column.left;
    const edges = { left, right: this.#column.right, isBlock };
    const goesOn = (last: Row, r: Row) => (Math.abs(r.size - first.size) < 0.4 || isSameSize(last, r)) && (isBlock && hangsFrom(last, r)
      || ((!isBlock || Math.abs(r.x0 - left) < 1) && (!this.#startsOther(r) || ((startsSmall(r) || isDivided(last.text)) && runsOn(last, r, edges, this.#m.leading)))));
    const rows = this.#take((r, z, last) => z.type === "text" && (!last || isBetweenLines(last, r, this.#row(1), this.#m) || goesOn(last, r)));
    this.#split(rows, isBlock ? justifiedEdges(rows) ?? edges : edges);
  }

  #split(rows: readonly Row[], edges: Edges): void {
    for (const p of splitParagraphs(rows, edges, this.#m)) this.#push("paragraph", p.rows, [{ lines: p.rows.map(linesOf) }], { opens: p.indented });
  }

  /** Whether a row in the middle of running text begins something else. */
  #startsOther(row: Row): boolean {
    if (row.besideDropCap) return false;
    if (this.#opensWithDash(row)) return true;
    const match = LIST_MARKER.exec(row.text);
    if (match && (match[1] || match[2] === "1") && (row.cells.length > 1 || match[1] || row.x0 > this.#column.left + this.#m.bodySize * 0.4 || this.#isCounted(row))) return true;
    if (row.cells.length > 1 && equationLabel(row, this.#column)) return true;
    if (ORNAMENT.test(row.text) || LEADER.test(row.text)) return true;
    const inset = row.x0 - this.#column.left > this.#m.bodySize * 1.7;
    return inset && (row.italic || row.size < this.#m.bodySize - 0.3);
  }
}

// MARK: Rows and lines

/** A bold name can be a little smaller than the text after it, so what counts is where one row ends and the other begins. */
function isSameSize(above: Row, row: Row): boolean {
  const end = above.cells.at(-1)!.pieces.at(-1)!.size;
  return Math.abs(above.size - row.size) <= 0.3 || Math.abs(end - row.cells[0]!.pieces[0]!.size) <= 0.3;
}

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
