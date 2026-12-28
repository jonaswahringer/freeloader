import { readFileSync } from "node:fs";
import { importPdf, type PrintedFormula } from "@freeloader/core";
import { mupdfEngine } from "@freeloader/pdf-mupdf";
import { faultIn } from "./judge.ts";

export type Reader = (formula: PrintedFormula) => string | undefined;

/** The formulas a paper has. They are written down once, so that finding fewer, or in smaller bits, can't raise the score. */
export interface Paper {
  file: string;
  formulas: Case[];
}

export interface Case {
  page: number;
  /** Where its signs stand, as x and y in tenths of a point. */
  signs: [number, number][];
}

export interface Verdict {
  page: number;
  latex: string | undefined;
  /** What is wrong, or undefined when the LaTeX is proven. */
  fault: string | undefined;
}

export async function findFormulas(path: string): Promise<PrintedFormula[]> {
  const found: PrintedFormula[] = [];
  await importPdf(new Uint8Array(readFileSync(path)), mupdfEngine, { onFormula: (formula) => found.push(formula) });
  return found;
}

export function toCase({ page, signs }: PrintedFormula): Case {
  return { page, signs: signs.map((s) => [Math.round(s.x * 10), Math.round(s.baseline * 10)]) };
}

/** Reads all formulas of a paper, and gives each written-down one the verdict of the formula that holds nearly all its signs. */
export async function scorePaper(paper: Paper, folder: string, read: Reader): Promise<Verdict[]> {
  const found = (await findFormulas(`${folder}/${paper.file}`)).map((formula) => ({ formula, places: new Set(toCase(formula).signs.map(String)), verdict: undefined as Verdict | undefined }));
  return paper.formulas.map(({ page, signs }): Verdict => {
    const holds = (places: ReadonlySet<string>) => signs.filter((s) => places.has(String(s))).length;
    const best = found.filter((f) => f.formula.page === page).map((f) => ({ f, share: holds(f.places) / signs.length })).sort((a, b) => b.share - a.share)[0];
    if (!best || best.share < 0.9) return { page, latex: undefined, fault: "not found whole" };
    return (best.f.verdict ??= judge(best.f.formula, read));
  });
}

function judge(formula: PrintedFormula, read: Reader): Verdict {
  let latex: string | undefined;
  try {
    latex = read(formula);
  } catch (error) {
    return { page: formula.page, latex, fault: `crash: ${(error as Error).message}` };
  }
  return { page: formula.page, latex, fault: latex === undefined ? "not read" : faultIn(latex, formula) };
}
