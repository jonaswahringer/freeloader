import type { Box } from "../engine.ts";
import { fitBrackets, isTall, joinBraces, joinSigns, type ReadLine } from "./join.ts";
import { RELATIONS } from "./names.ts";
import { byX, coverOf, hangingAt, heightOf, isPrime, isPrimeSign, isSenseless, largest, middleX, middleY, mostAgreed, topOf, without, type Item, type Line, type Node } from "./node.ts";
import type { Ink } from "./signs.ts";

/**
 * Finds what a formula is made of from where its signs stand, by the rules TeX sets formulas
 * with. From the inside out: the shortest line first, so that a fraction inside a fraction is
 * one thing by the time its outer line is looked at. Returns undefined when some
 * ink is left over, or what was read makes no sense.
 */
export function readFormula({ nodes, rules, bars }: Ink): Line | undefined {
  const reader = new Reader(bars);
  let list = joinSigns(fitBrackets(nodes), (own) => reader.readLine(own));
  const waiting = rules.filter((rule) => !isArmOfBrace(rule, nodes)).sort((a, b) => width(a) - width(b));
  while (waiting.length > 0) {
    const rule = waiting.shift()!;
    const found = reader.readRule(rule, list, waiting);
    if (found) list = [...without(list, found.from), found.node];
    else reader.leftRules.push(rule);
  }
  const line = reader.readLine(list);
  return reader.isInkLeft || isSenseless(line) ? undefined : line;
}

/** A brace that lies is drawn as four tips, with lines between them. */
function isArmOfBrace(rule: Box, nodes: readonly Node[]): boolean {
  return nodes.some((n) => n.kind === "piece" && /[⏞⏟]/.test(n.piece) && rule.y0 > n.box.y0 - 0.1 && rule.y1 < n.box.y1 + 0.1 && rule.x0 < n.box.x1 + 0.1 && rule.x1 > n.box.x0 - 0.1);
}

/** Accents are joined with their letters before the lines are looked at, so a line can stand between the two. */
function isBetweenAccentAndLetter(rule: Box, node: Node): boolean {
  const { box } = node;
  const isAtEnds = Math.abs(box.x0 - rule.x0) < 0.25 && Math.abs(box.x1 - rule.x1) < 0.25;
  return node.kind === "covered" && node.side === "over" && isAtEnds && rule.y0 > box.y0 && rule.y1 < (box.y0 + box.y1) / 2;
}

const width = (box: Box): number => box.x1 - box.x0;

interface Found {
  readonly node: Node;
  readonly from: readonly Node[];
}

class Reader {
  /** Lines that are no part of a sign or a fraction. They can stand between the rows of a table. */
  readonly leftRules: Box[] = [];
  readonly #bars: readonly Box[];
  /** The lines that were found to be part of a table. */
  readonly #inTables = new Set<Box>();

  constructor(bars: readonly Box[]) {
    this.#bars = bars;
  }

  get isInkLeft(): boolean {
    return [...this.leftRules, ...this.#bars].some((line) => !this.#inTables.has(line));
  }

  /** Everything between two brackets, over a fraction line, in an index: any part of a formula is read with this. */
  readLine(nodes: readonly Node[]): Line {
    return this.#readPart(nodes).line;
  }

  /** A part of a formula and its baseline. That of a matrix or of several rows is known once they are read. */
  #readPart(nodes: readonly Node[]): { line: Line; y: number } {
    const readLine = (own: readonly Node[]) => this.readLine(own);
    const list = this.#joinTables(joinStacks(joinLimits(this.#joinSmallRows(joinBraces(withFractionsInIndices(nodes), readLine)), readLine), readLine));
    const beside = numberBeside(list);
    if (beside) {
      const { line, y } = this.#readPart(without(list, beside));
      const rows = line.items.flatMap(({ node }) => (node ? [node] : []));
      return { line: toLine([...beside.map((n) => ({ ...n, y })), ...rows], readLine), y };
    }
    const rows = splitRows(list);
    if (rows.length < 2) return { line: toLine(list, readLine), y: baseline(list) };
    const middle = middleOf(list);
    return { line: { size: middle.size, items: [{ gap: 0, node: { ...middle, kind: "table", rows: rows.map((row) => [this.readLine(row)]), bars: [], rules: [] } }] }, y: middle.y };
  }

  // MARK: Lines that lie

  /** The root, the fraction or the covered letters a line belongs to. `walls` are the longer lines around it. */
  readRule(rule: Box, nodes: readonly Node[], walls: readonly Box[]): Found | undefined {
    const root = this.#readRoot(rule, nodes);
    if (root || isBetweenRows(rule, nodes, walls)) return root;
    return this.#readFraction(rule, nodes, walls) ?? this.#readCovered(rule, nodes, walls);
  }

