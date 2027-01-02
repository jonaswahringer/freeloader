import type { PdfRun } from "./engine.ts";
import { splitRow, type Row } from "./layout.ts";
import { opensNumberedStatement, opensStatement, readNumber } from "./section-numbers.ts";

/**
 * Cuts a numbered title from the text that goes on in the same line: "1.2. Main results.
 * The first of them ...". The title is bold or italic up to its full stop, and the text is not.
 */
export function splitRunIn(row: Row): [title: Row, rest: Row] | undefined {
  const number = readNumber(row.text);
  return number && (number.isPunctuated || number.parts.length > 1) && !opensStatement(row.text.slice(number.length).trim()) ? splitAfterTitle(row, number.length) : undefined;
}

/** The same where the title fills the line above, and ends in this one. */
export function splitContinued(above: Row, row: Row): [title: Row, rest: Row] | undefined {
  const styleOf = (run: PdfRun | undefined) => (run?.bold ? "bold" : run?.italic ? "italic" : run?.smallCapitals ? "small capitals" : undefined);
  const isWord = (run: PdfRun) => /\p{L}{2}/u.test(run.text);
  const style = styleOf(above.cells.flatMap((cell) => cell.runs).filter(isWord).at(-1));
  return style !== undefined && style === styleOf(row.cells[0]!.runs.find(isWord)) ? splitAfterTitle(row, 0) : undefined;
}

/** Cuts a row at the full stop that ends the words in the style of its first ones. `skip` letters in front say nothing about it. */
function splitAfterTitle(row: Row, from: number): [title: Row, rest: Row] | undefined {
  let skip = row.text.slice(0, from).replace(/\s/g, "").length;
  const letters = row.cells.flatMap((cell) => cell.runs).flatMap((run) => [...run.starts].map((x, i) => ({ x, run, text: run.text[i]! })))
    .filter(({ text }) => text.trim() !== "" && skip-- <= 0);
  const isLetter = (text: string) => /\p{L}/u.test(text);
  // A title can open with a formula, which says nothing about its style.
  const style = letters.find((l) => /\p{L}{3}/u.test(l.run.text))?.run;
  if (!style || !(style.bold || style.italic || style.smallCapitals)) return undefined;
  const isStyled = (run: PdfRun) => (style.bold ? run.bold : style.italic ? run.italic : run.smallCapitals === true);
  // A title can hold a formula in another style, and a formula in the style of the title can open the text.
  const stops = letters.flatMap(({ text }, i) => {
    const words = letters.slice(0, i).filter((l) => isLetter(l.text));
    return /[.:]/.test(text) && words.filter((l) => isStyled(l.run)).length > words.length * 0.7 ? [i] : [];
  });
  const opensText = (i: number) => { const next = letters.slice(i + 1).find((l) => isLetter(l.text)); return next !== undefined && !isStyled(next.run); };
  // A title can end with a formula after a colon, and so can a line of text that holds other words.
  const last = letters.filter((l) => isLetter(l.text)).at(-1);
  if (last && isStyled(last.run) && !letters.some(({ run }) => !isStyled(run) && /\p{L}{3}/u.test(run.text))) return undefined;
  const upright = letters.findIndex(({ text, run }) => isLetter(text) && !isStyled(run));
  const stop = stops.find(opensText) ?? stops.filter((i) => i < upright).at(-1) ?? -1;
  return stop > 2 ? splitRow(row, letters[stop + 1]!.x) : undefined;
}

/** Cuts words in bold from the text after them, where nothing but the type or a dash parts the two: "Data sets We use the following", "Results. – We found". */
export function splitBoldOpening(row: Row): [title: Row, rest: Row] | undefined {
  const letters = row.cells.flatMap((cell) => cell.runs).flatMap((run) => [...run.starts].map((x, i) => ({ x, text: run.text[i]!, bold: run.bold }))).filter((l) => l.text.trim() !== "");
  const end = letters.findIndex((l) => !l.bold);
  const title = letters.slice(0, Math.max(end, 0)).map((l) => l.text).join("");
  // A formula in a title is no text after it, nor is one at its end.
  const rest = letters.slice(end);
  if (rest.some((l) => l.bold) || !/\p{L}{3}/u.test(rest.map((l) => l.text).join(""))) return undefined;
  if (!/^\p{Lu}[\p{L}\p{N}()-]{4,}(?:\.[–—])?$/u.test(title) || opensNumberedStatement(row.text) || /^(?:proof|fig|tab|step|case|eq|program|algorithm|listing)/i.test(title) || !/\p{Lu}/u.test(letters[end]!.text)) return undefined;
  return splitRow(row, letters[end]!.x);
}
