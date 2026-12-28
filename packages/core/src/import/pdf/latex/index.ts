import type { PrintedFormula } from "./printed.ts";

/** What a printed formula says, as LaTeX, or undefined when the rules don't cover it. */
export function formulaToLatex(_formula: PrintedFormula): string | undefined {
  return undefined;
}
