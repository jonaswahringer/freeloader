import type { ReadLine } from "./join.ts";
import { byX, centreOf, coverOf, hangingAt, middleX, middleY, topOf, width, without, type Node } from "./node.ts";

/** Gives sums and words such as "lim" what stands under and over them. */
export function joinLimits(nodes: readonly Node[], readLine: ReadLine): Node[] {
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

export const isIntegral = (n: Node): boolean => n.kind === "operator" && /int$/.test(n.latex);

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
export function limitsOf(operator: Node, side: "under" | "over", small: readonly Node[], atOthers: readonly Node[] = []): Node[] {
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

/**
 * The run of small signs around the first ones that is centred at a place. Next to it can stand
 * the limits of the next sum, so it ends where the spaces are widest.
 */
export function centredOn(middle: number, small: readonly Node[], seeds: readonly Node[], reach: number, atOthers: readonly Node[] = []): Node[] | undefined {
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
