import { Drawing, Outlines, union, type Mark } from "./drawing.ts";
import type { Box, PdfDocument, PdfSign } from "./engine.ts";
import type { PrintedFormula, Sign } from "./latex/printed.ts";
import type { Column, Metrics, Row } from "./layout.ts";
import { equationLabel, LIST_MARKER, type Zone } from "./zones.ts";

/** A column and what each of its rows is part of. */
export interface ZonedColumn {
  readonly column: Column;
  readonly zones: Zone[];
}

export interface PictureCount {
  /** Captions of figures above which no drawing was found. */
  figuresMissing: number;
  /** Numbered formulas that stay text. */
  formulasMissing: number;
  /** Formulas with something right beside them that was not taken for a part of them. */
  formulasUnsure: number;
}

export interface PictureWatch {
  /** Called before each page. */
  onPage(page: number): void;
  /** Called with each formula that was cut out. */
  onFormula?: ((formula: PrintedFormula) => void) | undefined;
}

/**
 * Cuts the figures and the formulas with lines of their own out of the pages,
 * and gives them to the zones they are printed in. What belongs to one is decided here from
 * the ink itself; the letters and lines are copied as they are in the file.
 */
export async function cutPictures(columns: readonly ZonedColumn[], metrics: Metrics, document: PdfDocument, watch: PictureWatch): Promise<PictureCount> {
  const count: PictureCount = { figuresMissing: 0, formulasMissing: 0, formulasUnsure: 0 };
  const outlines = new Outlines();
  let ids = 0;
  for (const page of new Set(columns.map((c) => c.column.page))) {
    const own = columns.filter((c) => c.column.page === page && mayHavePictures(c));
    watch.onPage(page);
    if (own.length === 0) continue;
    const drawing = new Drawing(await document.drawing(page - 1), outlines);
    const cut: Cut[] = [];
    for (const zoned of own) {
      const ink = new ColumnInk(zoned, drawing, metrics);
      count.figuresMissing += cutFigures(zoned, ink, drawing, metrics);
      const formulas = findFormulas(zoned, ink, metrics);
      for (const formula of formulas) {
        const { label, marks } = formula;
        if (marks.size === 0) { count.formulasMissing++; continue; }
        const isUnsure = formula.isUnsure(ink.free);
        if (isUnsure) count.formulasUnsure++;
        const zone: Zone = { type: "equation", id: ids++, label, picture: drawing.cut(marks, metrics.bodySize) };
        for (const row of new Set([...(label ? [label] : []), ...ink.rowsOf(marks)])) ink.claim(row, zone);
        cut.push({ marks, isUnsure });
      }
    }
    if (watch.onFormula && document.signs && cut.length > 0) {
      // The book doesn't need the names of the signs, so it is read all the same when the engine can't tell them.
      const signs = await document.signs(page - 1).catch(() => undefined);
      const finder = signs && new SignFinder(signs);
      if (finder) for (const formula of cut) watch.onFormula(printed(page, formula, drawing, finder));
    }
  }
  return count;
}

interface Cut { readonly marks: ReadonlySet<Mark>; readonly isUnsure: boolean }

function printed(page: number, { marks, isUnsure }: Cut, drawing: Drawing, signs: SignFinder): PrintedFormula {
  const all = [...marks];
  return {
    page,
    isUnsure,
    box: extent(all),
    signs: all.filter((m) => m.kind === "glyph").map((m) => signs.name(m)),
    shapes: all.filter((m) => m.kind !== "glyph").flatMap((m) => drawing.partsOf(m)),
  };
}

/** Which letter of a page a mark is. The drawing has the outlines, and the fonts have the names. */
class SignFinder {
  readonly #lines = new Map<number, PdfSign[]>();

  constructor(signs: readonly PdfSign[]) {
    for (const sign of signs) {
      const key = Math.round(sign.baseline);
      this.#lines.set(key, [...(this.#lines.get(key) ?? []), sign]);
    }
  }

