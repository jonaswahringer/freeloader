import type { PrintedFormula } from "./printed.ts";
import { readFormula } from "./read.ts";
import { readSigns } from "./signs.ts";
import { writeFormula } from "./write.ts";

/**
 * What a printed formula says, as LaTeX, or undefined when it has a sign nobody can name.
 * It follows the rules TeX sets formulas by, back from the places of the signs. Those are
 * exact in the file, so nothing is guessed from a picture and no model is asked.
 */
export function formulaToLatex(formula: PrintedFormula): string | undefined {
  const ink = readSigns(formula);
  return ink && writeFormula(readFormula(ink));
}