  #readRoot(rule: Box, nodes: readonly Node[]): Found | undefined {
    const isRoot = (n: Node) => n.kind === "piece" && /[√│┌]/.test(n.piece);
    const hook = nodes.filter((n) => isRoot(n) && Math.abs(n.box.x1 - rule.x0) < 0.15 && Math.abs(n.box.y0 - rule.y0) < 0.12 && n.box.y1 > rule.y1 + 0.2)[0];
    if (!hook) return undefined;
    // A tall one is put together from pieces.
    const pieces = [hook];
    for (const n of nodes.filter(isRoot).sort((a, b) => a.box.y0 - b.box.y0)) if (!pieces.includes(n) && Math.abs(middleX(n) - middleX(hook)) < 0.6 && n.box.y0 < coverOf(pieces).y1 + 0.12 && n.box.y0 > hook.box.y0) pieces.push(n);
    const box = coverOf(pieces);
    const body = nodes.filter((n) => !pieces.includes(n) && middleX(n) > rule.x0 - 0.05 && middleX(n) < rule.x1 + 0.08 && middleY(n) > rule.y0 && middleY(n) < box.y1 + 0.15);
    if (body.length === 0) return undefined;
    const size = largest(body);
    const index = nodes.filter((n) => !pieces.includes(n) && n.size < 0.65 * size && middleX(n) < rule.x0 && n.box.x0 > box.x0 - 0.35 && n.box.y1 < middleY({ ...hook, box }) + 0.1 && n.box.y1 > box.y0 - 0.3);
    const from = [...pieces, ...body, ...index];
    const { line, y } = this.#readPart(body);
    return { from, node: { kind: "root", body: line, ...(index.length > 0 ? { index: this.readLine(index) } : {}), box: { ...coverOf(from), x1: rule.x1 }, y, size } };
  }

  #readFraction(rule: Box, nodes: readonly Node[], walls: readonly Box[]): Found | undefined {
    const top = halfOf(rule, nodes, walls, "over");
    const bottom = halfOf(rule, nodes, walls, "under");
    if (top.length === 0 || bottom.length === 0) return undefined;
    // What is further up than a numerator is the row above, and the line only covers what is under it.
    if (isRowAbove(rule, top) && this.#readCovered(rule, nodes, walls)) return undefined;
    const from = [...top, ...bottom];
    const inner = largest(from);
    const middle = (rule.y0 + rule.y1) / 2;
    // In a line of text the halves are set in small type, and in an index in the smallest. There are fractions with halves as large as their line too.
    // What stands at the middle of its line tells for sure, and there is no type smaller than the smallest.
    const isOnAxis = (n: Node) => (n.kind === "sign" && /^[-+=<>]$/.test(n.latex) ? Math.abs(middleY(n) - middle) < 0.1 : n.size < 0.6 && Math.abs(n.y - middle - 0.25 * n.size) < 0.04);
    const isBeside = (n: Node) => n.size < inner + 0.1 && !from.includes(n) && isOnAxis(n) && Math.max(n.box.x0 - rule.x1, rule.x0 - n.box.x1) < 0.3;
    const size = nodes.find(isBeside)?.size ?? (inner > 0.6 ? 1 : 0.7);
    return { from, node: { kind: "fraction", top: this.readLine(top), bottom: this.readLine(bottom), box: coverOf([...from, { box: rule, y: 0, size: 0 }]), y: middle + 0.25 * size, size } };
  }

  #readCovered(rule: Box, nodes: readonly Node[], walls: readonly Box[]): Found | undefined {
    const accented = nodes.find((n) => isBetweenAccentAndLetter(rule, n));
    if (accented?.kind === "covered") {
      const { body, y, size, box } = accented;
      const letter: Node = { kind: "covered", command: "\\overline", side: "over", body, box: { ...box, y0: rule.y0 }, y, size };
      return { from: [accented], node: { ...accented, body: { size, items: [{ gap: 0, node: letter }] } } };
    }
    for (const [side, command] of [["under", "\\overline"], ["over", "\\underline"]] as const) {
      const body = closestTo(rule, nodes, walls, side);
      if (body.every((n) => n.kind === "piece")) continue;
      const box = coverOf(body);
      if (Math.abs(box.x0 - rule.x0) > 0.25 || Math.abs(box.x1 - rule.x1) > 0.25) continue;
      const { line, y } = this.#readPart(body);
      return { from: body, node: { kind: "covered", command, side: side === "under" ? "over" : "under", body: line, box: coverOf([...body, { box: rule, y: 0, size: 0 }]), y, size: largest(body) } };
    }
    return undefined;
  }

  // MARK: Tables

  /** Where all signs between two tall brackets are small, none of them can be an index. So they are rows, as in a binomial in a line of text. */
  #joinSmallRows(nodes: readonly Node[]): Node[] {
    let list = [...nodes];
    for (const open of byX(list.filter(isBracket).filter((n) => isOpening(n) && isTall(n)))) {
      const close = list.includes(open) ? closeOf(open, list) : undefined;
      if (!close) continue;
      const inside = insideOf(open, close, list);
      if (inside.length === 0 || largest(inside) > 0.85 * open.size) continue;
      const rows = splitRows(inside);
      const middle = centreOf(inside);
      if (rows.length !== 2 || rows.some((row) => coverOf(row).x0 > middle || coverOf(row).x1 < middle)) continue;
      const from = [open, ...inside, close];
      list = [...without(list, from), { ...middleOf(from), kind: "table", rows: rows.map((row) => [this.readLine(row)]), open: open.latex, close: close.latex, bars: [], rules: [] }];
    }
    return list;
  }

  /** What stands in several rows between two tall brackets is a matrix, and after a single one it is a list of cases. */
  #joinTables(nodes: readonly Node[]): Node[] {
    let list = [...nodes];
    // The innermost ones start last.
    for (const open of byX(list.filter(isBracket).filter((n) => isOpening(n) && heightOf(n) > 1.5 * n.size)).reverse()) {
      if (!list.includes(open)) continue;
      const close = closeOf(open, list);
      if (!close && open.latex !== "\\{") continue;
      const all = insideOf(open, close, list);
      const inside = close ? all : withoutEnd(all, middleY(open) + 0.25 * open.size);
      const rows = splitRows(inside);
      if (rows.length < 2) continue;
      const beside = close && this.#rowsBesideBar(inside);
      if (beside) {
        list = [...without(list, beside.from), beside.node];
        continue;
      }
      const from = [open, ...inside, ...(close ? [close] : [])];
      const table = this.#readTable(rows, open.box.x1, close?.box.x0 ?? Infinity);
      list = [...without(list, from), { ...middleOf(from), kind: "table", ...table, open: open.latex, ...(close ? { close: close.latex } : {}) }];
    }
    const last = byX(list).at(-1);
    const isGroup = last && isBracket(last) && last.latex === "\\}" && heightOf(last) > 1.5 * last.size && !list.some((n) => isBracket(n) && n.latex === "\\{" && isTall(n));
    const group = isGroup ? this.#rowsIn(without(list, [last])) : undefined;
    return group && last ? [group, last] : list;
  }

  /** Several rows beside a tall bar, with one line on its other side, as the parameters of a hypergeometric function stand. */
  #rowsBesideBar(inside: readonly Node[]): Found | undefined {
    for (const bar of inside.filter((n) => isBracket(n) && n.side === "either" && heightOf(n) > 1.5 * n.size)) {
      const sides = [inside.filter((n) => middleX(n) < bar.box.x0), inside.filter((n) => middleX(n) > bar.box.x1)];
      const [many, one] = splitRows(sides[0]!).length > 1 ? [sides[0]!, sides[1]!] : [sides[1]!, sides[0]!];
      const node = one.length > 0 && splitRows(one).length === 1 ? this.#rowsIn(many) : undefined;
      if (node) return { node, from: many };
    }
    return undefined;
  }

  /** Several rows without a bracket of their own. */
  #rowsIn(nodes: readonly Node[]): Node | undefined {
    const rows = splitRows(nodes);
    return rows.length < 2 ? undefined : { ...middleOf(nodes), kind: "table", rows: rows.map((row) => [this.readLine(row)]), bars: [], rules: [] };
  }

  #readTable(rows: readonly (readonly Node[])[], left: number, right: number): { rows: Line[][]; bars: number[]; rules: number[] } {
    const columns: { x0: number; x1: number }[] = [];
    // A gap between two brackets of a row is no gap between columns.
    const pairs = rows.flatMap((row) => row.filter(isBracket).filter((n) => n.side === "open").flatMap((open) => {
      const close = closeOf(open, row);
      return close ? [middleOf([open, close])] : [];
    }));
    for (const { box } of byX([...rows.flat(), ...pairs])) {
      const last = columns.at(-1);
      if (last && box.x0 - last.x1 < COLUMN_GAP) last.x1 = Math.max(last.x1, box.x1);
      else columns.push({ x0: box.x0, x1: box.x1 });
    }
    const isIn = (n: Node, { x0, x1 }: { x0: number; x1: number }) => middleX(n) >= x0 && middleX(n) <= x1;
    const cellsOf = (column: { x0: number; x1: number }) => rows.map((row) => row.filter((n) => isIn(n, column))).filter((cell) => cell.length > 0);
    // In a list of cases, the "if" is a part of its condition however wide the space behind it is, and so is what goes on behind a space in one row only.
    const isGoingOn = (column: { x0: number; x1: number }, next: { x0: number; x1: number }) =>
      (column !== columns[0] && cellsOf(column).every(([first, ...more]) => first?.kind === "word" && more.length === 0)) || (cellsOf(next).length === 1 && next.x0 - column.x1 < 0.8);
    for (let i = columns.length - 2; right === Infinity && i >= 0; i--) if (isGoingOn(columns[i]!, columns[i + 1]!)) columns.splice(i, 2, { x0: columns[i]!.x0, x1: columns[i + 1]!.x1 });
    const area = coverOf(rows.flat());
    const isInside = (b: Box) => b.x0 > left - 0.2 && b.x1 < right + 0.2 && b.y0 > area.y0 - 0.5 && b.y1 < area.y1 + 0.5;
    const [bars, rules] = [this.#bars.filter(isInside), this.leftRules.filter(isInside)];
    for (const line of [...bars, ...rules]) this.#inTables.add(line);
    return {
      rows: rows.map((row) => columns.map((column) => this.readLine(row.filter((n) => isIn(n, column))))),
      bars: bars.map((b) => columns.filter((c) => c.x0 < b.x0).length),
      rules: rules.map((r) => rows.filter((row) => baseline(row) < r.y0).length),
    };
  }
}

