import type { Column, Metrics, Row } from "./layout.ts";
import { isLabel } from "./chapters.ts";
import { pageOf } from "./contents.ts";
import { splitBoldOpening, splitContinued, splitRunIn } from "./run-in.ts";
import { quietLevels, withQuietTitles } from "./quiet-titles.ts";
import { opensNumberedStatement, opensStatement, readNumber, sequences, type Numbered, type SectionNumber } from "./section-numbers.ts";
import type { Zone } from "./zones.ts";

interface ZonedColumn { readonly column: Column; readonly zones: Zone[] }

/** A row that could open a heading, with what the rows around it say. */
export interface Candidate {
  row: Row;
  zoned: ZonedColumn;
  index: number;
  /** All rows of the title, this one first. */
  rows: Row[];
  /** Distances to the text above and below, in lines. Missing at the edge of a column. */
  above: number | undefined;
  below: number | undefined;
  look: Look;
  /** For a title whose text goes on in its last line: that line as it is printed, and the text. */
  runIn?: { printed: Row; rest: Row };
  /** Only its type parts that title from the text. */
  isOpening?: boolean;
}

/** What names a figure or a table, with or without a mark after its number. */
const CAPTION = /^\s*(?:fig|tab|abb|algorithm)\w*\.? \d/i;

/** How a title is printed, apart from its number, which is sometimes set in another style. */
export interface Look { size: number; bold: boolean; italic: boolean; capitals: boolean; centred: boolean }

/** A title that most papers print without a number, in whatever style the others have. */
const UNNUMBERED = /^(?:abstract|summary|contents|references|bibliography|acknowledge?ments?|appendix|appendices|preface|foreword|index|introduction|conclusions?|discussion)[.:]?$/i;

/**
 * Finds the headings of the whole document and marks their rows. Numbers say most:
 * titles that count up, such as 1, 1.1, 2 or I, A, B, II, are headings however plainly they
 * are printed, and the numbers give their level. What looks like them is one too.
 * Without numbers only the size and weight of the type are left.
 */
export function markHeadings(columns: readonly ZonedColumn[], metrics: Metrics): void {
  const candidates = columns.flatMap((zoned) => candidatesIn(zoned, metrics));
  const numbered = numberedHeadings(candidates, metrics);
  const isOutlined = numbered.size > 2;
  const first = candidates.find((c) => numbered.has(c));
  const front = candidates.filter((c) => first && isInFront(c, first));
  const title = isOutlined ? titleOf(front, metrics) : undefined;
  const known = [...numbered].filter(([c]) => isDistinct(c.look, metrics)).map(([c, level]) => ({ look: c.look, level }));

  // One of them can be anything. Several are how this document prints its smallest titles.
  const openings = candidates.filter((c) => c.isOpening);
  const hasDashed = openings.filter(isDashed).length > 2;
  const lowest = openings.length > 2 && known.length > 0 ? Math.max(...known.map((k) => k.level)) + 1 : undefined;

  const isLoud = (c: Candidate) => (c.runIn ? hasDashed && isDashed(c) : standsOut(c, metrics));
  let inside = 0;
  const between = isOutlined ? quietLevels(numbered, candidates, front, metrics) : undefined;
  const plain = isOutlined ? undefined : withQuietTitles(candidates.filter(isLoud), candidates, metrics);

  let id = 0;
  const taken = new Set<Row>();
  for (const candidate of candidates) {
    // One line can end a title and open another, but is cut only once.
    if (taken.has(candidate.row) || (candidate.runIn && taken.has(candidate.runIn.printed))) continue;
    inside = numbered.get(candidate) ?? inside;
    const level = plain ? plain.get(candidate) : numbered.get(candidate) ?? (candidate === title ? 1 : candidate.isOpening ? lowest : unnumberedLevel(candidate, known, front.includes(candidate), metrics, inside) ?? between?.get(candidate));
    if (plain ? !plain.has(candidate) : level === undefined) continue;
    id++;
    if (candidate.runIn) {
      separate(candidate, candidate.runIn);
      taken.add(candidate.runIn.printed);
    }
    for (const row of candidate.rows) {
      taken.add(row);
      candidate.zoned.zones[candidate.zoned.column.rows.indexOf(row)] = { type: "heading", id, level };
    }
  }
}

