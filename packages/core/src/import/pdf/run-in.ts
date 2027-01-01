import type { PdfRun } from "./engine.ts";
import { splitRow, type Row } from "./layout.ts";
import { opensStatement, readNumber } from "./section-numbers.ts";

/**
 * Cuts a numbered title from the text that goes on in the same line: "1.2. Main results.
 * The first of them ...". The title is bold or italic up to its full stop, and the text is not.
 */
export function splitRunIn(row: Row): [title: Row, rest: Row] | undefined {
  const number = readNumber(row.text);
  if (!number?.isPunctuated) return undefined;
  let skip = row.text.slice(0, number.length).replace(/\s/g, "").length;
  const letters = row.cells.flatMap((cell) => cell.runs).flatMap((run) => [...run.starts].map((x, i) => ({ x, run, text: run.text[i]! })))
    .filter(({ text }) => text.trim() !== "" && skip-- <= 0);
  const isLetter = (text: string) => /\p{L}/u.test(text);
  // A title can open with a formula, which says nothing about its style.
  const style = letters.find((l) => /\p{L}{3}/u.test(l.run.text))?.run;
  if (!style || !(style.bold || style.italic)) return undefined;
  const isStyled = (run: PdfRun) => (style.bold ? run.bold : run.italic);
  // A title can hold a formula in another style, and a formula in the style of the title can open the text.
  const stops = letters.flatMap(({ text }, i) => {
    const words = letters.slice(0, i).filter((l) => isLetter(l.text));
    return /[.:]/.test(text) && words.filter((l) => isStyled(l.run)).length > words.length * 0.7 ? [i] : [];
  });
  const opensText = (i: number) => { const next = letters.slice(i + 1).find((l) => isLetter(l.text)); return next !== undefined && !isStyled(next.run); };
  const upright = letters.findIndex(({ text, run }) => isLetter(text) && !isStyled(run));
  const stop = stops.find(opensText) ?? stops.filter((i) => i < upright).at(-1) ?? -1;
  return stop > 2 && !opensStatement(row.text.slice(number.length).trim()) ? splitRow(row, letters[stop + 1]!.x) : undefined;
}

/** Cuts words in bold from the text after them, where nothing but the type parts the two: "Data sets We use the following". */
export function splitBoldOpening(row: Row): [title: Row, rest: Row] | undefined {
  const letters = row.cells.flatMap((cell) => cell.runs).flatMap((run) => [...run.starts].map((x, i) => ({ x, text: run.text[i]!, bold: run.bold }))).filter((l) => l.text.trim() !== "");
  const end = letters.findIndex((l) => !l.bold);
  const title = letters.slice(0, Math.max(end, 0)).map((l) => l.text).join("");
  if (!/^\p{Lu}[\p{L}-]{4,}$/u.test(title) || /^proof/i.test(title) || !/\p{Lu}/u.test(letters[end]!.text)) return undefined;
  return splitRow(row, letters[end]!.x);
}