type Bracket = Extract<Node, { readonly kind: "bracket" }>;

const isBracket = (n: Node): n is Bracket => n.kind === "bracket";

const isOpening = (n: Bracket): boolean => n.side !== "close";

/** The next bracket that is as tall and as high as this one, and closes it. */
function closeOf(open: Bracket, nodes: readonly Node[]): Bracket | undefined {
  const closes = (n: Bracket): boolean => n !== open && n.box.x0 > open.box.x0 && (open.side === "open" ? n.side === "close" : n.latex === open.latex) && Math.abs(middleY(n) - middleY(open)) < 0.2 && Math.abs(heightOf(n) - heightOf(open)) < 0.4;
  return byX(nodes.filter(isBracket).filter(closes))[0];
}

const insideOf = (open: Bracket, close: Bracket | undefined, nodes: readonly Node[]): Node[] =>
  nodes.filter((n) => n !== open && n !== close && middleX(n) > open.box.x1 - 0.1 && middleX(n) < (close?.box.x0 ?? Infinity) && middleY(n) > open.box.y0 - 0.3 && middleY(n) < open.box.y1 + 0.3);

/** What follows a list of cases, such as a comma or an arrow, stands at the middle of the brace and behind the longest case. */
function withoutEnd(nodes: readonly Node[], middle: number): Node[] {
  const list = byX(nodes);
  const isAtMiddle = (n: Node) => n.size > 0.85 * largest(list) && Math.abs(n.y - middle) < 0.15;
  const end = list.findIndex((n, i) => {
    const [before, after] = [list.slice(0, i), list.slice(i)];
    if (i === 0 || !isAtMiddle(n) || splitRows(before).length < 2 || splitRows(after).length > 1) return false;
    const gap = n.box.x0 - coverOf(before).x1;
    // The middle one of three cases stands on the same line. An arrow in it would be closer.
    return before.some(isAtMiddle) ? gap > 0.35 && n.kind === "sign" && /arrow$/.test(n.latex) : gap > -0.05;
  });
  return end < 0 ? list : list.slice(0, end);
}

/** Columns are at least this far apart, and the parts of a line never are, but for a quad. */
const COLUMN_GAP = 0.5;

/** The line between two rows of a table has the same gaps between columns over and under it. Those are 1 em wide, but letters lean into them. */
function isBetweenRows(rule: Box, nodes: readonly Node[], walls: readonly Box[]): boolean {
  const [over, under] = (["over", "under"] as const).map((side) => gapsIn(closestTo(rule, nodes, walls, side), 0.7)) as [Gap[], Gap[]];
  return over.some((a) => under.some((b) => a.x0 < b.x1 && b.x0 < a.x1));
}

interface Gap { readonly x0: number; readonly x1: number }

/** The spaces in a row that are at least so wide. */
function gapsIn(nodes: readonly Node[], least: number): Gap[] {
  const list = byX(nodes);
  const ends = list.map((_, i) => Math.max(...list.slice(0, i + 1).map((n) => n.box.x1)));
  return list.slice(1).map((n, i) => ({ x0: ends[i]!, x1: n.box.x0 })).filter((gap) => gap.x1 - gap.x0 > least);
}

function middleOf(nodes: readonly Node[]): { box: Box; y: number; size: number } {
  const box = coverOf(nodes);
  return { box, y: (box.y0 + box.y1) / 2 + 0.25, size: largest(nodes) };
}

/** The baseline the largest signs of a line share. */
export function baseline(nodes: readonly Node[]): number {
  const size = largest(nodes);
  const main = nodes.filter((n) => n.size > size * 0.85);
  const isLetter = (n: Node) => n.kind === "sign" || n.kind === "word" || (n.kind === "operator" && n.isWord === true);
  // In the smallest type most of them can be in an index, which is as large as its letter. The letter stands further left.
  const first = size > 0.6 ? undefined : byX(main).find((n) => (isLetter(n) && !isPrimeSign(n)) || n.kind === "covered" || n.kind === "operator");
  const sure = main.filter(isLetter);
  // A sum is only about on the line of the letters behind its limits.
  if (first) return (isLetter(first) ? first : sure.find((n) => Math.abs(n.y - first.y) < 0.05) ?? first).y;
  return mostAgreed((sure.length > 0 ? byX(sure) : main).map((n) => n.y), 0.05);
}

// MARK: Halves of a fraction

/** What stands on one side of a fraction line. Signs of another row go on past the line's end. */
function halfOf(rule: Box, nodes: readonly Node[], walls: readonly Box[], side: "over" | "under"): Node[] {
  const own = withoutHalfOfNext(rule, closestTo(rule, nodes, walls, side), nodes, walls, side);
  if (own.length === 0) return [];
  const y = (rule.y0 + rule.y1) / 2;
  const line = baseline(own);
  const isAtNext = (n: Node) => walls.some((w) => Math.abs(w.y0 - rule.y0) < 0.1 && middleX(n) > w.x0 && middleX(n) < w.x1);
  // TeX leaves no space between the signs of an index, but some between an index and the fraction behind it.
  const reach = largest(own) < 0.85 ? 0.1 : 0.45;
  const goesOn = nodes.some((n) => !own.includes(n) && !isAtNext(n) && n.kind !== "bracket" && Math.abs(n.y - line) < 0.03 && Math.abs(n.size - largest(own)) < 0.15 * largest(own) && (side === "over" ? middleY(n) < y : middleY(n) > y)
    && own.some((o) => Math.abs(o.y - line) < 0.03 && Math.max(n.box.x0 - o.box.x1, o.box.x0 - n.box.x1) < reach));
  return goesOn ? [] : own;
}

/** Fractions in rows can all but touch. Then two halves stand between their lines, each at the middle of its own. */
function withoutHalfOfNext(rule: Box, half: Node[], nodes: readonly Node[], walls: readonly Box[], side: "over" | "under"): Node[] {
  const rows = splitRows(half);
  if (rows.length !== 2) return half;
  const [start, near] = side === "over" ? [rows[0]!, rows[1]!] : [rows[1]!, rows[0]!];
  // The other half can be wider than this line.
  const far = goingOn(start, nodes);
  const isAtMiddle = (row: readonly Node[], line: Box) => Math.abs(centreOf(row) - (line.x0 + line.x1) / 2) < 0.1;
  const { y0, y1 } = coverOf(far);
  const isOfNext = (line: Box) => {
    const gap = side === "over" ? y0 - line.y1 : line.y0 - y1;
    return gap > -0.05 && gap < 0.45 && isAtMiddle(far, line) && closestTo(line, nodes, [], side).length > 0;
  };
  return isAtMiddle(near, rule) && walls.some(isOfNext) ? near : half;
}

