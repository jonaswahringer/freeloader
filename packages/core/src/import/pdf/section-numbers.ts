/** The number in front of a title: "2.1", "IV.", "B", "Appendix C:", "3)", "S.1". */
export interface SectionNumber {
  /** "S.1" and "S1.2" count the parts of a supplement. */
  kind: "decimal" | "roman" | "letter" | "small" | "supplement";
  /** One for each level the number names: 2.1 is [2, 1]. */
  parts: number[];
  /** Characters it takes up, with its punctuation. */
  length: number;
  isPunctuated: boolean;
  /** "1)" counts what a section has in it, and never the sections. */
  isItem: boolean;
  /** Says so: "Appendix A". */
  isAppendix: boolean;
  /** "I", "V", "C" and the like are letters as well as roman numbers. */
  also?: { kind: "letter"; parts: number[] };
}

const NUMBER = /^\s*(?:§\s*|(?:section|appendix)\s+)?(?:(S\.?)?(\d{1,2}(?:\s?\.\s?\d{1,2})*)|([IVXL]{1,6})|([A-Z])((?:\.\d{1,2})*)|([a-z]))\s*([.:)]{0,2})(?=\s)\s*/i;

export function readNumber(text: string): SectionNumber | undefined {
  const match = NUMBER.exec(text);
  if (!match) return undefined;
  const [all, supplement, decimal, roman, letter, deeper, , mark] = match;
  const rest = { length: all.length, isPunctuated: mark !== "", isItem: mark!.includes(")"), isAppendix: /^\s*appendix/i.test(all) };
  if (supplement?.startsWith("s")) return undefined;
  if (decimal !== undefined) return { kind: supplement ? "supplement" : "decimal", parts: decimal.split(".").map(Number), ...rest };
  const sign = roman ?? letter;
  if (sign === undefined) return undefined;
  if (sign === sign.toLowerCase()) return mark ? { kind: "small", parts: [letterValue(sign)], ...rest } : undefined;
  if (roman !== undefined) {
    if (!mark && !/^(?:appendix|section)/i.test(text.trim()) && /^\s*I\s+\P{Lu}/u.test(text)) return undefined;
    const also = roman.length === 1 ? { also: { kind: "letter" as const, parts: [letterValue(roman)] } } : {};
    return { kind: "roman", parts: [romanValue(roman)], ...rest, ...also };
  }
  if (sign === "A" && !mark && !deeper && !/^appendix/i.test(text.trim()) && !/^\s*A\s{2,}/.test(text) && /^\s*A\s+\p{Ll}/u.test(text)) return undefined;
  return { kind: "letter", parts: [letterValue(sign), ...(deeper ? deeper.slice(1).split(".").map(Number) : [])], ...rest };
}

const letterValue = (letter: string) => letter.toUpperCase().charCodeAt(0) - 64;

function romanValue(text: string): number {
  const values: Readonly<Record<string, number>> = { I: 1, V: 5, X: 10, L: 50 };
  return [...text.toUpperCase()].reduce((sum, c, i, all) => sum + (values[c]! < (values[all[i + 1] ?? ""] ?? 0) ? -values[c]! : values[c]!), 0);
}

export interface Numbered {
  number: SectionNumber;
  /** Titles of one level are printed alike, except that some are in capitals by chance. */
  look: string;
  isCapitals: boolean;
  /** Whether that look differs from running text. */
  isDistinct: boolean;
  size: number;
  /** Comes after a title that says "Appendix" or "Supplementary material". */
  isAppended?: boolean;
}

type Kind = SectionNumber["kind"];
interface Reading { kind: Kind; parts: number[] }
/** A number that later ones can be below. `isFirst` if it is the first part of its title's number: "A", and not the 1 of "A.1". */
interface Open { kind: Kind; value: number; isFirst: boolean }

/** Some numbers may be missing where a title was not seen. */
const MOST_MISSING = 2;
const isNext = (value: number, before: number) => value > before && value - before <= 1 + MOST_MISSING;

const readingsOf = ({ number }: Numbered): Reading[] => (number.also ? [number, number.also] : [number]);

/**
 * Keeps the numbers that count up, and says how deep each one is. Lists and references
 * count up too, but they are printed in another way, and start over or don't fit in.
 */
