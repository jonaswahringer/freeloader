import type { Box } from "../engine.ts";
import { isIntegral, limitsOf } from "./limits.ts";
import { byX, centreOf, coverOf, hangingAt, heightOf, isBracket, largest, middleX, middleY, type Node } from "./node.ts";
import { baseline, splitRows } from "./rows.ts";

/** The line between two rows of a table goes from bracket to bracket, with the same gaps between columns over and under it. Those are 1 em wide, but letters lean into them. */
export function isBetweenRows(rule: Box, nodes: readonly Node[], walls: readonly Box[]): boolean {
  const isAtEnd = (n: Node) => isBracket(n) && n.box.y0 < rule.y0 && n.box.y1 > rule.y1 && Math.min(Math.abs(n.box.x1 - rule.x0), Math.abs(n.box.x0 - rule.x1)) < 0.35;
  if (nodes.filter(isAtEnd).length !== 2) return false;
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

/** What stands on one side of a fraction line. Signs of another row go on past the line's end. */
export function halfOf(rule: Box, nodes: readonly Node[], walls: readonly Box[], side: "over" | "under"): Node[] {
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
export function isRowAbove(rule: Box, top: readonly Node[]): boolean {
  const line = baseline(top);
  return rule.y0 - line > Math.max(0.53, coverOf(top).y1 - line + 0.35);
}

/**
 * TeX makes the halves of a fraction smaller in an index, but Word leaves them as large as the index.
 * They are as large as those of a fraction in a line of text then, only its height tells where it stands.
 */
export function withFractionsInIndices(nodes: readonly Node[]): Node[] {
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
export function closestTo(rule: Box, nodes: readonly Node[], walls: readonly Box[], side: "over" | "under"): Node[] {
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