/** Some signs with all that stands beside them in their row, without a wide space between. */
function goingOn(start: readonly Node[], nodes: readonly Node[]): Node[] {
  const row = [...start];
  for (const n of [...byX(nodes), ...byX(nodes).reverse()]) {
    const { x0, y0, x1, y1 } = coverOf(row);
    if (!row.includes(n) && middleY(n) > y0 && middleY(n) < y1 && heightOf(n) < 2 * (y1 - y0) && Math.max(n.box.x0 - x1, x0 - n.box.x1) < 0.2) row.push(n);
  }
  return row;
}

/** TeX sets a numerator 0.43 em over the line, or further up if its lowest sign needs that. There is a little more space under a limit. */
function isRowAbove(rule: Box, top: readonly Node[]): boolean {
  const line = baseline(top);
  return rule.y0 - line > Math.max(0.53, coverOf(top).y1 - line + 0.35);
}

/**
 * TeX makes the halves of a fraction smaller in an index, but Word leaves them as large as the index.
 * They are as large as those of a fraction in a line of text then, only its height tells where it stands.
 */
function withFractionsInIndices(nodes: readonly Node[]): Node[] {
  let list = byX(nodes);
  for (const fraction of list) {
    if (fraction.kind !== "fraction" || Math.max(fraction.top.size, fraction.bottom.size) > 0.85 * fraction.size) continue;
    const { size } = fraction;
    const isOnItsLine = (n: Node) => n !== fraction && n.size > 0.85 * size && Math.abs(n.y - fraction.y) < 0.15 * size && Math.max(n.box.x0 - fraction.box.x1, fraction.box.x0 - n.box.x1) < 0.5 * size;
    if (list.some(isOnItsLine)) continue;
    const before = list.filter((n) => n.box.x1 < fraction.box.x0 + 0.1);
    const letter = before.filter((n) => n.size > 0.85 * size && n.box.y0 < fraction.box.y1 && n.box.y1 > fraction.box.y0).at(-1);
    // Nothing is raised at an opening bracket. The fraction starts a row there.
    const isNext = letter && !(isBracket(letter) && letter.side === "open") && fraction.box.x0 - Math.max(...before.map((n) => n.box.x1)) < 0.4 * size;
    if (isNext && Math.abs(letter.y - fraction.y) > 0.3 * size) list = list.map((n) => (n === fraction ? { ...n, y: n.y - 0.25 * size * (1 - INDEX_SIZE), size: INDEX_SIZE * size } : n));
  }
  return list;
}

const INDEX_SIZE = 0.7;

/** From the closest sign on, all that hangs together over or under a line, up to the next longer line. */
function closestTo(rule: Box, nodes: readonly Node[], walls: readonly Box[], side: "over" | "under"): Node[] {
  const y = (rule.y0 + rule.y1) / 2;
  const distance = ({ box }: { box: Box }) => (side === "over" ? y - box.y1 : box.y0 - y);
  const wall = Math.min(Infinity, ...walls.filter((w) => w.x0 < rule.x1 - 0.1 && w.x1 > rule.x0 + 0.1).map((box) => distance({ box })).filter((d) => d > 0.05));
  const isOnSide = (n: Node) => (side === "over" ? middleY(n) < y : middleY(n) > y) && distance(n) > -0.12 && distance(n) < wall;
  const inside = nodes.filter((n) => isOnSide(n) && middleX(n) > rule.x0 - 0.05 && middleX(n) < rule.x1 + 0.05).sort((a, b) => distance(a) - distance(b));
  if (inside.length === 0 || distance(inside[0]!) > 0.75) return [];
  const off = (half: readonly Node[]) => Math.abs(centreOf(half) - (rule.x0 + rule.x1) / 2);
  // Halves stand at the middle of their line. One that doesn't has signs of the next row in it, which are a little further away.
  const hanging = [0.22, 0.08, 0, -0.1].map((slack) => hangingAt(inside[0]!, inside, slack));
  const closest = hanging.find((half) => off(half) < 0.08) ?? hanging[0]!;
  const own = withLimits(closest, inside.filter((n) => n.box.x0 > rule.x0 - 0.1 && n.box.x1 < rule.x1 + 0.1), side);
  // A fraction in an index has halves of the smallest size. Around the lower one there can be the other index of the same letter.
  if (inside[0]!.size < 0.6 && largest(own) < 0.85) {
    const small = hangingAt(inside[0]!, inside.filter((n) => n.size < 0.6), 0.08);
    // An index can happen to stand at the middle too. Then its letter is at its left, and the whole row is at the middle.
    const isIndex = off(own) < off(small) && own.some((n) => !small.includes(n) && n.box.x1 < coverOf(small).x0 + 0.05);
    if (off(small) < 0.08 && !isIndex) return small;
  }
  return own;
}

/** The limits of a sum are further from its line than an index is, on both sides. So the closest signs can be limits, whose sum is still to come. */
function withLimits(closest: readonly Node[], nodes: readonly Node[], side: "over" | "under"): Node[] {
  const isSum = (n: Node) => n.kind === "operator" && !n.isPlain && !isIntegral(n);
  const area = coverOf(closest);
  const gap = ({ box }: Node) => (side === "over" ? area.y0 - box.y1 : box.y0 - area.y1);
  const sum = largest(closest) > 0.85 ? undefined : nodes.find((n) => isSum(n) && !closest.includes(n) && gap(n) > -0.12 && gap(n) < 0.45 && area.x0 < n.box.x1 && area.x1 > n.box.x0);
  const row = sum ? [...closest, ...hangingAt(sum, nodes, 0.22)] : closest;
  const small = nodes.filter((n) => n.size < 0.85);
  return [...new Set([...row, ...row.filter(isSum).flatMap((n) => limitsOf(n, side, small))])];
}

// MARK: Under and over sums

/** Gives sums and words such as "lim" what stands under and over them. */
function joinLimits(nodes: readonly Node[], readLine: ReadLine): Node[] {
  let list = joinPairs(nodes);
  const operators = byX(list.filter((n) => n.kind === "operator" && !n.under && !n.over && !n.isPlain));
  for (const operator of operators) {
    if (operator.kind !== "operator") continue;
    const others = operators.filter((o) => o !== operator);
    const [near, atOthers] = split(list.filter((n) => n.size < 0.85 * operator.size), (n) => !others.some((o) => isAtOther(n, o, operator)));
    const large = list.filter((n) => n.size >= 0.85 * operator.size);
    const small = without(near, [...others.flatMap((o) => limitsInNextRow(o, operator, near)), ...indicesInNextRow(large, operator, near)]);
    const [under, over] = (["under", "over"] as const).map((side) => limitsOf(operator, side, small, atOthers)) as [Node[], Node[]];
    if (under.length + over.length === 0) continue;
    const from = [operator, ...under, ...over];
    list = [...without(list, from), { ...operator, box: coverOf(from), ...(under.length > 0 ? { under: readLine(under) } : {}), ...(over.length > 0 ? { over: readLine(over) } : {}) }];
  }
  return list;
}