/** "Results. –": how letters to a journal print their sections. */
const isDashed = ({ row, isOpening }: Candidate) => isOpening === true && /[–—]\s*$/.test(row.text);

/** Gives a title and the text after it a row each. */
function separate({ rows, zoned }: Candidate, { printed, rest }: { printed: Row; rest: Row }): void {
  const at = zoned.column.rows.indexOf(printed);
  zoned.column.rows.splice(at, 1, rows[rows.length - 1]!, rest);
  zoned.zones.splice(at, 1, { type: "text" }, { type: "text" });
}

function candidatesIn(zoned: ZonedColumn, metrics: Metrics): Candidate[] {
  const { column, zones } = zoned;
  const line = metrics.leading * metrics.bodySize;
  return column.rows.flatMap((row, index) => {
    if (zones[index]!.type !== "text" || row.mono || CAPTION.test(row.text) || !/\p{L}/u.test(row.text) || isEntry(row, column)) return [];
    const before = column.rows[index - 1];
    const above = before && (row.baseline - before.baseline) / line;
    // What hangs below makes it a point or a definition in a list.
    const isPoint = hangsBelow(row, column.rows[index + 1]);
    const [title, rest] = (isPoint && readNumber(row.text)?.parts.length === 1 ? undefined : splitRunIn(row)) ?? [];
    if (title && rest) return [{ row: title, zoned, index, rows: [title], look: lookOf(title, column), above, below: undefined, runIn: { printed: row, rest } }];
    const next = column.rows[index + 1];
    const isFull = column.right - row.x1 < metrics.bodySize;
    const [end, text] = (isFull && next && zones[index + 1]!.type === "text" && readNumber(row.text)?.isPunctuated && !readNumber(next.text)?.isPunctuated ? splitContinued(row, next) : undefined) ?? [];
    if (end && text) return [{ row, zoned, index, rows: [row, end], look: lookOf(row, column), above, below: undefined, runIn: { printed: next!, rest: text } }];
    const [opening, after] = (!isPoint && (above === undefined || above > 1.2) ? splitBoldOpening(row) : undefined) ?? [];
    if (opening && after) return [{ row: opening, zoned, index, rows: [opening], look: lookOf(opening, column), above, below: undefined, runIn: { printed: row, rest: after }, isOpening: true }].filter((c) => above === undefined || above > 1.5 || isDashed(c));
    const look = lookOf(row, column);
    const rows = [row];
    for (let next = index + 1; column.rows[next] && zones[next]!.type === "text" && goesOn(rows, column.rows[next]!, column, look, metrics); next++) rows.push(column.rows[next]!);
    const below = column.rows[index + rows.length];
    return [{
      row, zoned, index, rows, look, above,
      below: below && (below.baseline - rows[rows.length - 1]!.baseline) / line,
    }];
  });
}

/** A line of a table of contents: a title with the number of its page at the edge. */
function isEntry(row: Row, column: Column): boolean {
  return pageOf(row) !== undefined && column.right - row.x1 < row.size;
}

/** Whether a title runs on in the next row. In the style of the text, only a full line does, or a long one in the middle. */
function goesOn(rows: readonly Row[], next: Row, column: Column, look: Look, metrics: Metrics): boolean {
  const last = rows[rows.length - 1]!;
  if (next.baseline - last.baseline >= look.size * Math.max(1.5, metrics.leading * 1.15)) return false;
  // "2.1" below "2" opens a title of its own, and so does "2.2" below "2.1".
  if (isBelowNumber(rows[0]!, next) || countsOn(rows[0]!, next) || opensNumberedStatement(next.text)) return false;
  // Right below the first word after the number.
  const isUnder = rows[0]!.cells.length === 2 && Math.abs(next.x0 - rows[0]!.cells[1]!.box.x0) < 1;
  if (isDistinct(look, metrics)) {
    const own = lookOf(next, column);
    // The further words of small capitals may all begin with a small one.
    const isAlike = Math.abs(own.size - look.size) < 0.15 || (look.capitals && own.centred && (look.centred || last.x1 - last.x0 > (column.right - column.left) * 0.85) && own.size < look.size && own.size > look.size * 0.75);
    // A formula in a bold title can be in another style.
    const isBold = own.bold || (look.centred && own.centred && look.bold && next.cells[0]!.pieces[0]!.strong);
    return isAlike && isBold === look.bold && own.italic === look.italic && (!look.capitals || own.capitals || isUnder);
  }
  if (Math.abs(next.size - last.size) >= 0.15) return false;
  const after = column.rows[column.rows.indexOf(next) + 1];
  const isFull = isUnder || column.right - last.x1 < metrics.bodySize * 4 || (look.centred && lookOf(next, column).centred && last.x1 - last.x0 > (column.right - column.left) * 0.5);
  return rows.length < 3 && isFull && after !== undefined && after.baseline - next.baseline > metrics.leading * metrics.bodySize * 1.12;
}

