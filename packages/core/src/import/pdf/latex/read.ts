import type { Box } from "../engine.ts";
import { closestTo, halfOf, isBetweenRows, isRowAbove, withFractionsInIndices } from "./halves.ts";
import { fitBrackets, isTall, joinBraces, joinSigns } from "./join.ts";
import { joinLimits } from "./limits.ts";
import { toLine } from "./line.ts";
import { byX, centreOf, coverOf, heightOf, isBracket, isSenseless, largest, middleX, middleY, width, without, type Bracket, type Line, type Node } from "./node.ts";
import { baseline, numberBeside, splitRows } from "./rows.ts";
import type { Ink } from "./signs.ts";
import { joinStacks } from "./stacks.ts";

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

function middleOf(nodes: readonly Node[]): { box: Box; y: number; size: number } {
  const box = coverOf(nodes);
  return { box, y: (box.y0 + box.y1) / 2 + 0.25, size: largest(nodes) };
}