/** Two words that are one operator, by the first one, with what the second one can be. */
const PAIRS: Record<string, { readonly next: RegExp; readonly latex: (next: string) => string }> = {
  "\\arg": { next: /^\\(?:max|min)$/, latex: (next) => `\\operatorname*{arg\\,${next.slice(1)}}` },
  "\\lim": { next: /^\\(?:inf|sup)$/, latex: (next) => `\\lim${next.slice(1)}` },
};

/** "arg max" and "lim sup" are one operator when their limit stands under the middle of both words. */
function joinPairs(nodes: readonly Node[]): Node[] {
  let list = [...nodes];
  for (const first of nodes) {
    const pair = first.kind === "operator" ? PAIRS[first.latex] : undefined;
    const next = pair && list.find((n) => n.kind === "operator" && pair.next.test(n.latex) && Math.abs(n.y - first.y) < 0.02 && Math.abs(n.box.x0 - first.box.x1) < 0.4);
    if (next?.kind !== "operator") continue;
    const both: Node = { ...next, latex: pair!.latex(next.latex), box: coverOf([first, next]) };
    const limit = byX(limitsOf(both, "under", list.filter((n) => n.size < 0.85 * both.size)));
    // With a limit under each of the words there is a wide space between those.
    const isWhole = limit.every((n, i) => i === 0 || n.box.x0 - limit[i - 1]!.box.x1 < 0.45);
    if (limit.length > 0 && isWhole && Math.abs(centreOf(limit) - middleX(both)) < 0.15) list = [...without(list, [first, next]), both];
  }
  return list;
}

const isIntegral = (n: Node): boolean => n.kind === "operator" && /int$/.test(n.latex);

/** Whether a small sign is a limit of another operator: of one in the same line, or beside an integral above or below. */
function isAtOther(n: Node, other: Node, operator: Node): boolean {
  const isWithin = ({ box }: Node) => middleX(n) > box.x0 && middleX(n) < box.x1;
  if (Math.abs(middleY(other) - middleY(operator)) < 0.5 && isWithin(other) !== isWithin(operator)) return isWithin(other);
  return isIntegral(other) && n.box.y0 < other.box.y1 && n.box.y1 > other.box.y0 && n.box.x0 > other.box.x0 && n.box.x0 < other.box.x1 + 0.3;
}

/** How far a sign is over or under an operator. */
const gapTo = (operator: Node, side: "under" | "over", n: Node): number => (side === "under" ? n.box.y0 - operator.box.y1 : operator.box.y0 - n.box.y1);

/** The limits of a sum in the row above or below, right at that sum and further from this one. */
function limitsInNextRow(other: Node, operator: Node, small: readonly Node[]): Node[] {
  if (isIntegral(other)) return [];
  const [side, back] = middleY(other) > middleY(operator) ? (["over", "under"] as const) : (["under", "over"] as const);
  const isAtIt = (n: Node) => middleX(n) > other.box.x0 && middleX(n) < other.box.x1 && gapTo(other, side, n) > -0.12 && gapTo(other, side, n) < Math.min(0.45, gapTo(operator, back, n));
  return hangingTogether(small.filter(isAtIt), small);
}

/** The indices of letters in the row above or below. No limit stands that close behind a letter that is as far away. */
function indicesInNextRow(letters: readonly Node[], operator: Node, small: readonly Node[]): Node[] {
  const isFar = (n: Node) => gapTo(operator, "under", n) > 0.3 || gapTo(operator, "over", n) > 0.3;
  const isAt = (n: Node, letter: Node) => n.box.x0 - letter.box.x1 > -0.2 && n.box.x0 - letter.box.x1 < 0.2 && n.box.y0 < letter.box.y1 && n.box.y1 > letter.box.y0;
  const next = letters.filter(isFar);
  return hangingTogether(small.filter((n) => next.some((letter) => isAt(n, letter))), small);
}

/** `atOthers` are at the sums beside it. */
function limitsOf(operator: Node, side: "under" | "over", small: readonly Node[], atOthers: readonly Node[] = []): Node[] {
  const gap = (n: Node) => gapTo(operator, side, n);
  const closest = isIntegral(operator) ? -0.02 : -0.12;
  const rowGap = (n: Node) => (side === "under" ? topOf(n) - operator.box.y1 : gap(n));
  // Only indices of a wide limit can stand right under or over the sum, and they are further away than it.
  const reach = (n: Node) => (n.size < 0.6 * operator.size ? 0.7 : 0.55);
  // A limit can end with a long word, only a part of which is still there.
  const isAt = (n: Node) => (n.kind === "word" ? n.box.x0 < operator.box.x1 && n.box.x1 > operator.box.x0 : middleX(n) > operator.box.x0 - 0.05 && middleX(n) < operator.box.x1 + 0.05);
  const seeds = small.filter((n) => isAt(n) && gap(n) > closest && rowGap(n) < reach(n));
  if (seeds.length === 0) return [];
  const list = small.filter((n) => gap(n) > -0.12);
  // An integral leans to the right, and so do its limits.
  if (isIntegral(operator)) return withRowsBeyond(centredOn(middleX(operator) + (side === "over" ? 0.1 : -0.1), list, seeds, 0.35, atOthers) ?? [], list);
  // A limit with indices of its own is higher than what stands right under the sum.
  const around = list.filter((n) => n.box.x1 > operator.box.x0 - 1.5 && n.box.x0 < operator.box.x1 + 1.5);
  // The wider an operator, the more the ink of its ends can put it off its middle, and the "f" of "inf" does too.
  const off = Math.max(0.12, 0.05 * width(operator.box));
  const row = centredOn(middleX(operator), list, seeds, off, atOthers) ?? centredOn(middleX(operator), list, hangingAt(seeds[0]!, around, 0.05), off, atOthers);
  const first = row ?? hangingTogether(seeds, list);
  const beyond = withRowsBeyond(first, list).filter((n) => !first.includes(n));
  // A further line is centred too, and can have the space between two words in it.
  return [...first, ...(beyond.length > 0 ? centredOn(middleX(operator), list.filter((n) => !first.includes(n)), beyond, 0.1) ?? beyond : [])];
}

/** The signs that touch these, and those that touch them. */
function hangingTogether(seeds: readonly Node[], list: readonly Node[]): Node[] {
  const found = [...seeds];
  for (let i = 0; i < found.length; i++) for (const n of list) {
    const [a, b] = [found[i]!.box, n.box];
    if (!found.includes(n) && Math.max(b.x0 - a.x1, a.x0 - b.x1) < 0.17 && Math.max(b.y0 - a.y1, a.y0 - b.y1) < 0) found.push(n);
  }
  return found;
}

