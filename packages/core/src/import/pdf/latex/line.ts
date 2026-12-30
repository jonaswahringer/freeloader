import { isTall } from "./join.ts";
import { isIntegral } from "./limits.ts";
import { RELATIONS } from "./names.ts";
import { byX, coverOf, isPrime, isPrimeSign, largest, middleX, middleY, without, type Item, type Line, type Node } from "./node.ts";
import { baseline, runsOf } from "./rows.ts";

/** Goes from left to right. What isn't on the line itself is raised or lowered at the sign before it. */
export function toLine(nodes: readonly Node[], readLine: (own: readonly Node[]) => Line): Line {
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
  const isLetter = next.kind === "sign" && next.face !== undefined && !/^[-0-9]$/.test(next.latex);
  if (next.kind !== "word" && !isLetter) return false;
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
