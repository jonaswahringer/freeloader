import type { Candidate, Look } from "./headings.ts";
import { countWords, type Metrics } from "./layout.ts";
import { opensNumberedStatement, opensStatement } from "./section-numbers.ts";

/**
 * Some papers print titles without numbers in the size of their text or smaller: in
 * capitals, bold or italic, alone on a line. One such line can be anything. Where several
 * look the same, they are the headings of the document, along with `all` that are in larger
 * type. Gives each its level, and none where the size of the type says it all.
 */
export function withQuietTitles(all: readonly Candidate[], candidates: readonly Candidate[], metrics: Metrics): Map<Candidate, number | undefined> {
  const speakers = findSpeakers(candidates, metrics);
  const loud = all.filter((c) => !speakers.has(c));
  const quiet = repeated(candidates.filter((c) => !loud.includes(c) && !speakers.has(c) && isQuietTitle(c, metrics)));
  // The title of the document and its authors are larger, and there is one of each.
  const titles = loud.filter((c) => !loud.some((other) => other !== c && other.rows.includes(c.row)));
  const sections = titles.filter((c) => titles.some((other) => other !== c && sizeOf(other.look) === sizeOf(c.look) && other.look.capitals === c.look.capitals));
  const isMixed = sections.some((c) => c.look.capitals && sections.some((other) => !other.look.capitals && sizeOf(other.look) === sizeOf(c.look)));
  if (quiet.length === 0 && !isMixed) return new Map(loud.map((c) => [c, undefined]));
  // Titles in capitals stand above those of their size in small letters. But an introduction
  // in small letters is no part of a section, so where there is one the capitals say nothing.
  const isSection = ({ row, look }: Candidate, size: number) => !look.capitals && sizeOf(look) === size && SECTION.test(row.text.trim());
  const isAbove = (look: Look) => look.capitals && !sections.some((c) => isSection(c, sizeOf(look)));
  const tierOf = (look: Look) => sizeOf(look) + (isAbove(look) ? 0.5 : 0);
  const tiers = [...new Set(sections.map((c) => tierOf(c.look)))].sort((a, b) => b - a);
  // In the size of the text, the order says what is further down: the first title opens a section.
  const looks = [...new Set(quiet.map(({ look }) => keyOf(look)))];
  return new Map([
    ...loud.map((c): [Candidate, number] => [c, Math.max(0, tiers.indexOf(tierOf(c.look))) + 1]),
    ...quiet.map((c): [Candidate, number] => [c, tiers.length + looks.indexOf(keyOf(c.look)) + 1]),
  ]);
}

/**
 * The same between numbered titles: those that are printed like one of them have its level.
 * In `front` of the first one stand names as well, so there one alone says nothing.
 */
export function quietLevels(numbered: ReadonlyMap<Candidate, number>, candidates: readonly Candidate[], front: readonly Candidate[], metrics: Metrics): Map<Candidate, number> {
  const quiet = candidates.filter((c) => !numbered.has(c) && isQuietTitle(c, metrics));
  const several = repeated(quiet);
  return new Map(quiet.filter((c) => several.includes(c) || (!front.includes(c) && !statesFormula(c))).flatMap((candidate): [Candidate, number][] => {
    const alike = [...numbered].filter(([title]) => keyOf(title.look) === keyOf(candidate.look)).map(([, level]) => level);
    return alike.length > 0 ? [[candidate, Math.min(...alike)]] : [];
  }));
}

const sizeOf = ({ size }: Look) => Math.round(size * 5);
const SECTION = /^(?:introduction|references|bibliography)$/i;
const keyOf = ({ size, bold, italic, capitals, centred }: Look) => [Math.round(size * 2), bold, italic, capitals, centred].join(" ");

/** Words in a type of their own with white around them and running text below. */
function isQuietTitle({ look, rows, row, runIn, above, below, index, zoned: { column } }: Candidate, { bodySize }: Metrics): boolean {
  const text = rows.map((r) => r.text).join(" ").trim();
  const after = column.rows.slice(index + rows.length, index + rows.length + 4);
  return !runIn && (look.bold || look.italic || look.capitals) && rows.every((r) => r.cells.length === 1)
    && (look.centred || Math.abs(row.x0 - column.left) < bodySize * 0.8)
    && (above === undefined || above > 1.3) && below !== undefined && (below > 1.15 || (look.bold && (above === undefined || above > 1.5)))
    && after.some((next) => Math.abs(next.size - bodySize) < 0.3 && (after.length < 4 || next.x1 - next.x0 > (column.right - column.left) * 0.5))
    && countWords(after[0]!) > 1 && /^["“‘(]?\p{Lu}/u.test(after[0]!.text.trim())
    && text.length < 120 && /^(?=\p{Lu}).*\p{L}{3}(?!\p{N}).*(?<![.:;,])$/u.test(text) && !opensStatement(text) && !opensNumberedStatement(text);
}

/** Those whose look is found on three places and two pages. What states a formula doesn't count, but can be one of them. */
function repeated(titles: readonly Candidate[]): Candidate[] {
  const byLook = new Map<string, Candidate[]>();
  for (const title of titles) if (!statesFormula(title)) add(byLook, keyOf(title.look), title);
  const found = new Set([...byLook].filter(([, alike]) => alike.length > 2 && new Set(alike.map(({ row }) => row.page)).size > 1).map(([key]) => key));
  return titles.filter(({ look }) => found.has(keyOf(look)));
}

function add<T>(groups: Map<string, T[]>, key: string, item: T): void {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

/**
 * The names of those who speak in a play or an interview, above their words: the same few come
 * back again and again after others. Between the same parts of two recipes stands a larger title.
 */
function findSpeakers(candidates: readonly Candidate[], { largestText }: Metrics): Set<Candidate> {
  const byLook = new Map<string, { title: Candidate; part: number }[]>();
  let part = 0;
  for (const title of candidates) {
    if (title.look.size >= largestText * 1.3) part++;
    else if (!title.runIn && title.rows.length === 1 && (title.look.bold || title.look.capitals || title.look.italic)) add(byLook, keyOf(title.look), { title, part });
  }
  const isBack = (group: readonly { title: Candidate; part: number }[]) => {
    const last = new Map<string, number>();
    return group.filter(({ title, part }, i) => {
      const key = `${part} ${title.row.text.trim()}`;
      const before = last.get(key);
      last.set(key, i);
      return before !== undefined && before < i - 1;
    }).length;
  };
  return new Set([...byLook.values()].filter((group) => group.length > 3 && isBack(group) * 3 >= group.length).flatMap((group) => group.map(({ title }) => title)));
}

const statesFormula = ({ rows }: Candidate) => rows.some((row) => /[=<>≤≥∈]/.test(row.text));