  name(mark: Mark): Sign {
    const [x, baseline] = [mark.x!, mark.baseline!];
    const key = Math.round(baseline);
    const near = [key, key - 1, key + 1].flatMap((k) => this.#lines.get(k) ?? []);
    const here = near.filter((s) => Math.abs(s.x - x) < 0.05 && Math.abs(s.baseline - baseline) < 0.05);
    const found = here.find((s) => s.text === mark.text) ?? here[0];
    return { box: mark.box, x, baseline, size: mark.size!, text: mark.text ?? "", font: found?.font ?? "", name: found?.name };
  }
}

function mayHavePictures({ column, zones }: ZonedColumn): boolean {
  return zones.some((z) => z.type === "caption" && z.of === "figure") || column.rows.some((r) => equationLabel(r, column) !== undefined || looksLikeFormula(r));
}

const MATH = /[=<>≤≥≈≡∼≃≅≠≪≫→←↔⇒⇔↦∑∏∫∮∂∇√±×∘⊗⊕∈∉⊂⊆∪∩∀∃∞∝\uFFFD]/;

const WORD = /\p{L}\p{Ll}{3,}/u;

/** Has signs of mathematics and no words, apart from names such as "sin". */
function looksLikeFormula(row: Row): boolean {
  return MATH.test(row.text) && !row.mono && !row.bold && !WORD.test(row.text);
}

/** Rows that can be a part of a formula or a figure if they aren't prose. */
function isOpen(zone: Zone): boolean {
  return zone.type === "text" || zone.type === "box";
}

/** Where text in the row's surroundings starts: a box has its own margin. */
function edgeOf(row: Row, { column, zones }: ZonedColumn): number {
  const zone = zones[column.rows.indexOf(row)]!;
  if (zone.type !== "box") return column.left;
  return Math.min(...column.rows.filter((_, i) => { const z = zones[i]!; return z.type === "box" && z.id === zone.id; }).map((r) => r.x0));
}

/** A line of words, and not a part of a formula. */
function hasWords(row: Row, zoned: ZonedColumn, { bodySize }: Metrics): boolean {
  if (equationLabel(row, zoned.column)) return startsLikeText(row, zoned);
  // "b." alone is the lower half of a fraction, not an entry of a list.
  const marker = LIST_MARKER.exec(row.text)?.[0];
  if (marker !== undefined && row.text.trim().length > marker.trim().length) return true;
  // A theorem is set in italics, as variables are, but variables don't make words.
  if (row.text.split(/\s+/).filter((w) => WORD.test(w)).length > 2) return true;
  const upright = row.cells.flatMap((c) => c.runs).filter((r) => !r.italic && r.size > bodySize * 0.6);
  return startsLikeText(row, zoned) || upright.reduce((n, r) => n + (r.text.match(/\p{Ll}/gu)?.length ?? 0), 0) > 14;
}

/** Starts at the margin, or a first-line indent from it, with an upright letter. */
function startsLikeText(row: Row, zoned: ZonedColumn): boolean {
  const first = row.cells[0]!.runs.find((r) => r.text.trim());
  return first !== undefined && !first.italic && /^\s*["“‘(]?\p{L}/u.test(first.text) && Math.abs(first.size - row.size) < 0.3 && row.x0 < edgeOf(row, zoned) + row.size * 1.7;
}

/** The marks of one column, and which printed row each letter belongs to. */
class ColumnInk {
  readonly #zoned: ZonedColumn;
  readonly #rows = new Map<Mark, Row>();
  /** What a formula or a figure can be made of: everything but prose, notes, code and the like. */
  readonly #free = new Set<Mark>();
  readonly #fixed: ReadonlySet<Row>;

  constructor(zoned: ZonedColumn, drawing: Drawing, metrics: Metrics) {
    this.#zoned = zoned;
    const { column, zones } = zoned;
    const lines = new Map<number, { row: Row; x0: number; x1: number }[]>();
    for (const row of column.rows) for (const cell of row.cells) for (const run of cell.runs) {
      const key = Math.round(run.baseline);
      lines.set(key, [...(lines.get(key) ?? []), { row, x0: run.x0 - 1, x1: run.x1 + 1 }]);
    }
    const fixed = column.rows.filter((row, i) => zones[i]!.type !== "figure" && (!isOpen(zones[i]!) || hasWords(row, zoned, metrics)));
    // The rest of a line and the last line of a paragraph can be all signs and numbers.
    const goesOn = (row: Row) => fixed.some((f) => Math.abs(f.baseline - row.baseline) < 0.3 || (
      Math.abs(row.x0 - edgeOf(row, zoned)) < 2 && Math.abs(row.size - f.size) < 0.3
      && row.baseline > f.baseline && row.baseline - f.baseline < metrics.leading * row.size * 1.1));
    this.#fixed = new Set(column.rows.filter((row, i) => fixed.includes(row) || (isOpen(zones[i]!) && equationLabel(row, column) === undefined && goesOn(row))));
    const middle = (column.left + column.right) / 2;
    const reach = column.of === 1 ? Infinity : (column.right - column.left) / 2 + metrics.bodySize;
    for (const mark of drawing.marks) {
      if (Math.abs((mark.box.x0 + mark.box.x1) / 2 - middle) > reach) continue;
      if (mark.kind === "glyph") {
        const key = Math.round(mark.baseline!);
        const row = [key, key - 1, key + 1].flatMap((k) => lines.get(k) ?? []).find((l) => mark.x! >= l.x0 && mark.x! <= l.x1)?.row;
        if (row) this.#rows.set(mark, row);
        if (row ? this.#fixed.has(row) || isLabel(mark, row, column) : column.furniture.some((box) => holds(box, mark.box))) continue;
      }
      this.#free.add(mark);
    }
  }

  get free(): ReadonlySet<Mark> {
    return this.#free;
  }

  /** The space between a free row and the prose nearest to it. Below zero, it is a part of a formula in a sentence. */
  gapToProse(row: Row): number {
    const letters = this.lettersOf(row).map((m) => m.box);
    const { y0, y1 } = letters.length > 0 ? letters.reduce(union) : { y0: row.top, y1: row.bottom };
    return Math.min(...[...this.#fixed].map((r) => Math.max(r.baseline - r.size * 0.75 - y1, y0 - r.baseline - r.size * 0.25)));
  }

  /** Where the last row above that no picture can go past ends. */
  proseAbove(row: Row): number {
    const { rows } = this.#zoned.column;
    return rows.slice(0, rows.indexOf(row)).filter((r) => this.#fixed.has(r)).at(-1)?.baseline ?? 0;
  }

  take(marks: Iterable<Mark>): void {
    for (const mark of marks) this.#free.delete(mark);
  }

  /** Whether the row can be a part of a picture. */
  isFree(row: Row): boolean {
    return !this.#fixed.has(row);
  }

  rowsOf(marks: Iterable<Mark>): Row[] {
    return [...new Set([...marks].flatMap((m) => this.#rows.get(m) ?? []))];
  }

  lettersOf(row: Row): Mark[] {
    return [...this.#free].filter((m) => this.#rows.get(m) === row);
  }

  claim(row: Row, zone: Zone): void {
    this.#zoned.zones[this.#zoned.column.rows.indexOf(row)] = zone;
  }
}

function isLabel(mark: Mark, row: Row, column: Column): boolean {
  const label = equationLabel(row, column);
  return label !== undefined && mark.x! > label.box.x0 - 1;
}

function holds(box: Box, inner: Box): boolean {
  const [x, y] = [(inner.x0 + inner.x1) / 2, (inner.y0 + inner.y1) / 2];
  return x > box.x0 - 1 && x < box.x1 + 1 && y > box.y0 - 1 && y < box.y1 + 1;
}

// MARK: Formulas

/**
 * First each formula takes in what touches it. Lines that are then left over
 * between the prose are further lines of the formula they are closest to.
 */
function findFormulas({ column, zones }: ZonedColumn, ink: ColumnInk, { bodySize }: Metrics): Formula[] {
  const labels = column.rows.filter((row, i) => isOpen(zones[i]!) && equationLabel(row, column) !== undefined && ink.isFree(row));
  const numbered = labels.map((label) => new Formula(label, column.right - column.left, bodySize));
  const grow = (formula: Formula, start: Iterable<Mark>) => {
    formula.grow(start, ink.free);
    ink.take(formula.marks);
  };
  const inkBeside = ({ baseline }: Row) => [...ink.free].filter((m) => m.kind === "glyph" && m.box.y0 < baseline && m.box.y1 > baseline - bodySize * 0.7);
  numbered.forEach((formula, i) => grow(formula, inkBeside(labels[i]!)));
  // The number of a formula that fills the line stands below it.
  numbered.forEach((formula, i) => {
    if (formula.marks.size > 0) return;
    const { baseline } = labels[i]!;
    const above = ink.rowsOf(ink.free).filter((r) => r.baseline < baseline).sort((a, b) => b.baseline - a.baseline)[0];
    if (above && baseline - above.baseline < bodySize * 2) grow(formula, ink.lettersOf(above));
  });

  const found = numbered.filter((f) => f.marks.size > 0);
  const open = () => ink.rowsOf(ink.free).filter((row) => isOpen(zones[column.rows.indexOf(row)]!) && ink.gapToProse(row) > bodySize * 0.2);
  const addLines = () => {
    for (let more = true; more; ) {
      more = false;
      for (const row of open()) {
        const nearest = found.map((f) => ({ f, gap: f.gapTo(row) })).sort((a, b) => a.gap - b.gap)[0];
        if (!nearest || nearest.gap > bodySize * 0.9) continue;
        grow(nearest.f, ink.lettersOf(row));
        more = true;
      }
    }
  };
  addLines();
  // What is still there has no number.
  for (let row; (row = open().find((r) => looksLikeFormula(r))); addLines()) {
    const formula = new Formula(undefined, column.right - column.left, bodySize);
    grow(formula, ink.lettersOf(row));
    found.push(formula);
  }
  return [...numbered.filter((f) => f.marks.size === 0), ...found];
}

/** A formula on its way from its first ink to all of it. */
class Formula {
  /** The row with its number. */
  readonly label: Row | undefined;
  readonly marks = new Set<Mark>();
  readonly #widest: number;
  readonly #bodySize: number;
  #area: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  constructor(label: Row | undefined, widest: number, bodySize: number) {
    this.label = label;
    this.#widest = widest;
    this.#bodySize = bodySize;
  }

  /** Takes these marks, and then what touches them, until nothing more does. */
  grow(start: Iterable<Mark>, free: ReadonlySet<Mark>): void {
    for (const mark of start) this.#add(mark);
    if (this.marks.size === 0) return;
    const em = this.#bodySize;
    const glyphs = [...free].filter((m) => m.kind === "glyph");
    const drawn = [...free].filter((m) => m.kind !== "glyph" && m.box.x1 - m.box.x0 < this.#widest && m.box.y1 - m.box.y0 < em * 12);
    const rest = (list: readonly Mark[]) => list.filter((m) => !this.marks.has(m));
    for (let before = -1; before !== this.marks.size; ) {
      before = this.marks.size;
      for (const m of rest(glyphs)) if (m.box.y0 < this.#area.y1 - 0.3 && m.box.y1 > this.#area.y0 + 0.3) this.#add(m);
      for (const m of rest(drawn)) {
        const { x0, y0, x1, y1 } = this.#area;
        // A line that reaches far to the right is a part only if it isn't a rule above or below.
        const isWithin = m.box.y0 > y0 - 1 && m.box.y1 < y1 + 1;
        if (m.box.y0 < y1 + 1 && m.box.y1 > y0 - 1 && m.box.x0 > x0 - em * 0.7 && (isWithin || m.box.x1 < x1 + em * 5)) this.#add(m);
      }
      // A fraction line belongs to what stands right above and right below it.
      for (const line of [...this.marks].filter(isFractionLine)) for (const side of ["above", "below"] as const) {
        const near = rest(glyphs).flatMap((m) => {
          const gap = gapTo(line, m, side);
          return gap === undefined ? [] : [{ m, gap }];
        });
        const closest = Math.min(...near.map((n) => n.gap));
        if (closest < em * 0.7) for (const { m, gap } of near) if (gap < closest + em * 0.2) this.#add(m);
      }
      const own = [...this.marks];
      for (const m of rest(glyphs)) if (own.some((other) => stacks(m, other) || isLimitOf(m, other, em))) this.#add(m);
    }
  }

  /** The space between the formula and a row above or below it. */
  gapTo(row: Row): number {
    return Math.max(row.baseline - row.size * 0.7 - this.#area.y1, this.#area.y0 - row.baseline);
  }

  /** Whether something right beside it was left out, or a fraction has only one half. */
  isUnsure(free: ReadonlySet<Mark>): boolean {
    const { x0, y0, x1, y1 } = this.#area;
    for (const { kind, box } of free) {
      const x = (box.x0 + box.x1) / 2;
      if (kind === "glyph" && x > x0 - 4 && x < x1 + 4 && box.y0 < y1 + 2 && box.y1 > y0 - 2) return true;
    }
    const glyphs = [...this.marks].filter((m) => m.kind === "glyph");
    return [...this.marks].filter(isFractionLine).some((line) => {
      const isRoot = glyphs.some((m) => Math.abs(m.box.x1 - line.box.x0) < 1.5 && m.box.y0 < line.box.y1 + 1 && m.box.y1 > line.box.y1 + 2);
      return !isRoot && !(["above", "below"] as const).every((side) => glyphs.some((m) => gapTo(line, m, side) !== undefined));
    });
  }

  #add(mark: Mark): void {
    this.marks.add(mark);
    this.#area = union(this.#area, mark.box);
  }
}

function isFractionLine({ kind, box }: Mark): boolean {
  return kind !== "glyph" && box.y1 - box.y0 < 1.3 && box.x1 - box.x0 > 2;
}

/** How far a letter stands above or below a line, or undefined when it doesn't stand there. */
function gapTo(line: Mark, { box }: Mark, side: "above" | "below"): number | undefined {
  const x = (box.x0 + box.x1) / 2;
  if (x < line.box.x0 - 1 || x > line.box.x1 + 1) return undefined;
  const gap = side === "above" ? line.box.y0 - box.y1 : box.y0 - line.box.y1;
  return gap > -0.6 ? gap : undefined;
}

/** The pieces a large bracket is put together from touch but don't overlap. */
function stacks(a: Mark, b: Mark): boolean {
  if (b.kind !== "glyph" || Math.abs(a.x! - b.x!) > 1 || a.box.y1 - a.box.y0 < 2) return false;
  return a.box.y0 < b.box.y1 + 1.5 && a.box.y1 > b.box.y0 - 1.5;
}

/** What is set in small type over and under a sum, an integral or "lim". */
function isLimitOf(small: Mark, sign: Mark, bodySize: number): boolean {
  if (sign.kind !== "glyph" || small.size! > bodySize * 0.87) return false;
  const isSign = /^[∑∏∐∫∮⋃⋂⨁⨂⋁⋀]$/.test(sign.text ?? "") || (sign.box.y1 - sign.box.y0 > bodySize * 0.95 && sign.box.x1 - sign.box.x0 > bodySize * 0.7);
  const reach = isSign ? bodySize * 1.2 : 0;
  const gap = Math.max(small.box.y0 - sign.box.y1, sign.box.y0 - small.box.y1);
  return gap < bodySize * (isSign ? 0.55 : 0.25) && small.box.x0 < sign.box.x1 + reach && small.box.x1 > sign.box.x0 - reach;
}

// MARK: Figures

/** Gives each figure caption the drawing above it. Returns how many have none. */
function cutFigures({ column, zones }: ZonedColumn, ink: ColumnInk, drawing: Drawing, { bodySize }: Metrics): number {
  const { rows } = column;
  let missing = 0;
  for (let i = 0; i < rows.length; i++) {
    const zone = zones[i]!;
    if (zone.type !== "caption" || zone.of !== "figure") continue;
    const first = i;
    while (zones[i + 1] === zone) i++;
    const marks = figureAbove(rows[first]!, ink, column.right - column.left, bodySize);
    if (!marks) {
      const above = zones[first - 1]?.type;
      if (above !== "code" && above !== "table") missing++;
      for (let n = first - 1; zones[n]?.type === "figure"; n--) zones[n] = { type: "figure", lost: true };
      continue;
    }
    ink.take(marks);
    for (const row of ink.rowsOf(marks)) ink.claim(row, { type: "figure" });
    zones.fill({ ...zone, picture: drawing.cut(marks, bodySize) }, first, i + 1);
  }
  return missing;
}

/**
 * Goes up from the caption through all that is drawn, until a gap or a line of
 * prose. Letters bridge the way from one shape to the next, but a figure starts
 * with a shape: letters alone are text.
 */
function figureAbove(caption: Row, ink: ColumnInk, widest: number, bodySize: number): Set<Mark> | undefined {
  const between = [...ink.free].filter((m) => m.box.y0 > ink.proseAbove(caption) && m.box.y1 < caption.top + bodySize * 0.5);
  const above = between.filter((m) => !isFrameLine(m, between, widest)).sort((a, b) => b.box.y1 - a.box.y1);
  const marks = new Set<Mark>();
  let top = caption.top - bodySize * 3;
  for (const mark of above) {
    if (mark.box.y1 < top - bodySize * 1.5) break;
    marks.add(mark);
    top = marks.size === 1 ? mark.box.y0 : Math.min(top, mark.box.y0);
  }
  const shapes = [...marks].filter((m) => m.kind !== "glyph");
  const { y0, y1 } = shapes.length > 0 ? extent(shapes) : { y0: 0, y1: 0 };
  return y1 - y0 > bodySize * 1.5 ? marks : undefined;
}

/** A line as wide as the column that nothing touches is the frame or the rule around a figure. */
function isFrameLine(line: Mark, marks: readonly Mark[], widest: number): boolean {
  if (!isFractionLine(line) || line.box.x1 - line.box.x0 < widest * 0.95) return false;
  return !marks.some((m) => m !== line && !isFractionLine(m) && m.box.y0 < line.box.y1 + 1 && m.box.y1 > line.box.y0 - 1);
}

function extent(marks: Iterable<Mark>): Box {
  return [...marks].map((m) => m.box).reduce(union);
}
