import type { Box, PrintedFormula } from "@freeloader/core";
import { forbiddenCommand } from "./commands.ts";
import { cheapestPairing } from "./pairing.ts";
import { readPrinted, type Printed } from "./printed.ts";
import { ACCENT, BIG_OPERATOR, cover, DELIMITER, NOT, middleX, middleY, type Sign } from "./sign.ts";
import { drawsSign, typeset, type Typeset, type TypesetSign } from "./typeset.ts";

/**
 * Decides whether LaTeX says what is printed, by typesetting it again: the same signs in the
 * same styles, each at its height and in its size, in the same order, with the same lines.
 * Returns what is wrong, or undefined when the LaTeX is proven. Distances from left to right
 * aren't compared, as every font has its own widths, nor are those between the rows of a table.
 * So it doesn't notice when two columns of a matrix became one, when a column starts at the wrong
 * sign, when dots that fall became dots that lie, or whether a script letter is \mathcal or
 * \mathscr. In places a slash, a prime or a bracket can slip into an index, and an exponent can
 * move from a tall bracket to a relation further on.
 */
export function faultIn(latex: string, formula: PrintedFormula): string | undefined {
  return judged(latex, formula, (printed, set) => compare(printed, set));
}

/**
 * Whether LaTeX is proven but for one thing: some indices are printed in smaller type than it gives
 * them. That is how a paper looks and not what it says, so each such index is typeset smaller as a
 * whole, and then compared like any other.
 */
export function isProvenButForSmallIndices(latex: string, formula: PrintedFormula): boolean {
  return judged(latex, formula, (printed, set) => {
    const smaller = new Set<number>();
    for (;;) {
      const fault = faultBetween(printed, { ...set, signs: set.signs.map((s) => (s.index !== undefined && smaller.has(s.index) ? inSmallestType(s) : s)) }, sizeFault);
      if (!fault) return smaller.size > 0 ? undefined : "proven as it is";
      const next = (fault.signs ?? []).map((s) => (s.size > SMALLEST_SIZE && s.size < 0.85 ? s.index : undefined));
      if (next.length === 0 || next.some((index) => index === undefined)) return fault.what;
      for (const index of next) smaller.add(index!);
    }
  }) === undefined;
}

/** Where an index may have another size, every other sign has to have its own, also one whose size says little elsewhere: only that tells x_{a|_b} from x_a|_b. */
function sizeFault(pairs: readonly Pair[]): string | undefined {
  const other = pairs.find(({ a, b }) => !ACCENT.test(b.char) && !isClose(a.size, b.size));
  return other && `another size: ${keyOf(other.b)}`;
}

function inSmallestType(sign: TypesetSign): TypesetSign {
  const by = Math.min(1, SMALLEST_TYPE / sign.size);
  const { x0, x1, y0, y1 } = sign.box;
  return { ...sign, size: sign.size * by, box: { x0, x1, y0: sign.y + (y0 - sign.y) * by, y1: sign.y + (y1 - sign.y) * by } };
}

function judged(latex: string, formula: PrintedFormula, faultOf: (printed: Printed, set: Typeset) => string | undefined): string | undefined {
  const forbidden = forbiddenCommand(latex, drawsSign);
  if (forbidden) return `not structure: ${forbidden}`;
  const printed = readPrinted(formula);
  if (printed.unknown) return printed.unknown;
  const set = typeset(latex);
  if (!set) return "not valid LaTeX";
  if (set.fake) return `not structure: ${set.fake}`;
  return faultOf(printed, set);
}

/**
 * How far a sign may stand above or below its place next to its neighbours, in em. A raised sign
 * stands 0.36 or more above the line, a lowered one 0.15 below.
 */
const HEIGHT = 0.21;
/** The same within the whole formula: how deep the half of a fraction hangs depends on the font. */
const DRIFT = 0.5;
/** How much larger or smaller. Small type is 0.7 of the text, and the smallest 0.7 of that. */
const SIZE = Math.log(1.22);

/** The smallest type TeX has, 0.5 of the text, and what is clearly larger. */
const SMALLEST_TYPE = 0.5, SMALLEST_SIZE = 0.6;

interface Pair { readonly a: Sign; readonly b: TypesetSign }

interface Fault {
  readonly what: string;
  /** The typeset signs that aren't printed where they should be, when that is the fault. */
  readonly signs?: readonly TypesetSign[];
}

