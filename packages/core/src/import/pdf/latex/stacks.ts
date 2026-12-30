import type { ReadLine } from "./join.ts";
import { centredOn } from "./limits.ts";
import { RELATIONS } from "./names.ts";
import { byX, centreOf, coverOf, largest, middleX, middleY, without, type Node } from "./node.ts";

/**
 * Something small can be set right under or over a letter, or over a few terms with their indices,
 * as in \\overset{(3)}{R}. An index stands at the right. That of a word starts so far right that its label can be a little off.
 */
export function joinStacks(nodes: readonly Node[], readLine: ReadLine): Node[] {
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