/** A second line of limits stands within the first one's width, or a little beside it. */
function withRowsBeyond(row: readonly Node[], list: readonly Node[]): Node[] {
  const found = [...row];
  for (let i = 0; i < found.length; i++) for (const n of list) {
    const [a, b] = [found[i]!.box, n.box];
    if (!found.includes(n) && ((b.x0 < a.x1 && b.x1 > a.x0 && Math.max(b.y0 - a.y1, a.y0 - b.y1) < 0.25) || (!row.includes(found[i]!) && Math.max(b.x0 - a.x1, a.x0 - b.x1) < 0.17 && Math.max(b.y0 - a.y1, a.y0 - b.y1) < 0))) found.push(n);
  }
  return found;
}

/** Those that are so, and those that aren't. */
const split = <T>(list: readonly T[], isSo: (item: T) => boolean): [T[], T[]] => [list.filter(isSo), list.filter((item) => !isSo(item))];

const centreOf = (nodes: readonly Node[]): number => middleX({ box: coverOf(nodes), y: 0, size: 0 });

/**
 * The run of small signs around the first ones that is centred at a place. Next to it can stand
 * the limits of the next sum, so it ends where the spaces are widest.
 */
function centredOn(middle: number, small: readonly Node[], seeds: readonly Node[], reach: number, atOthers: readonly Node[] = []): Node[] | undefined {
  const band = coverOf(seeds);
  const list = byX([...small, ...atOthers].filter((n) => middleY(n) > band.y0 - 0.15 && middleY(n) < band.y1 + 0.15));
  const places = seeds.map((n) => list.indexOf(n));
  const spaceBefore = (i: number) => (i <= 0 || i >= list.length ? Infinity : list[i]!.box.x0 - Math.max(...list.slice(0, i).map((n) => n.box.x1)));
  let best: { run: Node[]; space: number; off: number } | undefined;
  for (let from = Math.min(...places); from >= 0; from--) {
    for (let to = Math.max(...places) + 1; to <= list.length; to++) {
      const run = list.slice(from, to);
      const space = Math.min(0.5, spaceBefore(from), spaceBefore(to));
      if (run.some((n) => atOthers.includes(n))) break;
      const off = Math.abs(centreOf(run) - middle);
      if (off < reach && (!best || space > best.space + 0.02 || (space > best.space - 0.02 && off < best.off))) best = { run, space, off };
      if (spaceBefore(to) > 0.5) break;
    }
    if (spaceBefore(from) > 0.5) break;
  }
  return best?.run;
}

// MARK: Under and over letters

/**
 * Something small can be set right under or over a letter, or over a few terms with their indices,
 * as in \\overset{(3)}{R}. An index stands at the right. That of a word starts so far right that its label can be a little off.
 */
function joinStacks(nodes: readonly Node[], readLine: ReadLine): Node[] {
  let list = [...nodes];
  const size = largest(nodes);
  const isMain = (n: Node) => n.size > 0.85 * size;
  for (const first of byX(nodes.filter((n) => (n.kind === "sign" || n.kind === "word") && isMain(n)))) {
    if (!list.includes(first)) continue;
    // Once it has a label on one side, both together are looked at for the other.
    let start: Node = first;
    for (const side of ["under", "over"] as const) {
      const gap = (n: Node) => (side === "under" ? n.box.y0 - first.box.y1 : first.box.y0 - n.box.y1);
      const small = list.filter((n) => !isMain(n) && gap(n) > -0.02 && gap(n) < 0.8);
      const seeds = small.filter((n) => middleX(n) > first.box.x0 && middleX(n) < first.box.x1);
      if (seeds.length === 0) continue;
      const line = byX(list.filter((n) => isMain(n) && Math.abs(n.y - first.y) < 0.3 && n.box.x0 >= start.box.x0));
      const beside = list.filter((n) => !isMain(n) && !small.includes(n) && middleY(n) > first.box.y0 && n.box.x0 > first.box.x0);
      const stack = bodiesFrom(line, beside).map((body) => ({ body, label: centredOn(centreOf(body), small, seeds, body.length > 1 ? 0.06 : hasNoIndex(first) ? 0.15 : 0.1) })).find(({ body, label }) => label && isLabel(label, body.map((n) => (n === start ? first : n)), small, list.filter((n) => isMain(n) && Math.abs(n.y - first.y) >= 0.3)) && !line.some((n) => !body.includes(n) && isOver(coverOf(label).x0, coverOf(label).x1, n)));
      if (!stack?.label) continue;
      const { body, label } = stack;
      start = { kind: "covered", command: side === "under" ? "\\underset" : "\\overset", side, body: readLine(body), label: readLine(label), box: coverOf([...body, ...label]), y: first.y, size: first.size };
      list = [...without(list, [...body, ...label]), start];
    }
  }
  return list;
}

/** A relation has no index, and a word such as "argmin" none at its middle. */
const hasNoIndex = (n: Node): boolean => n.kind === "word" || (n.kind === "sign" && RELATIONS.has(n.latex));

/** A label stands alone, and not at the right of a letter in the row above or below. One letter would be a limit or an index if it weren't right at the letter it belongs to. */
function isLabel(label: readonly Node[], body: readonly Node[], small: readonly Node[], others: readonly Node[]): boolean {
  const { x0, x1, y0, y1 } = coverOf(label);
  const [only] = body.length === 1 ? body : [];
  const gap = only ? Math.max(y0 - only.box.y1, only.box.y0 - y1) : 0;
  if (label.length === 1 && !(only && (hasNoIndex(only) || (gap > 0.05 && gap < 0.35))) && (label[0]!.kind !== "sign" || /^[A-Za-z0-9]$|^\\prime$/.test(label[0]!.latex))) return false;
  const isNear = ({ box }: Node) => box.x0 < x1 + 0.25 && box.x1 > x0 - 0.25 && box.y0 < y1 + 0.2 && box.y1 > y0 - 0.2;
  return !small.some((n) => !label.includes(n) && isNear(n)) && !others.some((n) => isNear(n) || (n.box.x0 < x0 && n.box.x1 > x0 - 1 && isNear({ ...n, box: { ...n.box, x1: x0 } })));
}

const isOver = (x0: number, x1: number, n: Node): boolean => middleX(n) > x0 && middleX(n) < x1;

/** The first letter, the first with its index, the first two, and so on while they hang together. */
function bodiesFrom(line: readonly Node[], small: readonly Node[]): Node[][] {
  const bodies: Node[][] = [];
  let body: Node[] = [];
  for (const n of line) {
    if (body.length > 0 && n.box.x0 - coverOf(body).x1 > 0.25) break;
    body = [...body, n];
    bodies.push(body);
    const end = n.box.x1;
    const next = line[line.indexOf(n) + 1]?.box.x0 ?? Infinity;
    const indices = small.filter((s) => !body.includes(s) && s.box.x0 > n.box.x0 && s.box.x0 < Math.min(end + 0.6, next));
    if (indices.length > 0) bodies.push((body = [...body, ...indices]));
  }
  return bodies;
}

// MARK: Rows

