import type { PdfLine, PdfRun } from "./engine.ts";

/** Accents that have a character of their own, and the combining mark for each. */
const ACCENTS: Readonly<Record<string, string>> = {
  "´": "\u0301", "`": "\u0300", "ˆ": "\u0302", "^": "\u0302", "˜": "\u0303", "~": "\u0303", "¨": "\u0308",
  "ˇ": "\u030C", "˘": "\u0306", "¯": "\u0304", "˚": "\u030A", "˙": "\u0307", "˝": "\u030B",
};
const CIRCLED: Readonly<Record<string, string>> = { c: "©", C: "©", r: "®", R: "®", P: "℗" };
const CIRCLE = "\u20DD";

/**
 * Older TeX fonts have no "é" and no "©": they print an accent and then a letter
 * under it, or a letter and then a circle around it. Read in order that is "´e".
 * Only signs printed over each other are joined, so "a ~ b" stays as it is.
 */
export function joinOverprints(line: PdfLine): PdfLine {
  const runs: PdfRun[] = [];
  for (const source of line.runs) {
    const run = source.mono ? source : joinInside({ ...source, text: withEpsilon(source.text) });
    const last = runs[runs.length - 1];
    const joined = last && !run.mono && !last.mono ? circled(last, run) ?? accented(last, run) : undefined;
    if (joined) runs[runs.length - 1] = joined;
    else runs.push(run);
  }
  return { ...line, runs };
}

function circled(letter: PdfRun, circle: PdfRun): PdfRun | undefined {
  const sign = CIRCLED[letter.text.trim()];
  if (!sign || !circle.text.startsWith(CIRCLE) || circle.x0 > letter.x1) return undefined;
  return { ...letter, text: sign + circle.text.slice(1), starts: [letter.starts[0]!, ...circle.starts.slice(1)], x1: Math.max(letter.x1, circle.x1) };
}

function accented(before: PdfRun, letter: PdfRun): PdfRun | undefined {
  const end = before.text.length - 1;
  const sign = compose(before.text[end], letter.text[0]);
  if (!sign || before.size !== letter.size || letter.x0 > before.x1 - letter.size * 0.05) return undefined;
  // Over a tall letter the accent is printed higher, and in math it can come from another font.
  const isAlone = before.text.trim().length === 1;
  const drop = letter.baseline - before.baseline;
  if (isAlone ? drop < -0.3 || drop > letter.size * 0.35 : Math.abs(drop) >= 0.3 || before.bold !== letter.bold) return undefined;
  return {
    ...(isAlone ? letter : before),
    text: before.text.slice(0, end) + sign + letter.text.slice(1),
    starts: [...before.starts.slice(0, end), ...[...sign].map(() => letter.starts[0]!), ...letter.starts.slice(1)],
    x0: Math.min(before.x0, letter.x0),
    x1: Math.max(before.x1, letter.x1),
  };
}

/** TeX's epsilon is called "epsilon1", which is read as an o with a hook. Between letters it is one. */
const withEpsilon = (text: string) => text.replace(/(?<!\p{L})ǫ(?!\p{L})/gu, "ϵ");

/** Joins an accent and a letter that the engine left in one run, because they overlap only a little. */
function joinInside(run: PdfRun): PdfRun {
  let { text, starts } = run;
  for (let i = 0; i < text.length - 1; i++) {
    const sign = compose(text[i], text[i + 1]);
    if (!sign || starts[i + 1]! - starts[i]! > run.size * 0.2) continue;
    text = text.slice(0, i) + sign + text.slice(i + 2);
    starts = [...starts.slice(0, i), ...[...sign].map(() => starts[i + 1]!), ...starts.slice(i + 2)];
  }
  return text === run.text ? run : { ...run, text, starts };
}

/** What an accent and a letter make: one character, or the letter and a mark that stands over it. */
function compose(accent: string | undefined, letter: string | undefined): string | undefined {
  const mark = accent === undefined ? undefined : ACCENTS[accent];
  if (!mark || !letter || !/\p{L}/u.test(letter)) return undefined;
  // Under an accent, i and j are printed without their dot.
  return ((letter === "ı" ? "i" : letter === "ȷ" ? "j" : letter) + mark).normalize("NFC");
}

/** Korean syllables up to where the letters of formulas can be mistaken for them. */
const KOREAN = /[\uAC00-\uD3FF]/;
const CUT_LETTER = /[\uD400-\uD7FF]/g;

/**
 * The letters of formulas have numbers of five digits, such as 1D45B for an italic n. Some
 * programs write only the last four, which name a Korean syllable. Puts the letter back
 * where the document has no other Korean.
 */
export function restoreLetters(pages: readonly PdfLine[][]): PdfLine[][] {
  const runs = pages.flat().flatMap((line) => line.runs);
  if (!runs.some((run) => run.text.search(CUT_LETTER) >= 0) || runs.some((run) => KOREAN.test(run.text))) return [...pages];
  const restored = (run: PdfRun) => ({ ...run, text: run.text.replace(CUT_LETTER, (sign) => plainLetter(String.fromCodePoint(0x10000 + sign.charCodeAt(0))) ?? sign) });
  return pages.map((lines) => lines.map((line) => ({ ...line, runs: line.runs.map(restored) })));
}

/** One sign for one, as each has its place in the line. */
function plainLetter(letter: string): string | undefined {
  const plain = letter === "\u{1D455}" ? "h" : letter.normalize("NFKC");
  return plain.length === 1 ? plain : undefined;
}
