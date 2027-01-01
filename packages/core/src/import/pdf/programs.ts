import type { Box, PdfGraphic } from "./engine.ts";
import type { Row } from "./layout.ts";

/** A program in words, as it floats in a paper: its title, and its steps, each on a line. */
export interface Program { title: Row[]; steps: Row[] }

const TITLE = /^(?:algorithm|procedure)\s+(?:[A-Z]\.?)?\d+/i;
const CAPTION = /^listing\s+\d+\s*[.:]/i;
/** Lines of text more than this many times their size apart don't belong together. */
const MOST_APART = 3;

/** LaTeX sets a program between ruled lines, with one more below its title, or with a caption above or below them. */
export function findPrograms(rows: readonly Row[], graphics: readonly PdfGraphic[], width: number): Program[] {
  const rules = graphics.filter(({ kind, box }) => kind !== "image" && box.y1 - box.y0 < 2 && box.x1 - box.x0 > width * 0.6).map((g) => g.box).sort((a, b) => a.y0 - b.y0);
  const between = (from: number, to: number) => rows.filter((row) => row.baseline > from && row.baseline < to);
  return rows.flatMap((row) => {
    const [above, below] = [rules.filter((rule) => rule.y0 < row.baseline), rules.filter((rule) => rule.y0 > row.baseline)];
    const isNear = (rule: Box | undefined): rule is Box => rule !== undefined && Math.abs(rule.y0 - row.baseline) < row.size * MOST_APART;
    const program = (from: Box | undefined, to: Box | undefined, title: Row[]) => {
      const steps = from && to && isAlike(from, to) ? between(from.y0, to.y0) : [];
      return steps.length > 1 && !hasGap(steps) ? [{ title, steps }] : [];
    };
    if (TITLE.test(row.text) && isNear(below[0])) return program(below[0], below[1], between(row.baseline - 1, below[0].y0));
    if (!CAPTION.test(row.text)) return [];
    const [over, under] = [isNear(above.at(-1)) ? program(above.at(-2), above.at(-1), []) : [], isNear(below[0]) ? program(below[0], below[1], []) : []];
    // Code in a type of its own is found by that.
    return [...over, ...under].slice(0, 1).filter(({ steps }) => !steps.some((step) => step.mono));
  });
}

const isAlike = (a: Box, b: Box) => Math.abs(a.x0 - b.x0) < 2 && Math.abs(a.x1 - b.x1) < 2;
const hasGap = (rows: readonly Row[]) => rows.some((row, i) => i > 0 && row.baseline - rows[i - 1]!.baseline > row.size * MOST_APART);
