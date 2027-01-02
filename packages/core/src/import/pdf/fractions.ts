import type { PdfRun } from "./engine.ts";
import type { Dominant } from "./text.ts";

/**
 * Puts a sign between small signs that stand above each other on a line of text, as the line of a
 * fraction is drawn and no character: "1/2". Figures of two indexes are kept apart with a space.
 */
export function partStacked(runs: readonly PdfRun[], main: Dominant): PdfRun[] {
  const out: PdfRun[] = [];
  let rest = [...runs];
  while (rest.length > 0) {
    const run = rest[0]!;
    const halves = isSmall(run, main) ? halvesAt(run, rest, main) : undefined;
    if (halves && isFraction(halves, out, rest, main)) {
      const taken = new Set([...halves.upper, ...halves.lower]);
      // "2 1/2" is two and a half.
      if (/\d$/.test(out.at(-1)?.text ?? "")) out.push(signAt(halves.upper[0]!, " ", main));
      out.push(...inBrackets(halves.upper, main), signAt(halves.lower[0]!, "/", main), ...inBrackets(halves.lower, main));
      rest = rest.filter((other) => !taken.has(other));
      continue;
    }
    const last = out[out.length - 1];
    if (last && isSmall(last, main) && isSmall(run, main) && isAbove(last, run, main) && /\d$/.test(last.text) && /^\d/.test(run.text)) out.push(signAt(run, " ", main));
    out.push(run);
    rest = rest.slice(1);
  }
  return out;
}

interface Halves { upper: PdfRun[]; lower: PdfRun[] }

const isSmall = (run: PdfRun, { size }: Dominant) => run.size < size * 0.85 && run.text.trim() !== "";
const isAbove = (a: PdfRun, b: PdfRun, { size }: Dominant) => Math.abs(a.baseline - b.baseline) > size * 0.3;
const signAt = ({ x0, ...run }: PdfRun, text: string, { size, baseline }: Dominant): PdfRun => ({ ...run, text, starts: [x0], x0, x1: x0, size, baseline });

/** The small signs around one that stand in two rows, each without a gap. */
function halvesAt(first: PdfRun, runs: readonly PdfRun[], main: Dominant): Halves | undefined {
  const small = runs.filter((run) => isSmall(run, main));
  const other = small.find((run) => isAbove(run, first, main) && Math.min(run.x1, first.x1) - Math.max(run.x0, first.x0) > 0);
  if (!other) return undefined;
  const halfOf = (seed: PdfRun) => {
    const half = [seed];
    for (const run of small) if (run.x0 > seed.x0 && Math.abs(run.baseline - seed.baseline) < main.size * 0.3 && run.x0 - half[half.length - 1]!.x1 < main.size * 0.3) half.push(run);
    return half;
  };
  return first.baseline < other.baseline ? { upper: halfOf(first), lower: halfOf(other) } : { upper: halfOf(other), lower: halfOf(first) };
}

/** A sum in one line is a half of the fraction only in brackets: "(a+b)/2". */
function inBrackets(half: readonly PdfRun[], main: Dominant): readonly PdfRun[] {
  const { baseline } = half.reduce((a, b) => (b.size > a.size ? b : a));
  // What is raised or in brackets of its own is no part of the sum.
  let text = half.filter((run) => Math.abs(run.baseline - baseline) < 0.5).map((run) => run.text).join("").trim();
  for (let outer = text.replace(/\([^()]*\)/g, "x"); outer !== text; outer = text.replace(/\([^()]*\)/g, "x")) text = outer;
  return /\S\s*[+−–=±-]\s*\S/.test(text) ? [signAt(half[0]!, "(", main), ...half, signAt(half[half.length - 1]!, ")", main)] : half;
}

/** Signs whose limits stand above each other as well. */
const LIMITED = /[∫∮∑∏]$/u;

/**
 * Its halves are centred on each other, further apart than two indexes, and stand a little apart
 * from the signs around them, as the numbers before the name of an atom do not. Two numbers after
 * a whole one can only be a part of it.
 */
function isFraction({ upper, lower }: Halves, before: readonly PdfRun[], runs: readonly PdfRun[], { size }: Dominant): boolean {
  const both = [...upper, ...lower];
  const middleOf = (half: readonly PdfRun[]) => (half[0]!.x0 + half[half.length - 1]!.x1) / 2;
  if (lower[0]!.baseline - upper[0]!.baseline <= size * 0.68 || Math.abs(middleOf(upper) - middleOf(lower)) >= size * 0.1) return false;
  const last = before.filter((run) => run.text.trim()).at(-1);
  const end = last && (last.starts[last.text.trimEnd().length] ?? last.x1);
  const next = runs.find((run) => run.text.trim() && !both.includes(run) && run.x0 >= both[0]!.x0);
  const start = next && next.starts[next.text.search(/\S/)];
  const isPartOfNumber = last !== undefined && /\d\s*$/.test(last.text) && last.size > size * 0.85 && both.every((run) => /^[\d\s]+$/.test(run.text));
  if (last && LIMITED.test(last.text.trim())) return false;
  return isPartOfNumber || ((end === undefined || Math.min(upper[0]!.x0, lower[0]!.x0) - end > size * 0.08)
    && (start === undefined || start - Math.max(upper.at(-1)!.x1, lower.at(-1)!.x1) > size * 0.05 || !/^\s*\p{Lu}/u.test(next!.text)));
}
