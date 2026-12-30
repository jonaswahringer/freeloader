import { readFileSync } from "node:fs";
import { importPdf, type PrintedFormula } from "@freeloader/core";
import { mupdfEngine } from "@freeloader/pdf-mupdf";
import { faultIn, isProvenButForSmallIndices } from "./judge.ts";

export type Reader = (formula: PrintedFormula) => string | undefined;

/** The formulas a paper has. They are written down whole and once, so that finding fewer of them, smaller ones or other signs can't raise the score. */
export interface Paper {
  file: string;
  formulas: PrintedFormula[];
}

export interface Verdict {
  page: number;
  latex: string | undefined;
  /** What is wrong, or undefined when the LaTeX is proven. */
  fault: string | undefined;
  /** 1 for proven LaTeX, and half a point when only the type size of an index is another one. */
  points: 0 | 0.5 | 1;
}

export async function findFormulas(path: string): Promise<PrintedFormula[]> {
  const found: PrintedFormula[] = [];
  await importPdf(new Uint8Array(readFileSync(path)), mupdfEngine, { onFormula: (formula) => found.push(formula) });
  return found;
}

/** Lengths to a thousandth of a point. */
export function toCase(formula: PrintedFormula): PrintedFormula {
  return JSON.parse(JSON.stringify(formula, (_, value: unknown) => (typeof value === "number" ? Math.round(value * 1000) / 1000 : value))) as PrintedFormula;
}

/** Where its signs stand, in tenths of a point. */
const placesOf = ({ signs }: PrintedFormula): string[] => signs.map((s) => `${Math.round(s.x * 10)} ${Math.round(s.baseline * 10)}`);

/**
 * Has the reader read each written-down formula as the importer finds it today, which is the one
 * that holds nearly all its signs. What it says is compared with what was written down.
 */
export async function scorePaper(paper: Paper, folder: string, read: Reader): Promise<Verdict[]> {
  const found = (await findFormulas(`${folder}/${paper.file}`)).map((formula) => ({ formula, places: new Set(placesOf(toCase(formula))) }));
  return paper.formulas.map((printed): Verdict => {
    const own = placesOf(printed);
    const shareIn = (places: ReadonlySet<string>) => own.filter((s) => places.has(s)).length / own.length;
    const best = found.filter((f) => f.formula.page === printed.page).map(({ formula, places }) => ({ formula, share: shareIn(places) })).sort((a, b) => b.share - a.share)[0];
    if (!best || best.share < 0.9) return { page: printed.page, latex: undefined, fault: "not found whole", points: 0 };
    return judge(printed, best.formula, read);
  });
}

function judge(printed: PrintedFormula, found: PrintedFormula, read: Reader): Verdict {
  let latex: string | undefined;
  try {
    // A copy, so that the reader can't change what the next one gets.
    latex = read(structuredClone(found));
  } catch (error) {
    return { page: printed.page, latex, fault: `crash: ${(error as Error).message}`, points: 0 };
  }
  if (latex === undefined) return { page: printed.page, latex, fault: "not read", points: 0 };
  const fault = faultIn(latex, printed);
  const points = fault === undefined ? 1 : isProvenButForSmallIndices(latex, printed) ? 0.5 : 0;
  return { page: printed.page, latex, fault, points };
}