/** Splits what stands on several lines of the same size, and gives each index to the line of the letter it stands at. */
function splitRows(nodes: readonly Node[]): Node[][] {
  if (nodes.length === 0) return [];
  const size = largest(nodes);
  const main = nodes.filter((n) => n.size > size * 0.85);
  const rows: { y: number; nodes: Node[] }[] = [];
  // Brackets and fractions can be a little off, and primes are raised, so letters set the rows.
  const isSure = (n: Node) => (n.kind === "sign" && !isPrimeSign(n)) || n.kind === "word" || n.kind === "covered" || (n.kind === "operator" && n.isWord === true);
  // There is no type smaller than the smallest, so there an index is as large as its letter.
  const reach = (n: Node) => (size < 0.6 ? 1 : isSure(n) ? 0.3 : 0.6);
  // Its letter then stands further left than its indices, one of which may be raised.
  const before = (a: Node, b: Node) => (size > 0.6 ? a.y - b.y : a.box.x0 - b.box.x0);
  for (const n of [...main].sort((a, b) => Number(isSure(b)) - Number(isSure(a)) || before(a, b))) {
    const row = rows.map((r) => ({ r, off: Math.abs(r.y - n.y) })).sort((a, b) => a.off - b.off)[0];
    if (row && row.off < reach(n) * size) row.r.nodes.push(n);
    else rows.push({ y: n.y, nodes: [n] });
  }
  if (rows.length < 2) return [[...nodes]];
  const lines = rows.map((r) => ({ all: [...r.nodes] }));
  // The larger indices first, as the smaller ones can stand at them.
  for (const index of runsOf(nodes.filter((n) => !main.includes(n))).sort((a, b) => b[0]!.size - a[0]!.size)) {
    const n = index[0]!;
    const cost = (m: Node) => Math.max(0, n.box.x0 - m.box.x1, m.box.x0 - n.box.x0 + 0.3) + 1.5 * Math.max(0, m.box.y0 - middleY(n), middleY(n) - m.box.y1);
    const best = lines.find((line) => line.all.some((m) => goesOnAs(m, n, main))) ?? lines.map((line) => ({ line, cost: Math.min(...line.all.filter((m) => m.size > n.size + 0.05).map(cost)) })).sort((a, b) => a.cost - b.cost)[0]!.line;
    best.all.push(...index);
  }
  return lines.map((l) => l.all).sort((a, b) => baseline(a) - baseline(b));
}

/** Whether a small sign stands on the line of one before it, with no letter between them that it could be an index of. After a sum there is more space. */
function goesOnAs(before: Node, n: Node, letters: readonly Node[]): boolean {
  if (Math.abs(before.y - n.y) > 0.01 || Math.abs(before.size - n.size) > 0.02 || before.box.x1 > n.box.x0) return false;
  return !letters.some((m) => m.box.x1 > before.box.x1 && m.box.x0 < n.box.x0 && m.box.y0 < n.box.y1 && m.box.y1 > n.box.y0);
}

/** The number of several rows stands far beside them, at a height that is none of theirs. */
function numberBeside(nodes: readonly Node[]): Node[] | undefined {
  const list = byX(nodes);
  const ends = list.map((_, i) => Math.max(...list.slice(0, i + 1).map((n) => n.box.x1)));
  const isWide = (i: number) => i > 0 && list[i]!.box.x0 - ends[i - 1]! > 1;
  const first = list.findIndex((_, i) => isWide(i));
  if (first < 0) return undefined;
  const last = list.length - 1 - [...list].reverse().findIndex((_, i) => isWide(list.length - 1 - i));
  for (const own of [list.slice(0, first), list.slice(last)]) {
    const y = own[0]!.y;
    const isNumber = own.length > 2 && own[0]!.kind === "bracket" && own.at(-1)!.kind === "bracket" && own.every((n) => Math.abs(n.y - y) < 0.05);
    const rows = splitRows(without(list, own)).map(baseline);
    if (isNumber && rows.length > 1 && rows[0]! < y && rows.at(-1)! > y && rows.every((row) => Math.abs(row - y) > 0.05)) return own;
  }
  return undefined;
}

/** Small signs on one line that all but touch are one index, and it stands at the letter before its first sign. Indices of its own can stand between them. */
function runsOf(small: readonly Node[]): Node[][] {
  const runs: Node[][] = [];
  const endOf = (last: Node, next: Node) => Math.max(last.box.x1, ...small.filter((n) => n.size < last.size - 0.05 && n.box.x0 > middleX(last) && n.box.x1 < next.box.x0 + 0.05 && n.box.y0 < last.box.y1 + 0.1 && n.box.y1 > last.box.y0 - 0.2).map((n) => n.box.x1));
  for (const n of byX(small)) {
    const run = runs.find((r) => {
      const last = r.at(-1)!;
      return Math.abs(last.y - n.y) < 0.03 && Math.abs(last.size - n.size) < 0.05 && n.box.x0 - endOf(last, n) < 0.25;
    });
    if (run) run.push(n);
    else runs.push([n]);
  }
  return runs;
}

// MARK: One line

/** Goes from left to right. What isn't on the line itself is raised or lowered at the sign before it. */
function toLine(nodes: readonly Node[], readLine: (own: readonly Node[]) => Line): Line {
  if (nodes.length === 0) return { items: [], size: 1 };
  const size = largest(nodes);
  const y = baseline(nodes);
  const sorted = byX(nodes);
  // In the smallest type an index is as large as its letter, and stands only a hair off the line.
  const isSmallest = size < 0.6;
  const isExact = (n: Node) => n.kind === "sign" || n.kind === "word" || (isSmallest && (n.kind === "covered" || (n.kind === "bracket" && !isTall(n))));
  const reach = (n: Node) => (!isExact(n) ? 0.6 : isSmallest ? 0.05 : 0.12);
  // What is raised at a lowered letter can be back on the line, but stands over the index of that letter then.
  const isOverIndex = (n: Node) => isSmallest && nodes.some((m) => m.kind === "sign" && m.y - n.y > 0.2 && Math.abs(m.box.x0 - n.box.x0) < 0.1);
  const large = nodes.filter((n) => n.size > size * 0.85);
  const onLine = new Set(large.filter((n) => Math.abs(n.y - y) < reach(n) && !isOverIndex(n)));
  // Something always is on the line, or reading what isn't would never end.
  const isMain = (n: Node) => (onLine.size > 0 ? onLine.has(n) : large.includes(n));
  const items: Item[] = [];
  let end = sorted[0]!.box.x0;
  for (let i = 0; i < sorted.length; ) {
    const node = sorted[i]!;
    const gap = node.box.x0 - end;
    if (isMain(node)) {
      items.push({ node, gap });
      end = Math.max(end, node.box.x1);
      i++;
      continue;
    }
    const small: Node[] = [];
    while (i < sorted.length && !isMain(sorted[i]!)) small.push(sorted[i++]!);
    const before = items.at(-1);
    const next = sorted[i];
    const box = coverOf(small);
    const isInFront = !before || (next !== undefined && belongsToNext(small, { before: before.node, gap: box.x0 - end }, { next, gap: next.box.x0 - box.x1 }));
    // The prime of a lowered index stands about on the line, and what is raised above it.
    const isRaised = (n: Node) => (before?.node && !isInFront && before.node.kind !== "covered" && isTall(before.node) ? middleY(n) < middleY(before.node) : (n.kind === "sign" || n.kind === "word" ? n.y < y - (isPrimeSign(n) ? 0.2 : 0.05) * size : middleY(n) < y - 0.25 * size));
    const { raised: allRaised, lowered } = splitScripts(small, isRaised, { y, size });
    const atGroup = isInFront ? [] : raisedAtGroup(allRaised);
    const readScript = (own: readonly Node[]) => ofIndexSize(readLine(own), size);
    const read = ({ raised, lowered }: Scripts) => ({ ...(lowered.length > 0 ? { lower: readScript(lowered) } : {}), ...(raised.length > 0 ? { upper: readScript(raised) } : {}) });
    const scripts = { raised: without(allRaised, atGroup), lowered };
    // The upper limit of an integral always stands further right than the lower one.
    const turns = isInFront || (before.node && isIntegral(before.node)) ? [scripts] : inTurn(scripts, before.node?.box.x1);
    const [first, ...further] = atGroup.length > 0 ? withRaised(turns, atGroup) : turns;
    if (isInFront || before.lower || before.upper) items.push({ gap: isInFront ? gap : 0, ...read(first!) });
    else items[items.length - 1] = { ...before, ...read(first!) };
    // What comes later stands at all that is before it.
    const groupLast = (): Item => {
      const { gap, ...own } = items.at(-1)!;
      return { gap, node: { kind: "group", body: { size, items: [{ ...own, gap: 0 }] }, box: coverOf([...(own.node ? [own.node] : []), ...small]), y, size } };
    };
    for (const next of further) items[items.length - 1] = { ...groupLast(), ...read(next) };
    end = Math.max(end, box.x1);
  }
  return { items, size };
}

