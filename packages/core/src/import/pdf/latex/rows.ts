import { byX, isPrimeSign, largest, middleX, middleY, mostAgreed, without, type Node } from "./node.ts";

/** Splits what stands on several lines of the same size, and gives each index to the line of the letter it stands at. */
export function splitRows(nodes: readonly Node[]): Node[][] {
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
export function numberBeside(nodes: readonly Node[]): Node[] | undefined {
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
export function runsOf(small: readonly Node[]): Node[][] {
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