/** An attempt to match a row: how far each row of the tables inside was moved, and what that left over. */
interface Try {
  readonly pairs: Pair[];
  readonly missing: TypesetSign[];
  readonly shifts: ReadonlyMap<string, number>;
}

export function compare(printed: Printed, set: Typeset): string | undefined {
  return faultBetween(printed, set)?.what;
}

function faultBetween(printed: Printed, set: Typeset, faultOf: (pairs: readonly Pair[]) => string | undefined = () => undefined): Fault | undefined {
  const [a, b] = [printed.signs, set.signs];
  const [bagA, bagB] = [bagOf(a), bagOf(b)];
  if (bagA !== bagB) return { what: `other signs: ${difference(a, b)}` };
  if (a.length === 0) return { what: "empty" };
  const pairs = new Map<number | undefined, readonly Pair[]>();
  const rows = byRows(a, b);
  for (const [row, [own, typesetRow]] of rows) {
    const found = matchRow(own, typesetRow);
    if ("what" in found) return found;
    pairs.set(row, found);
    const what = orderFault(found, printed.bars, set.bars) ?? faultOf(found);
    if (what) return { what };
  }
  if (rows.size > 1) {
    const heights = [...rows.values()].map(([own]) => mainHeight(own));
    if (heights.some((h, i) => i > 0 && h - heights[i - 1]! < 0.7)) return { what: "rows that aren't rows" };
    const areas = [...rows.values()].map(([own]) => own.map((sign) => sign.box).reduce(cover));
    if (areas.some((area, i) => areas.slice(0, i).some((above) => isBeside(area, above)))) return { what: "a row beside another" };
  }
  if (printed.bars.length !== set.bars.length) return { what: `${printed.bars.length} upright lines typeset as ${set.bars.length}` };
  // A line is compared with its own row: the rows around it can be shifted to the side.
  const all = [...pairs.values()].flat();
  const what = ruleFault(printed.rules, set.rules.map((rule) => ({ ...rule, beside: pairs.get(rule.rows[0]?.row) ?? all })));
  return what === undefined ? undefined : { what };
}

/** What stands beside a tall bracket is no row of its own, even when it hangs out a little. */
const isBeside = (a: Box, b: Box): boolean => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
const keyOf = (s: Sign): string => `${s.char}${s.style ? ` ${s.style}` : ""}`;
/** Which row of which table inside a sign stands in. */
const rowKey = ({ rows }: Pick<TypesetSign, "rows">): string => JSON.stringify(rows);
const PLAIN = "[]";
const bagOf = (signs: readonly Sign[]): string => signs.map(keyOf).sort().join("\n");

function difference(a: readonly Sign[], b: readonly Sign[]): string {
  const count = new Map<string, number>();
  for (const s of a) count.set(keyOf(s), (count.get(keyOf(s)) ?? 0) + 1);
  for (const s of b) count.set(keyOf(s), (count.get(keyOf(s)) ?? 0) - 1);
  const list = (sign: number) => [...count].filter(([, n]) => n * sign > 0).map(([key, n]) => (Math.abs(n) > 1 ? `${key} (${Math.abs(n)})` : key)).slice(0, 6).join(", ");
  return `missing ${list(1) || "none"}; extra ${list(-1) || "none"}`;
}

function grouped<T>(list: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of list) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

// MARK: Rows

/**
 * When the whole formula is a table, each of its rows is compared on its own. All that stands in one
 * row is above all that stands in the next, so of equal signs the upper ones belong to the upper row.
 */
function byRows(a: readonly Sign[], b: readonly TypesetSign[]): Map<number | undefined, [Sign[], TypesetSign[]]> {
  const outer = b[0]!.rows[0]?.table;
  if (outer === undefined || !b.every((s) => s.rows[0]?.table === outer)) return new Map([[undefined, [[...a], [...b]]]]);
  const rows = new Map<number | undefined, [Sign[], TypesetSign[]]>();
  for (const n of [...new Set(b.map((s) => s.rows[0]!.row))].sort((p, q) => p - q)) rows.set(n, [[], []]);
  const own = grouped(a, keyOf);
  for (const [key, list] of grouped(b, keyOf)) {
    const above = [...own.get(key)!].sort((p, q) => middleY(p) - middleY(q));
    [...list].sort((p, q) => p.rows[0]!.row - q.rows[0]!.row).forEach((sign, i) => {
      const row = rows.get(sign.rows[0]!.row)!;
      row[0].push(above[i]!);
      row[1].push({ ...sign, rows: sign.rows.slice(1) });
    });
  }
  return rows;
}

