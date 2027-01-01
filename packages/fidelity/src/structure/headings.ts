import type { BookHeading } from "./book-flow.ts";
import type { KeyHeading, Words } from "./key.ts";
import { lettersOf, saysTheSame } from "./letters.ts";
import type { Share } from "./share.ts";

/** "2.1", "IV.", "A.", "Appendix B:" and "§ 3" before a title: made by the class, so the key has none. */
const NUMBER = /^(?:§\s*)?(?:(?:appendix|chapter|section|part)\s*)?(?:(?:\d+|[A-Z]|[IVXL]+)(?:\s?[.\-]\s?(?:\d+|[A-Za-z]|[ivx]+))*\s*[.:)–—-]{0,2})(?=\s|$)\s*/i;
/** Headings that a class or a command prints without the key knowing of them. */
const PRINTED_BY_CLASS = /^(abstract|references|referencesandnotes|bibliography|contents|tableofcontents|acknowledge?ments?|keywords|appendix|appendices|literature|literaturecited|supplementarymaterial|listoffigures|listoftables|noteadded|notes)$/;

/** Headings with the right text, in the right order, and on the right level. */
export function scoreHeadings(expected: readonly KeyHeading[], neutral: readonly Words[], actual: readonly BookHeading[]): Share {
  const matches = (title: Words, text: string) => saysTheSame(title, text) || saysTheSame(title, text.replace(NUMBER, ""));
  const right = (e: KeyHeading, a: BookHeading) => matches(e.title, a.text);
  const width = actual.length + 1;
  // A title on the right level is worth more, where two have the same words.
  const best = new Float64Array((expected.length + 1) * width);
  const value = (i: number, j: number) => (right(expected[i]!, actual[j]!) ? 1 + (expected[i]!.level === actual[j]!.level ? 0.5 : 0) : 0);
  for (let i = expected.length - 1; i >= 0; i--) for (let j = actual.length - 1; j >= 0; j--) {
    const pair = value(i, j);
    best[i * width + j] = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!, pair > 0 ? pair + best[(i + 1) * width + j + 1]! : 0);
  }
  const share: Share = { expected: expected.length, right: 0, madeUp: 0, faults: [] };
  const extra = (a: BookHeading) => {
    if (a.isTitle) return;
    if (PRINTED_BY_CLASS.test(lettersOf(a.text.replace(NUMBER, ""))) || PRINTED_BY_CLASS.test(lettersOf(a.text)) || neutral.some((n) => matches(n, a.text) || isPartOf(a.text, n))) return;
    share.madeUp++;
    share.faults.push(`made up: ${a.text.slice(0, 90)} (level ${a.level})`);
  };
  const missing = (e: KeyHeading) => share.faults.push(`missing: ${titleOf(e)} (level ${e.level})`);
  let [i, j] = [0, 0];
  while (i < expected.length || j < actual.length) {
    if (i >= expected.length) { extra(actual[j++]!); continue; }
    if (j >= actual.length) { missing(expected[i++]!); continue; }
    const here = best[i * width + j]!;
    const pair = value(i, j);
    if (pair > 0 && Math.abs(here - pair - best[(i + 1) * width + j + 1]!) < 1e-9) {
      const [e, a] = [expected[i++]!, actual[j++]!];
      if (e.level === a.level) share.right++;
      else share.faults.push(`level ${e.level} read as ${a.level}: ${titleOf(e)}`);
    } else if (here === best[i * width + j + 1]!) extra(actual[j++]!);
    else missing(expected[i++]!);
  }
  return share;
}

/** A long title can be set in several lines or sizes. */
const isPartOf = (text: string, title: Words) => lettersOf(text).length > 10 && lettersOf(title.join(" ")).includes(lettersOf(text));

const titleOf = (h: KeyHeading) => h.title.map((w) => (typeof w === "number" ? "·" : w)).join("").trim();