/** Whether two rows open with section numbers, the second one a part of the first: "2.1" below "2", or "1." below "B.". */
function isBelowNumber(row: Row, next: Row): boolean {
  const [outer, inner] = [readNumber(row.text), readNumber(next.text)];
  if (!outer || !inner) return false;
  const isInner = (kind: SectionNumber["kind"]) => kind === (outer.kind === "roman" ? "letter" : outer.kind === "letter" ? "decimal" : undefined);
  if (outer.isPunctuated && inner.isPunctuated && inner.parts.length === 1 && inner.parts[0] === 1 && isInner(inner.kind)) return true;
  return inner.parts.length === outer.parts.length + 1 && outer.parts.every((part, i) => part === inner.parts[i]);
}

/** Whether two rows open with section numbers that follow each other, such as "2.1" and "2.2". */
function countsOn(row: Row, next: Row): boolean {
  const [one, other] = [readNumber(row.text), readNumber(next.text)];
  if (!one || other?.kind !== one.kind || other.parts.length !== one.parts.length || !(other.isPunctuated || other.parts.length > 1)) return false;
  return other.parts.every((part, i) => part === one.parts[i]! + (i === one.parts.length - 1 ? 1 : 0));
}

// MARK: With numbers

function numberedHeadings(candidates: readonly Candidate[], metrics: Metrics): Map<Candidate, number> {
  // Below "Appendix" or "Supplementary material" the parts are counted from the first one again.
  let isAppended = false;
  const hasLargeTitles = haveLargeTitles(candidates, metrics);
  const found = candidates.flatMap((candidate): (Numbered & { candidate: Candidate })[] => {
    if (/^(?:appendi(?:x|ces)|supplement(?:ary|al)?(?:\s+(?:materials?|information))?)$/i.test(candidate.row.text.trim())) isAppended = true;
    const number = readNumber(candidate.row.text);
    const isPlain = !isDistinct(candidate.look, metrics);
    if ((isPlain && hasLargeTitles) || isStep(candidate, number, metrics)) return [];
    return number && isApart(candidate, number, metrics) && readsAsTitle(candidate, number, metrics) ? [{ number, candidate, look: `${keyOf(candidate.look)} ${hasLikeNumber(candidate, number)}`, isCapitals: candidate.look.capitals, isDistinct: !isPlain, size: candidate.look.size, isAppended }] : [];
  });
  return new Map(sequences(found).map(({ item, level }) => [item.candidate, level]));
}

/** Several titles in one large type without numbers. Then what is counted in the type of the text is no title. */
function haveLargeTitles(candidates: readonly Candidate[], { largestText }: Metrics): boolean {
  const isTitle = (text: string) => /^(?=\p{Lu}).*\p{L}{3}/u.test(text) && !/[=<>|]|[.,;:]$/.test(text);
  const large = candidates.filter((c) => c.look.size >= largestText * 1.15 && isParted(c) && !readNumber(c.row.text) && isTitle(c.row.text.trim())).map(({ look }) => keyOf(look));
  return large.some((key) => large.filter((other) => other === key).length > 2);
}