/** The baseline most of the largest signs share. */
function mainHeight(signs: readonly Sign[]): number {
  const large = signs.filter((s) => s.size > 0.9 && !isLoose(s));
  const heights = (large.length > 0 ? large : signs).map((s) => s.y);
  return mode(heights, 0.05);
}

/** The value with the most others close to it. */
function mode(values: readonly number[], reach: number): number {
  let best = values[0]!, most = 0;
  for (const value of values) {
    const near = values.filter((v) => Math.abs(v - value) <= reach);
    if (near.length > most) [best, most] = [near.reduce((x, y) => x + y, 0) / near.length, near.length];
  }
  return best;
}

/** Large signs hang from the baseline in some fonts and stand on it in others, so their middle counts. */
function isLoose(s: Sign): boolean {
  return BIG_OPERATOR.test(s.char) || DELIMITER.test(s.char) || s.char === "⏞" || s.char === "⏟";
}

// MARK: One row

/**
 * Finds for every typeset sign the printed one. Rows of tables inside may be spaced differently,
 * so a few spacings are tried, and then each row may move as a whole.
 */
function matchRow(a: readonly Sign[], b: readonly TypesetSign[]): readonly Pair[] | Fault {
  const own = grouped(a, keyOf);
  const groups = grouped(b, rowKey);
  const plain = b.filter((s) => s.rows.length === 0 && !isLoose(s));
  const seen = plain.length > 0 ? plain : b;
  const votes = seen.flatMap((s) => (own.get(keyOf(s)) ?? []).filter((p) => isClose(p.size, s.size)).map((p) => p.y - s.y));
  if (votes.length === 0) return { what: "all signs in another size", signs: seen };
  const tables = b.some((s) => s.rows.length > 0);
  const heights = tables ? tableHeights(groups) : new Map<string, number>();
  let best: Try | undefined;
  search: for (const base of [mode(votes, 0.06), ...candidates(votes)]) {
    for (const spacing of tables ? [1, 0.9, 0.8, 0.7, 0.6, 1.1, 1.25, 1.4, 1.6, 1.8] : [1]) {
      const shifts = new Map([...groups.keys()].map((key) => [key, base + (heights.get(key) ?? 0) * (spacing - 1)]));
      const tried = assign(own, b, shifts);
      if (!best || tried.missing.length < best.missing.length) best = tried;
      if (best.missing.length === 0) break search;
    }
  }
  if (tables) best = settleRows(own, b, groups, best!);
  const { missing, pairs } = best!;
  if (missing.length > 0) return { what: `${missing.length} of ${a.length} signs elsewhere: ${missing.slice(0, 5).map(keyOf).join(", ")}`, signs: missing };
  const what = tables ? tableFault(best!, groups) : undefined;
  return what === undefined ? pairs : { what };
}

/** Moves one row of a table at a time to where more of its signs are printed. */
function settleRows(own: ReadonlyMap<string, Sign[]>, b: readonly TypesetSign[], groups: ReadonlyMap<string, TypesetSign[]>, start: Try): Try {
  let best = start;
  for (let round = 0; round < 4 && best.missing.length > 0; round++) {
    const before = best.missing.length;
    for (const [key, signs] of groups) {
      if (!best.missing.some((s) => rowKey(s) === key)) continue;
      const votes = signs.flatMap((s) => (own.get(keyOf(s)) ?? []).map((p) => p.y - s.y)).filter((v) => Math.abs(v - best.shifts.get(key)!) < 2);
      for (const shift of candidates(votes)) {
        const tried = assign(own, b, new Map([...best.shifts, [key, shift]]));
        if (tried.missing.length < best.missing.length) best = tried;
      }
    }
    if (best.missing.length === before) break;
  }
  return best;
}

function candidates(votes: readonly number[]): number[] {
  const bins = grouped(votes, (v) => String(Math.round(v / 0.1)));
  return [...bins.values()].sort((p, q) => q.length - p.length).slice(0, 8).map((bin) => bin.reduce((x, y) => x + y, 0) / bin.length);
}

