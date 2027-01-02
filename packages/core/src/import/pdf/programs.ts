import type { Box, PdfGraphic } from "./engine.ts";
import { countWords, type Row } from "./layout.ts";

/** A program in words, as it floats in a paper: its title, and its steps, each on a line. */
export interface Program { title: Row[]; steps: Row[] }

const TITLE = /^(?:algorithm|procedure|program)\s+(?:[A-Z]\.?)?\d+/i;
const CAPTION = /^(?:listing\s+\d+\s*[.:]|algorithm\s+\d+\s*:)/i;
/** Lines of text more than this many times their size apart don't belong together. */
const MOST_APART = 3;

/** LaTeX sets a program between ruled lines, with one more below its title, or with a caption above or below them. */
export function findPrograms(rows: readonly Row[], graphics: readonly PdfGraphic[], width: number): Program[] {
  const rules = graphics.filter(({ box }) => box.y1 - box.y0 < 2 && box.x1 - box.x0 > width * 0.6).map((g) => g.box).sort((a, b) => a.y0 - b.y0);
  const between = (from: number, to: number) => rows.filter((row) => row.baseline > from && row.baseline < to);
  return rows.flatMap((row) => {
    const [above, below] = [rules.filter((rule) => rule.y0 < row.baseline), rules.filter((rule) => rule.y0 > row.baseline)];
    const isNear = (rule: Box | undefined): rule is Box => rule !== undefined && Math.abs(rule.y0 - row.baseline) < row.size * MOST_APART;
    const program = (from: Box | undefined, to: Box | undefined, title: Row[]) => {
      const steps = from && to && isAlike(from, to) ? between(from.y0, to.y0) : [];
      return steps.length > 1 && !hasGap(steps) && !(areProse(steps) && areFull(steps)) ? [{ title, steps }] : [];
    };
    if (TITLE.test(row.text) && below[0]) {
      const title = between(row.baseline - 1, below[0].y0);
      // One of several lines stands between two lines as well.
      const isTitle = isNear(below[0]) || (isNear(above.at(-1)) && isAlike(above.at(-1)!, below[0]) && !hasGap(title));
      // The line below it can be doubled. A sentence above the first line is none.
      const end = below.find((rule) => between(below[0]!.y0, rule.y0).length > 1);
      const found = isTitle ? program(below[0], end, title).filter(({ steps }) => !TITLE.test(steps[0]!.text)) : [];
      // Code in a type of its own is found by that.
      if (isTitle) return found.map(({ steps }) => ({ title, steps: isCode(steps) ? steps.filter((step) => !step.mono) : steps }));
    }
    // Whatever it is called, a title between two lines with steps that are counted below it is that of a program.
    if (isNear(above.at(-1)) && isNear(below[0])) {
      const counted = program(below[0], below[1], between(above.at(-1)!.y0, below[0].y0)).filter(({ steps }) => areCounted(steps));
      if (counted.length > 0) return counted;
    }
    if (!CAPTION.test(row.text)) return [];
    const [over, under] = [isNear(above.at(-1)) ? program(above.at(-2), above.at(-1), []) : [], isNear(below[0]) ? program(below[0], below[1], []) : []];
    return [...over, ...under].slice(0, 1).filter(({ steps }) => !isCode(steps));
  });
}

/** "1: x = y", "2: end if" and so on. Signs of a formula can stand on lines of their own in between. */
function areCounted(steps: readonly Row[]): boolean {
  const numbers = steps.flatMap(({ text }) => /^\s*(\d{1,3}):(?:\s|$)/.exec(text)?.[1] ?? []).map(Number);
  return numbers.length > 2 && numbers.every((number, i) => number === i + 1);
}

/** Lines of code that are counted in small print before their start, such as "12 x = y". Nothing but the number stands at an empty one. */
export function findCounted(rows: readonly Row[], bodySize: number): Program[] {
  const numbers = rows.map(lineNumber);
  const programs: Program[] = [];
  rows.forEach((row, i) => {
    const before = rows[i - 1];
    const isNext = before !== undefined && row.baseline - before.baseline < bodySize * 1.5;
    const program = programs.at(-1)?.steps;
    // A line can be too long for the page and goes on below, without a number.
    const goesOn = isNext && program?.at(-1) === before;
    const last = numbers[i - 1] ?? numbers[i - 2];
    if (numbers[i] !== undefined && goesOn && numbers[i] === last! + 1) program!.push(row);
    else if (numbers[i] !== undefined) programs.push({ title: [], steps: [row] });
    else if (goesOn && row.size < bodySize * 0.95 && numbers[i - 1] !== undefined && row.x0 > before!.x0 + row.size) program!.push(row);
  });
  return programs.filter(({ steps }) => !areProse(steps) && steps.filter((row) => lineNumber(row) !== undefined && row.text.length > 4).length > 1);
}

/** The small number before a line of code. It is as low as the line, unlike the mark of a note, and stands apart from it. */
function lineNumber({ cells, size, baseline }: Row): number | undefined {
  const [number, next] = cells.flatMap((cell) => cell.runs).filter((run) => run.text.trim());
  if (!number || !/^\d{1,3}\s*$/.test(number.text) || Math.abs(number.baseline - baseline) > size * 0.1) return undefined;
  const end = number.starts[number.text.trim().length - 1]! + number.size * 0.5;
  return !next || (number.size < next.size * 0.8 && next.starts[next.text.search(/\S/)]! - end > size * 0.3) ? Number(number.text) : undefined;
}

/** Most are whole phrases in words, as the lines of a manuscript or of a poem that are counted. Code has signs in it. */
function areProse(steps: readonly Row[]): boolean {
  const printed = steps.filter((step) => /\p{L}/u.test(step.text));
  return printed.filter((step) => countWords(step) > 4 && !/[=(){}[\]<>_;:←]/.test(step.text)).length > printed.length * 0.6;
}

/** Most reach the edge at the right, as running text does. */
function areFull(steps: readonly Row[]): boolean {
  const right = Math.max(...steps.map((step) => step.x1));
  return steps.filter((step) => right - step.x1 < step.size * 2).length > steps.length * 0.6;
}

const isCode = (steps: readonly Row[]) => steps.filter((step) => step.mono).length * 2 > steps.length;
const isAlike = (a: Box, b: Box) => Math.abs(a.x0 - b.x0) < 2 && Math.abs(a.x1 - b.x1) < 2;
const hasGap = (rows: readonly Row[]) => rows.some((row, i) => i > 0 && row.baseline - rows[i - 1]!.baseline > row.size * MOST_APART);
