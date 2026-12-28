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
    const run = source.mono ? source : joinInside(source);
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
  const sameStyle = before.size === letter.size && before.bold === letter.bold && Math.abs(before.baseline - letter.baseline) < 0.3;
  const char = compose(before.text[end], letter.text[0]);
  if (!sameStyle || !char || letter.x0 > before.x1 - letter.size * 0.05) return undefined;
  return {
    ...before,
    text: before.text.slice(0, end) + char + letter.text.slice(1),
    starts: [...before.starts.slice(0, end), ...letter.starts],
    x1: Math.max(before.x1, letter.x1),
  };
}

/** Joins an accent and a letter that the engine left in one run, because they overlap only a little. */
function joinInside(run: PdfRun): PdfRun {
  let { text, starts } = run;
  for (let i = 0; i < text.length - 1; i++) {
    const char = compose(text[i], text[i + 1]);
    if (!char || starts[i + 1]! - starts[i]! > run.size * 0.2) continue;
    text = text.slice(0, i) + char + text.slice(i + 2);
    starts = [...starts.slice(0, i), ...starts.slice(i + 1)];
  }
  return text === run.text ? run : { ...run, text, starts };
}

/** The one character that an accent and a letter make, if there is one. */
function compose(accent: string | undefined, letter: string | undefined): string | undefined {
  const mark = accent === undefined ? undefined : ACCENTS[accent];
  if (!mark || !letter || !/\p{L}/u.test(letter)) return undefined;
  // Under an accent, i and j are printed without their dot.
  const char = ((letter === "ı" ? "i" : letter === "ȷ" ? "j" : letter) + mark).normalize("NFC");
  return char.length === 1 ? char : undefined;
}