export function sequences<T extends Numbered>(items: readonly T[]): { item: T; level: number }[] {
  const top = outermost(items);
  const out: { item: T; level: number }[] = [];
  /** The open number of each level, outermost first. */
  const open: Open[] = [];
  /** The level of titles with one number, by kind and look. */
  const levels = new Map<string, number>();
  let isInAppendix = false;
  for (const item of items) {
    if (item.isAppended && !isInAppendix) open.length = Math.min(open.length, 1);
    isInAppendix = item.isAppended === true;
    // "I" after "H" is a letter.
    const follows = ({ kind, parts }: Reading) => open.some((o) => o.kind === kind && o.value + 1 === parts[0]);
    for (const reading of readingsOf(item).sort((a, b) => Number(follows(b)) - Number(follows(a)))) {
      const level = reading.parts.length > 1 ? levelOfParts(reading) : levelOfSingle(reading, item);
      if (level === undefined) continue;
      open.length = Math.min(open.length, level - 1);
      const { kind, parts } = reading;
      const outside = level - parts.length;
      while (open.length < level - 1) open.push({ kind, value: parts[open.length - outside] ?? 1, isFirst: open.length === outside });
      open.push({ kind, value: parts[parts.length - 1]!, isFirst: parts.length === 1 });
      out.push({ item, level });
      break;
    }
  }
  return out;

  /** "2.1" says itself how deep it is. The title above it may not have been seen, but can't be a later one. */
  function levelOfParts({ kind, parts }: Reading): number | undefined {
    // "A.1" is below "A", which can itself stand below "I".
    const outside = open.map((o) => o.isFirst && o.kind === kind && (o.value === parts[0] || o.value + 1 === parts[0])).lastIndexOf(true);
    const level = Math.max(0, outside) + parts.length;
    const [value, above] = [parts[parts.length - 1]!, parts[parts.length - 2]!];
    const [parent, sibling] = [open[level - 2], open[level - 1]];
    if (parent !== undefined && above !== parent.value) return above === parent.value + 1 && isNext(value, 0) ? level : undefined;
    return isNext(value, sibling?.value ?? 0) ? level : undefined;
  }

  function levelOfSingle({ kind, parts }: Reading, { number, look, isDistinct, isCapitals }: T): number | undefined {
    const value = parts[0]!;
    // Letters in the very style of the sections are appendices, and so is a supplement. Below roman numbers, letters can look alike too.
    const isAppendix = (kind === "letter" || kind === "supplement") && (number.isAppendix || (!number.isItem && look === top?.look && (top.kind === "decimal" || isCapitals === top.isCapitals)));
    if (isAppendix || (!number.isItem && look === top?.look && kind === top.kind)) {
      return isNext(value, open[0]?.kind === kind ? open[0].value : 0) ? 1 : undefined;
    }
    const key = `${kind} ${number.isItem} ${look}`;
    const known = levels.get(key);
    if (known !== undefined) {
      const before = open[known - 1];
      return known <= open.length + 1 && (isNext(value, before?.value ?? 0) || (value === 1 && open.length < known)) ? known : undefined;
    }
    if ((!isDistinct && kind !== "letter") || value !== 1 || open.length === 0 || (kind === top?.kind && !number.isItem) || open.some((o) => o.kind === kind)) return undefined;
    levels.set(key, open.length + 1);
    return open.length + 1;
  }
}

interface Chain { kind: Kind; look: string; last: number; length: number; worth: number; size: number; capitals: number }

/** The sections themselves: the first numbers that count up in one look, and go far enough. */
function outermost(items: readonly Numbered[]): { kind: Kind; look: string; isCapitals: boolean } | undefined {
  const chains = new Map<string, Chain>();
  for (const item of items) for (const { kind, parts } of readingsOf(item)) {
    if (parts.length > 1 || kind === "small" || item.number.isItem) continue;
    const key = `${kind} ${item.look}`;
    const chain = chains.get(key) ?? { kind, look: item.look, last: 0, length: 0, worth: item.isDistinct ? 3 : 1, size: item.size, capitals: 0 };
    chains.set(key, chain);
    if (!isNext(parts[0]!, chain.last)) continue;
    chain.last = parts[0]!;
    chain.length++;
    if (item.isCapitals) chain.capitals++;
  }
  // The sections begin before their subsections do, of which there can be more.
  const most = Math.max(0, ...[...chains.values()].map((c) => c.length * c.worth));
  const fit = [...chains.values()].filter((c) => c.length > 1 && c.length * c.worth >= most / 3);
  // Nothing within a section has a title in larger type. Before the sections, the places where the authors work may be counted.
  // Small capitals are as high as small letters in type a quarter larger.
  const sizeOf = (c: Chain) => c.size * (c.capitals * 2 > c.length ? 1.25 : 1);
  const best = fit.find((c) => fit.every((other) => sizeOf(other) < sizeOf(c) + 0.5));
  return best && { kind: best.kind, look: best.look, isCapitals: best.capitals * 2 > best.length };
}

/** What statements are called in English, German and French. */
const STATEMENT = `(?:${[
  "theorem|lemma|proposition|corollary|definition|remark|example|claim|conjecture|assumption|proof|exercise|problem|question|fact|observation|algorithm|case|step",
  "satz|folgerung|korollar|bemerkung|beispiel|behauptung|vermutung|beweis|aufgabe",
  "théorème|lemme|corollaire|définition|remarque|exemple|preuve|démonstration|exercice",
].join("|")})s?`;
const UNCOUNTED = new RegExp(`^${STATEMENT}\\s*[.:(]`, "i");
const COUNTED = new RegExp(`^${STATEMENT}\\s+\\d+(?:\\.\\d+)*[.:]?\\s+\\(?\\p{Lu}`, "iu");

/** "Theorem." or "Lemma (Zorn)": what a numbered statement opens with, where a section has its title. */
export const opensStatement = (title: string) => UNCOUNTED.test(title);

/** "Theorem 1. Given a map": a line that opens a statement, and is no part of a title. */
export const opensNumberedStatement = (line: string) => COUNTED.test(line);