/** How far each row of a table inside is from the middle of its table. */
function tableHeights(groups: ReadonlyMap<string, TypesetSign[]>): Map<string, number> {
  const rows = [...groups].filter(([key]) => key !== PLAIN).map(([key, signs]) => ({ key, table: signs[0]!.rows.at(-1)!.table, y: mainHeight(signs) }));
  return new Map(rows.map(({ key, table, y }) => {
    const same = rows.filter((r) => r.table === table).map((r) => r.y);
    return [key, y - (Math.min(...same) + Math.max(...same)) / 2];
  }));
}

const isClose = (a: number, b: number): boolean => Math.abs(Math.log(a / b)) < SIZE;

/**
 * Gives equal signs to each other so that their heights and their order from left to right fit best:
 * the same letter can stand in both halves of a fraction.
 */
function assign(own: ReadonlyMap<string, Sign[]>, b: readonly TypesetSign[], shifts: ReadonlyMap<string, number>): Try {
  const pairs: Pair[] = [];
  const missing: TypesetSign[] = [];
  const byX = <S extends Sign>(list: readonly S[]) => [...list].sort((p, q) => middleX(p) - middleX(q));
  for (const [key, list] of grouped(b, keyOf)) {
    const printed = byX(own.get(key)!);
    const set = byX(list);
    const cost = (i: number, j: number) => costOf(printed[i]!, set[j]!, shifts.get(rowKey(set[j]!))!) + 0.04 * (i - j) ** 2;
    const partner = cheapestPairing(set.length, (j, i) => cost(i, j));
    set.forEach((s, j) => {
      const a = printed[partner[j]!]!;
      if (fits(a, s, shifts.get(rowKey(s))!)) pairs.push({ a, b: s });
      else missing.push(s);
    });
  }
  return { pairs, missing, shifts };
}

function costOf(a: Sign, b: Sign, shift: number): number {
  if (!fits(a, b, shift)) return 10;
  return isLoose(b) || a.isPart || b.isPart ? 0.1 * (middleY(a) - middleY(b) - shift) ** 2 : (a.y - b.y - shift) ** 2;
}

function fits(a: Sign, b: Sign, shift: number): boolean {
  if (a.isPart || b.isPart) return Math.abs(middleY(a) - middleY(b) - shift) < 0.75;
  if (isLoose(b)) {
    const [ha, hb] = [a.box.y1 - a.box.y0, b.box.y1 - b.box.y0];
    // Only a bracket that isn't stretched says how large its type is.
    if (/^[()[\]{}⌊⌋⌈⌉⟨⟩]$/u.test(b.char) && ha < 1.1 * a.size && hb < 1.1 * b.size && !isClose(a.size, b.size)) return false;
    // The place of a bracket is as rough as its height, which fonts have in steps.
    return Math.abs(middleY(a) - middleY(b) - shift) < Math.max(a.size < 0.85 && b.size < 0.85 ? DRIFT : 0.3, 0.15 * hb) && ha < hb * 1.9 + 0.3 && hb < ha * 1.9 + 0.3;
  }
  if (ACCENT.test(b.char)) return Math.abs(middleY(a) - middleY(b) - shift) < 0.45;
  return Math.abs(a.y - b.y - shift) < DRIFT && isClose(a.size, b.size);
}

/** The rows of a table inside have to be rows: one below the other, around the line the table stands on. */
function tableFault({ shifts }: Try, groups: ReadonlyMap<string, TypesetSign[]>): string | undefined {
  const rows = [...groups].map(([key, signs]) => ({ parent: rowKey({ rows: signs[0]!.rows.slice(0, -1) }), ...signs[0]!.rows.at(-1), y: mainHeight(signs) + shifts.get(key)!, moved: shifts.get(key)!, size: Math.max(...signs.map((s) => s.size)) }));
  for (const [, table] of grouped(rows.filter((r) => r.table !== undefined), (r) => String(r.table))) {
    table.sort((p, q) => p.row! - q.row!);
    if (table.some((r, i) => i > 0 && r.y - table[i - 1]!.y < 0.7 * r.size)) return "rows that aren't rows";
    const base = shifts.get(table[0]!.parent);
    if (base !== undefined && Math.abs((table[0]!.moved + table.at(-1)!.moved) / 2 - base) > 0.7) return "a table beside its line";
  }
  return undefined;
}