/** Whether small signs are indices of the next sign and not of the last one, as the number in {}^{14} C is. */
function belongsToNext(small: readonly Node[], { before, gap }: { before: Node | undefined; gap: number }, { next, gap: gapAfter }: { next: Node; gap: number }): boolean {
  if (next.kind === "bracket" && next.side === "close") return false;
  if (gap > 0.35 && gapAfter < 0.12) return true;
  if (next.kind !== "word" && !(next.kind === "sign" && /^[A-Za-z]$/.test(next.latex))) return false;
  // Relations do have an index below. One that is closer to the next letter is not theirs.
  const isAtNext = (n: Node) => n.y < next.y - 0.2 * next.size || (n.y > next.y + 0.1 * next.size && gapAfter < 0.2 && gap > gapAfter + 0.1);
  // No relation, sum or comma is raised to a power.
  const hasNoPower = before?.kind === "sign" && (/^[,;+-]$/.test(before.latex) || (RELATIONS.has(before.latex) && !/^[<>]$/.test(before.latex)));
  return hasNoPower && small.every((n) => isAtNext(n) && (n.kind === "bracket" || (n.kind === "sign" && /^[0-9]$/.test(n.latex))));
}

interface Scripts { readonly raised: readonly Node[]; readonly lowered: readonly Node[] }

/** Raised and lowered signs that stand one after the other and not above each other, as those of tensors do. */
function inTurn({ raised, lowered }: Scripts, letterEnd = -Infinity): Scripts[] {
  // A slanted letter has room for a narrow index under it. The raised one starts at the letter all the same.
  const isAtLetter = raised.length > 0 && coverOf(raised).x0 - letterEnd < 0.16;
  if (raised.length === 0 || lowered.length === 0 || (isAtLetter && coverOf(lowered).x0 < coverOf(raised).x0)) return [{ raised, lowered }];
  const [first, other] = coverOf(raised).x0 < coverOf(lowered).x0 ? [raised, lowered] : [lowered, raised];
  const start = coverOf(other).x0;
  const before = first.filter((n) => middleX(n) < start);
  const rest = without(first, before);
  const isAfter = (own: readonly Node[], x1: number) => own.every((n) => n.box.x0 > x1 - 0.02);
  // Two that stand above each other can start with one sign beside the other index.
  const goesOn = !isAfter(rest, Math.min(...other.map((n) => n.box.x1)));
  if (before.length === 0 || goesOn || !isAfter(other, coverOf(before).x1)) return [{ raised, lowered }];
  return first === raised ? [{ raised: before, lowered: [] }, ...inTurn({ raised: rest, lowered })] : [{ raised: [], lowered: before }, ...inTurn({ raised, lowered: rest })];
}

/** What is raised at all before it can still stand over the index that came last, as in {n'}_{+}^{2}. */
function withRaised(turns: readonly Scripts[], raised: readonly Node[]): Scripts[] {
  const last = turns.at(-1)!;
  const isOverLast = turns.length > 1 && last.raised.length === 0 && coverOf(raised).x0 < coverOf(last.lowered).x1;
  return isOverLast ? [...turns.slice(0, -1), { ...last, raised }] : [...turns, { raised, lowered: [] }];
}

/** A prime that stands higher than what is raised before it belongs to all of it, as in {A^{+}}', and so does what stands higher than the primes before it, as in {A'}^{2}. */
function raisedAtGroup(raised: readonly Node[]): Node[] {
  const list = byX(raised);
  const primes = list.findIndex((n) => !isPrimeSign(n));
  const at = primes > 0 ? primes : isPrimeSign(list.at(-1)) ? list.length - 1 : 0;
  const [before, after] = [list.slice(0, at), list.slice(at)];
  if (at === 0 || Math.abs(largest(after) - largest(before)) > 0.05) return [];
  const step = baseline(before) - baseline(after);
  // In the smallest type a letter's own prime is as large as the letter, and stands higher than that of the whole.
  const isOwn = largest(before) < 0.6 && primes <= 0 && step > 0.11;
  return step > (largest(before) < 0.6 ? 0.04 : 0.1) && !isOwn ? after : [];
}

/** A prime of the smallest type is an index of an index, as in x^{{}'}. Anything else is an index that is printed small. */
const ofIndexSize = (line: Line, size: number): Line => (line.size < 0.6 * size && isPrime(line) ? { size: 0.7 * size, items: [{ gap: 0, upper: line }] } : line);

/** The smallest signs go where the index goes that they stand at. But nothing far above the line belongs to a lowered one, and nothing right on it or below to a raised one. */
function splitScripts(small: readonly Node[], isRaised: (n: Node) => boolean, line: { readonly y: number; readonly size: number }): { raised: Node[]; lowered: Node[] } {
  const size = largest(small);
  const [top, bottom] = [line.y - 0.4 * line.size, line.y - 0.08 * line.size];
  const raised: Node[] = [], lowered: Node[] = [];
  const direct = small.filter((n) => n.size > size * 0.85);
  for (const n of direct) (isRaised(n) ? raised : lowered).push(n);
  for (const run of runsOf(small.filter((s) => !direct.includes(s)))) {
    const n = run[0]!;
    const cost = (m: Node) => Math.max(0, n.box.x0 - m.box.x1, m.box.x0 - n.box.x0 + 0.2) + 1.5 * Math.max(0, m.box.y0 - middleY(n), middleY(n) - m.box.y1);
    const base = direct.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    // With nothing in front of it, it is no index of an index, but one of the letter in even smaller type.
    const isFirst = direct.every((m) => m.box.x0 > n.box.x0 - 0.05);
    (n.y < top || ((raised.includes(base) || isFirst) && n.y < bottom) ? raised : lowered).push(...run);
  }
  return { raised, lowered };
}