/** One of several steps right below each other, with no text between them. Two of them in the type of the text are some only from the first one on, as a section can be empty. */
function isStep({ zoned: { column }, index, rows, look }: Candidate, number: SectionNumber | undefined, metrics: Metrics): boolean {
  if (number?.parts.length !== 1 || look.size > metrics.largestText * 1.05) return false;
  const counts = (row: Row | undefined, value: number) => {
    const other = row && readNumber(row.text);
    return other?.kind === number.kind && other.parts.length === 1 && other.parts[0] === value;
  };
  let [before, after] = [0, 0];
  while (counts(column.rows[index - 1 - before], number.parts[0]! - 1 - before)) before++;
  while (counts(column.rows[index + rows.length + after], number.parts[0]! + 1 + after)) after++;
  return before + after > 1 || (!isDistinct(look, metrics) && before + after === 1 && number.parts[0]! - before === 1);
}

/** Whether the number is as bold as its title. That of a point in a list often is not. */
function hasLikeNumber({ row, look }: Candidate, number: SectionNumber): boolean {
  const first = row.cells[0]!.pieces.find((p) => p.text.trim());
  return first === undefined || first.strong === look.bold || first.text.trim().length > number.length;
}

function readsAsTitle(candidate: Candidate, number: SectionNumber, metrics: Metrics): boolean {
  const { rows, row, look, zoned } = candidate;
  const title = rows.map((r) => r.text).join(" ").trim().slice(number.length).trim();
  const { left, right } = zoned.column;
  if (row.x0 > (left + right) / 2 || title.length > 300 || opensStatement(title)) return false;
  // A single letter can be a sign as well.
  if (number.kind === "letter" && !number.isPunctuated && (!/^\p{Lu}\p{L}/u.test(title) || !isDistinct(look, metrics))) return false;
  // After a number such as "4.1." or with white around it, a title can be as short as "46Sc".
  const isLong = /\p{L}{3}|^\p{Lu}{2}$|\p{L}{2}-\p{L}{2}/u.test(title) || (number.parts.length > 1 && (number.isPunctuated || isParted(candidate)) && /\p{Lu}/u.test(title));
  return isLong && /^["“‘'(]?[\p{Lu}\p{Nd}\p{Lo}\p{Script=Greek}]|^\p{Ll}[\p{Ll}-]\p{Ll}?/u.test(title) && !/[;,]$/.test(title);
}

/** A title stands apart from the text above it, and one in the style of the text also from the text below. */
function isApart(candidate: Candidate, number: SectionNumber, metrics: Metrics): boolean {
  const { above, below, look, row, rows, index, zoned, runIn } = candidate;
  const before = zoned.column.rows[index - 1];
  const last = rows[rows.length - 1]!;
  // "1) Of the stars:" stands right below the text, and its own follows in the same line or the next one.
  const opensText = runIn !== undefined || (number.isPunctuated && last.text.trim().endsWith(":"));
  const isMiddle = before !== undefined && look.capitals && look.centred && !lookOf(before, zoned.column).centred;
  if (isDistinct(look, metrics)) return before === undefined || above! > 1.15 || isMiddle || isBelowNumber(before, row) || (opensText && !hangs(runIn?.printed ?? last, zoned.column));
  if (isOnlyNumberBold(row, number)) return false;
  // "2.1" can't open a line of text that ends early, unless it is a title.
  const endsEarly = zoned.column.right - last.x1 > metrics.bodySize * 4;
  if (number.parts.length > 1 && number.isPunctuated && endsEarly && (above === undefined || above > 1.2)) return true;
  return (above === undefined || above > 1.2) && below !== undefined && below > 1.12;
}

/** As that of an entry in a list can be. */
function isOnlyNumberBold(row: Row, number: SectionNumber): boolean {
  const [first, ...rest] = row.cells.flatMap((cell) => cell.pieces).filter((p) => p.text.trim());
  return first!.strong && first!.text.trim().length <= number.length && !rest.some((p) => p.strong);
}

/** Whether the next line is set in below the text of this one. */
const hangsBelow = (row: Row, next: Row | undefined) => next !== undefined && next.x0 > row.x0 + row.size * 0.5 && next.baseline - row.baseline < row.size * 1.5;

/** The further lines of a point in a list are set in below its text. Those of a paragraph start at the edge. */
function hangs(row: Row, column: Column): boolean {
  const next = column.rows[column.rows.indexOf(row) + 1];
  return !next || next.x0 > column.left + 2;
}

// MARK: Without numbers

/** What the first page prints above the first section, in any column: the title, the authors and where they work. */
function isInFront({ row }: Candidate, { row: first }: Candidate): boolean {
  return row.page === 1 && (first.page > 1 || row.baseline < first.baseline - 1);
}

/** The title of the document is the largest type before the first heading. */
function titleOf(front: readonly Candidate[], { largestText }: Metrics): Candidate | undefined {
  const largest = front.filter((c) => c.row.page === front[0]!.row.page).reduce<Candidate | undefined>((a, b) => (a && a.row.size >= b.row.size ? a : b), undefined);
  return largest && largest.row.size >= largestText * 1.15 ? largest : undefined;
}

interface Known { look: Look; level: number }

/** A title without a number has the level of those it looks like. On the first page, names look like titles too. */
function unnumberedLevel(candidate: Candidate, known: readonly Known[], isFront: boolean, metrics: Metrics, inside: number): number | undefined {
  const { look, row, rows, above } = candidate;
  if (candidate.runIn) return undefined;
  const text = rows.map((r) => r.text).join(" ").trim();
  const number = readNumber(row.text);
  if (number && !hasLikeNumber(candidate, number)) return undefined;
  const isLabelled = isLabel(candidate.zoned.column.rows[candidate.index - 1]?.text ?? "");
  const isNamed = UNNUMBERED.test(text);
  const isAlone = isParted(candidate);
  // Words in italics stand apart in many places, such as theorems. Only a usual title needs no type of its own.
  const isLikeKnown = isAlone && /[\p{L}]\.$/u.test(text) && look.size > metrics.largestText * 1.05 && known.some((k) => keyOf(k.look) === keyOf(look));
  const isStrong = look.bold || look.capitals || look.size > metrics.largestText * 1.05 || (isNamed && look.centred && isAlone);
  if (!isStrong || (above !== undefined && above < 1.15 && !isLabelled) || row.cells.length > 1 || text.length > 150 || (/[,;:]$|\w\.$/.test(text) && !isNamed && !isLikeKnown) || !/^(?=[\p{L}\p{N}"“‘(]).*\p{L}{3}(?!\p{N})/u.test(text)) return undefined;
  if ((isFront && row.page === 1 && !isNamed) || endsPlain(candidate)) return undefined;
  const alike = known.filter((k) => keyOf(k.look) === keyOf(look));
  const levels = alike.filter((k) => k.look.capitals === look.capitals).map((k) => k.level);
  // Where the titles of several levels look the same, one without a number is a part of the one before it.
  if (levels.length > 0) return new Set(levels).size > 1 && inside > 1 && !isNamed ? inside + 1 : Math.min(...levels);
  // Below titles in capitals, the same type in small letters is one further down.
  const isBelow = !isNamed && !look.capitals && alike.some((k) => k.look.centred === look.centred);
  if (isBelow && above !== undefined && isAlone) return Math.max(...alike.map((k) => k.level)) + 1;
  if (isNamed) return bySize(look, known);
  if (standsOut(candidate, metrics)) return bySize(look, known);
  return (above !== undefined || look.centred) && known.length > 0 && standsAlone(candidate) ? Math.max(...known.map((k) => k.level)) + 1 : undefined;
}

/** With white above and below. */
const isParted = ({ above, below }: Candidate) => (above === undefined || above > 1.5) && below !== undefined && below > 1.2;

/** A few words in bold on a line of their own, which are no sentence and no label of a figure. */
function standsAlone(candidate: Candidate): boolean {
  const text = candidate.rows.map((r) => r.text).join(" ").trim();
  return candidate.look.bold && isParted(candidate) && /^(?=\p{Lu}).*\p{L}{3}(?!\p{N}).*(?<![.:;,?!])$/u.test(text);
}

/** As deep as titles of its size, or else one further down than all that are larger. */
function bySize(look: Look, known: readonly Known[]): number {
  const levels = (test: (k: Known) => boolean) => known.filter(test).map((k) => k.level);
  const same = levels((k) => Math.abs(k.look.size - look.size) <= 0.15 && !(look.italic && !k.look.italic));
  return same.length > 0 ? Math.min(...same) : Math.max(0, ...levels((k) => k.look.size > look.size - 0.15)) + 1;
}

/** In a document without numbers: larger type, or bold type a little larger than the text. */
function standsOut(candidate: Candidate, { largestText }: Metrics): boolean {
  const { row, above } = candidate;
  const isNumber = (row.cells.length === 2 || row.size >= largestText * 1.3) && /^(?:\d+|[A-Z])(?:\.\d+)*\.?$/.test(row.cells[0]!.text.trim());
  if ((row.cells.length > 1 && !isNumber) || isAuthors(candidate)) return false;
  if (row.size >= largestText * 1.3) return true;
  if (candidate.look.centred && above !== undefined && standsAlone(candidate)) return true;
  return row.bold && (above === undefined || above > 1.2) && (row.size > largestText * 1.03 || (row.italic && row.size >= largestText * 0.99));
}

/** Several names with the signs or numbers of their notes, in large type below the title. */
const isAuthors = ({ rows }: Candidate) => (rows.map((r) => r.text).join(" ").match(/\p{Ll}[\d∗*†‡§¶⋆]+(?=[,\s]|$)/gu)?.length ?? 0) > 1;

/** Opens in bold, and not with the whole line: a label in front of its text. */
function endsPlain({ rows }: Candidate): boolean {
  const words = rows.flatMap((r) => r.cells).flatMap((c) => c.pieces).filter((p) => /\p{L}{2}/u.test(p.text));
  return words[0]?.strong === true && !words[words.length - 1]!.strong;
}

// MARK: Looks

function lookOf(row: Row, { left, right }: Column): Look {
  // The space after a number belongs to no piece where the title is a cell of its own.
  let skip = row.text.slice(0, readNumber(row.text)?.length ?? 0).replace(/\s/g, "").length;
  const pieces = row.cells.flatMap((cell) => cell.pieces).flatMap((p) => {
    const from = [...p.text].findIndex((char) => char.trim() !== "" && skip-- <= 0);
    const text = from < 0 ? "" : [...p.text].slice(from).join("");
    return /\p{L}/u.test(text) ? [{ ...p, text }] : [];
  });
  const share = (test: (p: (typeof pieces)[number]) => boolean) => {
    const letters = (list: typeof pieces) => list.reduce((n, p) => n + p.text.trim().length, 0);
    return letters(pieces.filter(test)) > letters(pieces) * 0.7;
  };
  // A name within a bold title can be in type of its own.
  const isFramed = pieces.length > 2 && pieces[0]!.strong && pieces[pieces.length - 1]!.strong;
  const inSmall = row.cells.flatMap((cell) => cell.runs).filter((run) => run.smallCapitals).reduce((n, run) => n + run.text.trim().length, 0);
  // Greek letters are signs, which stay as they are.
  const capitals = isCapitals(pieces.map((p) => p.text).join(" ").replace(/(?<!\S)\p{Script=Greek}(?=[-\s])/gu, "")) || inSmall > row.text.trim().length * 0.6;
  return {
    // Small capitals are capitals of two sizes, and at times only the number has the larger one.
    size: capitals ? Math.max(...row.cells.flatMap((c) => c.pieces).filter((p) => /[\p{L}\p{N}]/u.test(p.text)).map((p) => p.size)) : row.size, bold: isFramed || share((p) => p.strong), italic: share((p) => p.emphasis),
    capitals,
    centred: isCentred(row, left, right),
  };
}

/** With the same white on both sides. Where there is little of it, only exactly the same counts. */
function isCentred({ x0, x1, size }: Row, left: number, right: number): boolean {
  const offset = Math.abs((x0 + x1) / 2 - (left + right) / 2);
  return (offset < 6 && x0 > left + size) || (offset < 1 && x0 > left + 2);
}

const isCapitals = (text: string) => (text.match(/\p{L}/gu)?.length ?? 0) > 2 && text === text.toUpperCase();

/** Whether a title differs from running text by its type alone. */
function isDistinct(look: Look, { largestText }: Metrics): boolean {
  return look.bold || look.italic || look.capitals || look.size > largestText * 1.05;
}

const keyOf = (l: Look) => [Math.round(l.size * 5), l.bold, l.italic].join(" ");