// MARK: Order and lines

/** What stands side by side on the page has to stand in the same order, and what stands over or under a sum has to stay there. */
function orderFault(pairs: readonly Pair[], printedBars: readonly Box[], setBars: readonly Box[]): string | undefined {
  const bars: Pair[] = printedBars.length !== setBars.length ? [] : sortedBars(printedBars).map((box, i) => ({ a: barSign(box), b: { ...barSign(sortedBars(setBars)[i]!), rows: [] } }));
  const all = [...pairs, ...bars];
  const levelled = levelRows(pairs);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const [p, q] = [all[i]!, all[j]!];
    if (sideBySide(p.a, q.a)) {
      const [da, db] = [middleX(q.a) - middleX(p.a), middleX(q.b) - middleX(p.b)];
      // An accent and its letter, or a stroke and what it crosses, share their place.
      if (Math.abs(da) > 0.12 && da * db < 0 && Math.abs(db) > 0.05) return `other order: ${keyOf(p.b)}, ${keyOf(q.b)}`;
      const isWord = [p, q].every(({ b }) => /^[A-Za-z]$/.test(b.char) && b.style !== "italic" && b.style !== "bold italic");
      if (isWord && da > 0 !== da < 0) {
        const [left, right] = da > 0 ? [p, q] : [q, p];
        const [ga, gb] = [right.a.box.x0 - left.a.box.x1, right.b.box.x0 - left.b.box.x1];
        if (ga > 0.25 && ga < 0.6 && gb < 0.12 && Math.abs(left.a.y - right.a.y) < 0.02) return `lost space: ${left.b.char} ${right.b.char}`;
      }
    }
    if (gapBetween(p.a, q.a) < 0.4 && !(inOtherRows(p.b, q.b) ? keepTheirHeights(levelled(p), levelled(q)) : keepTheirHeights(p, q))) return `other heights: ${keyOf(p.b)}, ${keyOf(q.b)}`;
    for (const [op, small] of [[p, q], [q, p]] as const) {
      if (!BIG_OPERATOR.test(op.b.char) || small.b.size > 0.9 * op.b.size) continue;
      const isBesideIt = small.b.box.x0 > op.b.box.x1 + 0.02 && !goesOnFrom(op.b, small.b, all);
      if (isStacked(op.a, small.a) && isBesideIt) return `${keyOf(small.b)} beside ${op.b.char} and not over or under it`;
      if (isStacked(op.b, small.b) && small.a.box.x0 > op.a.box.x1 + 0.1) return `${keyOf(small.b)} over or under ${op.b.char} and not beside it`;
    }
  }
  return accentFault(pairs) ?? gapFault(pairs, all);
}

/** An accent of one letter has to stand over the same letter. */
function accentFault(pairs: readonly Pair[]): string | undefined {
  const letterUnder = (accent: Sign, side: "a" | "b") => {
    const under = pairs.filter((p) => p[side] !== accent && !ACCENT.test(p.b.char) && middleY(p[side]) > middleY(accent) && p[side].box.y0 - accent.box.y1 < 0.5);
    return under.sort((p, q) => Math.abs(middleX(p[side]) - middleX(accent)) - Math.abs(middleX(q[side]) - middleX(accent)))[0];
  };
  for (const { a, b } of pairs) {
    if (!ACCENT.test(b.char) || a.box.x1 - a.box.x0 > 0.6 * a.size) continue;
    const [printed, set] = [letterUnder(a, "a"), letterUnder(b, "b")];
    if (printed && set && keyOf(printed.b) !== keyOf(set.b)) return `${b.char} over ${keyOf(set.b)} and not over ${keyOf(printed.b)}`;
  }
  return undefined;
}

/** A wide gap keeps things apart that aren't one. */
function gapFault(pairs: readonly Pair[], all: readonly Pair[]): string | undefined {
  for (const p of pairs) {
    const after = pairs.filter((q) => q !== p && q.a.box.x0 >= p.a.box.x1 - 0.02 && sideBySide(p.a, q.a)).sort((q, r) => q.a.box.x0 - r.a.box.x0)[0];
    if (!after || after.a.box.x0 - p.a.box.x1 < 1.05 || after.b.box.x0 - p.b.box.x1 > 0.25) continue;
    if (!all.some((r) => r.a.box.x1 > p.a.box.x1 + 0.02 && r.a.box.x0 < after.a.box.x0 - 0.02 && r !== p)) return `lost gap: ${keyOf(p.b)}, ${keyOf(after.b)}`;
  }
  return undefined;
}

/** Whether two neighbours stand to each other as on the page. */
function keepTheirHeights(p: Pair, q: Pair): boolean {
  // Raised on the page and lowered in the LaTeX, or the other way round, is never the same.
  const [up, down] = [p.a.y - q.a.y, p.b.y - q.b.y];
  if (![p, q].some(({ b }) => ACCENT.test(b.char) || BIG_OPERATOR.test(b.char)) && [p, q].every(hasBaseline) && up * down < 0 && Math.min(Math.abs(up), Math.abs(down)) > 0.1) return false;
  if ([p, q].every(hasSmallestSize)) {
    const [da, db] = [Math.abs(p.a.y - q.a.y), Math.abs(p.b.y - q.b.y)];
    if (Math.min(da, db) < 0.03 && Math.max(da, db) > 0.07) return false;
  }
  // Two of a size at two heights are a half of a fraction and what stands beside it. The line between the halves tells them apart.
  if (isStrict(p) && isStrict(q) && Math.abs(p.a.size - q.a.size) < 0.05 && Math.abs(p.a.y - q.a.y) > 0.3 && Math.abs(p.b.y - q.b.y) > 0.3) return true;
  if (isStrict(p) && isStrict(q)) return Math.max(p.a.box.y0, q.a.box.y0) - Math.min(p.a.box.y1, q.a.box.y1) > 0.15 || Math.abs(p.a.y - q.a.y - p.b.y + q.b.y) <= HEIGHT;
  // What is raised or lowered beside a bracket stands above or below its middle.
  const [tall, small] = isStrict(q) ? [p, q] : [q, p];
  if (!isStrict(small) || !DELIMITER.test(tall.b.char) || small.b.size > 0.85 * tall.b.size) return true;
  const [ha, hb] = [middleY(small.a) - middleY(tall.a), middleY(small.b) - middleY(tall.b)];
  return ha * hb > 0 || Math.min(Math.abs(ha), Math.abs(hb)) < 0.12;
}

const isStrict = ({ a, b }: Pair): boolean => !isLoose(b) && !ACCENT.test(b.char) && !a.isPart && !b.isPart && b.char !== "bar" && b.char !== NOT;
const gapBetween = (a: Sign, b: Sign): number => Math.max(a.box.x0, b.box.x0) - Math.min(a.box.x1, b.box.x1);

const sortedBars = (bars: readonly Box[]): Box[] => [...bars].sort((p, q) => p.x0 - q.x0);
const barSign = (box: Box): Sign => ({ char: "bar", style: "", x: box.x0, y: box.y1, size: 1, box });

function sideBySide(a: Sign, b: Sign): boolean {
  const shared = Math.min(a.box.y1, b.box.y1) - Math.max(a.box.y0, b.box.y0);
  if (shared > 0.3 * Math.min(a.box.y1 - a.box.y0, b.box.y1 - b.box.y0) && shared > 0) return true;
  return !isLoose(a) && !isLoose(b) && Math.abs(a.y - b.y) < 0.05 && Math.abs(a.size - b.size) < 0.05;
}

function isStacked(op: Sign, small: Sign): boolean {
  const x = middleX(small);
  return x > op.box.x0 && x < op.box.x1 && (small.box.y0 > op.box.y1 - 0.05 || small.box.y1 < op.box.y0 + 0.05) && small.box.y0 < op.box.y1 + 0.9 && small.box.y1 > op.box.y0 - 0.9;
}

/** Whether a sign ends a wide row of limits, which goes on past its sum without a gap. */
function goesOnFrom(op: Sign, last: Sign, all: readonly Pair[]): boolean {
  const isOutside = (s: Sign) => s.box.y0 > op.box.y1 - 0.05 || s.box.y1 < op.box.y0 + 0.05;
  if (!isOutside(last)) return false;
  const row = all.map(({ b }) => b).filter((s) => s !== last && s.size <= 0.9 * op.size && isOutside(s) && Math.abs(middleY(s) - middleY(last)) < 0.5);
  for (let from = last.box.x0; ; ) {
    const before = row.filter((s) => s.box.x0 < from && s.box.x1 > from - 0.35);
    if (before.length === 0) return false;
    if (before.some((s) => isStacked(op, s))) return true;
    from = Math.min(...before.map((s) => s.box.x0));
  }
}

type TypesetLine = Box & { readonly beside: readonly Pair[] };

/** Each line has to stand between the same signs: a fraction line under one half and over the other. */
function ruleFault(a: readonly Box[], b: readonly TypesetLine[]): string | undefined {
  if (a.length !== b.length) return `${a.length} lines typeset as ${b.length}`;
  const faults = a.map((rule) => b.map((other) => lineFaults(rule, other)));
  const partner = cheapestPairing(a.length, (i, j) => faults[i]![j]!.length);
  const wrong = partner.map((j, i) => faults[i]![j]!).find((list) => list.length > 0);
  return wrong && `a line between other signs: ${wrong.slice(0, 3).join(", ")}`;
}

function lineFaults(rule: Box, other: TypesetLine): string[] {
  const sides = other.beside.map(({ a, b }) => ({ sign: keyOf(b), a: sideOf(a, rule), b: sideOf(b, other) }));
  if (!sides.some((s) => s.a === "above" || s.a === "below")) return ["nothing over or under it"];
  return sides.filter((s) => !agrees(s.a, s.b)).map((s) => `${s.sign} ${s.a} not ${s.b}`);
}

type Side = "above" | "below" | "beside" | "unclear";

function sideOf(sign: Sign, rule: Box): Side {
  const x = middleX(sign);
  if (sign.box.x1 < rule.x0 - 0.02 || sign.box.x0 > rule.x1 + 0.02) return near(sign, rule) ? "beside" : "unclear";
  // It can touch the end of the line and still stand beside it.
  if (x < rule.x0 - 0.1 || x > rule.x1 + 0.1) return near(sign, rule) ? "beside" : "unclear";
  if (x < rule.x0 + 0.05 || x > rule.x1 - 0.05) return "unclear";
  if (!near(sign, rule)) return "unclear";
  const y = (rule.y0 + rule.y1) / 2;
  if (sign.box.y1 < y + 0.05) return "above";
  if (sign.box.y0 > y - 0.05) return "below";
  return "unclear";
}

function near(sign: Sign, rule: Box): boolean {
  return sign.box.y1 > rule.y0 - 0.75 && sign.box.y0 < rule.y1 + 0.75;
}

function agrees(a: Side, b: Side): boolean {
  return a === b || a === "unclear" || b === "unclear";
}

/** Whether two signs stand in different rows of one table. */
function inOtherRows(a: TypesetSign, b: TypesetSign): boolean {
  return a.rows.some(({ table, row }) => b.rows.some((r) => r.table === table && r.row !== row));
}

/** Type of the smallest size with a baseline, brackets too unless they are stretched. There an index moves less than HEIGHT. */
function hasSmallestSize(pair: Pair): boolean {
  const { a, b } = pair;
  if (!isStrict(pair) && !/^[()[\]{}/]$/.test(b.char)) return false;
  return [a, b].every((s) => s.size < 0.6 && s.box.y1 - s.box.y0 < 0.6);
}

/** Moves the rows of tables to where they are printed: how far apart they stand depends on the page. */
function levelRows(pairs: readonly Pair[]): (pair: Pair) => Pair {
  const moved = new Map([...grouped(pairs, ({ b }) => rowKey(b))].map(([key, own]) => {
    const strict = own.filter(isStrict);
    const most = Math.max(...strict.map(({ b }) => b.size));
    const main = strict.filter(({ b }) => b.size > 0.9 * most);
    return [key, mode((main.length > 0 ? main : own).map(({ a, b }) => (main.length > 0 ? a.y - b.y : middleY(a) - middleY(b))), 0.05)];
  }));
  return ({ a, b }) => {
    const by = moved.get(rowKey(b)) ?? 0;
    return { a, b: { ...b, y: b.y + by, box: { ...b.box, y0: b.box.y0 + by, y1: b.box.y1 + by } } };
  };
}

/** Signs that stand on their baseline: brackets too, unless they are stretched. */
function hasBaseline(pair: Pair): boolean {
  const { a, b } = pair;
  return isStrict(pair) || (/^[()[\]{}]$/.test(b.char) && [a, b].every((s) => s.box.y1 - s.box.y0 < 1.1 * s.size));
}
