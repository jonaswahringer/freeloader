import type { PdfLine, PdfPage } from "./engine.ts";
import { mostCommon } from "./statistics.ts";

/** How far into a page a counted line can stand, where a small sheet is printed on a large one. Text can end there as well. */
const FARTHEST = 0.2;

/** How much of a page is usually left white above and below the text. */
const MARGIN = 0.1;

/** A line that says it counts the pages. */
const PAGE_LABEL = /^(?:page|seite)\s+\d+\b/i;

/** Running heads and page numbers: what is printed on a page but isn't part of the text. */
export function findFurniture(pages: readonly PdfPage[]): Set<PdfLine> {
  if (pages.length < 3) return new Set();
  const bodySize = mostCommon(pages.flatMap((p) => p.lines).flatMap((l) => l.runs), (r) => r.size, (r) => r.text.trim().length) ?? 10;
  const numbered = numberedLines(pages, bodySize);
  const found = new Set([...repeatedLines(pages, bodySize), ...numbered]);
  const inside = new Set(pages.flatMap((page) => linesInside(page, found)));
  return new Set([...found].filter((line) => !inside.has(line) || numbered.includes(line)));
}

/** The lines between the middle of a page and the first one on either side that is text: below it is no running head. */
function linesInside({ lines, height }: PdfPage, furniture: ReadonlySet<PdfLine>): PdfLine[] {
  const text = lines.filter((l) => !furniture.has(l)).map(baselineOf);
  const [first, last] = [Math.min(...text), Math.max(...text)];
  return lines.filter((l) => (baselineOf(l) < height / 2 ? baselineOf(l) > first + 2 : baselineOf(l) < last - 2));
}

const textOf = (line: PdfLine) => line.runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim();
const baselineOf = (line: PdfLine) => line.runs[0]!.baseline;

/** A line in a margin, and what it says apart from its numbers. */
interface Printed {
  page: number;
  line: PdfLine;
  key: string;
  /** Larger than the text, as the title of a slide is and a running head seldom. */
  isLarge: boolean;
}

/**
 * Found by where they are: the same baseline in the top or bottom margin of many
 * pages, with text that repeats there once numbers are ignored. Text that repeats
 * anywhere else is content (P-01).
 */
function repeatedLines(pages: readonly PdfPage[], bodySize: number): PdfLine[] {
  const slots = new Map<string, Printed[]>();
  pages.forEach((page, p) => {
    const baselines = page.lines.map(baselineOf);
    const [first, last] = [Math.min(...baselines), Math.max(...baselines)];
    for (const line of page.lines) {
      const y = baselineOf(line);
      const words = textOf(line).replace(/\d+/g, "#").replace(/^[ivxlc]+$/i, "#");
      const isWithin = (margin: number) => y <= page.height * margin || y >= page.height * (1 - margin);
      // A bare page number is sometimes set close to the text, and so is a running head with nothing above it.
      const isHead = (y === first || y === last) && !isWithin(MARGIN);
      if (!isWithin(words === "#" || isHead ? 0.16 : MARGIN)) continue;
      // A title or a note can stand there as well, and only its number changes.
      const isLarge = words !== "#" && line.runs[0]!.size > bodySize + 0.5;
      const isExact = isLarge || (isHead && words !== "#" && y === last);
      const key = isExact ? textOf(line) : words;
      const slot = `${y < page.height / 2 ? "top" : "bottom"}${Math.round(y / 2)}`;
      slots.set(slot, [...(slots.get(slot) ?? []), { page: p, line, key, isLarge }]);
    }
  });
  return [...slots.values()].flatMap((slot) => {
    const onPages = new Set(slot.map((s) => s.page)).size;
    if (onPages < Math.max(3, pages.length * 0.25)) return [];
    // Signs that stand side by side on one page repeat nothing.
    const isRepeated = (s: Printed) => slot.some((o) => o.page !== s.page && o.key === s.key);
    const repeated = slot.filter(isRepeated);
    const repeating = new Set(repeated.map((s) => s.page));
    if (repeating.size < onPages * 0.6 || repeated.length < slot.length * 0.6) return [];
    const isTitle = areTitles(slot.filter((s) => s.isLarge), pages);
    // The name of a chapter of one page is beside the page number, or far from the text. A line of the text is neither.
    return slot.filter((s) => !(s.isLarge && isTitle) && (repeated.includes(s) || repeating.has(s.page) || isApart(s.line, pages[s.page]!))).map((s) => s.line);
  });
}

const isSlide = ({ width, height }: PdfPage) => width > height;

/**
 * Whether large lines at one height are titles, as those of slides or lessons. Some pages have the
 * same one, and others have their own, while nearly every running head comes again on the next page
 * or the one after it. On slides, a head is on nearly all of them.
 */
function areTitles(large: readonly Printed[], pages: readonly PdfPage[]): boolean {
  const byKey = new Map<string, number[]>();
  for (const { key, page } of large) byKey.set(key, [...(byKey.get(key) ?? []), page]);
  const found = [...byKey.values()];
  if (large.some(({ page }) => isSlide(pages[page]!))) return Math.max(...found.map((on) => on.length)) < pages.length * 0.8;
  const again = found.filter((on) => on.some((page) => on.includes(page + 1) || on.includes(page + 2)));
  return again.length < found.length * 0.75 && again.flat().length < large.length * 0.85;
}

/** True when nothing is printed in the two lines above and below. */
function isApart(line: PdfLine, page: PdfPage): boolean {
  const size = line.runs[0]!.size;
  return page.lines.every((l) => onOneLine(l, line) || Math.abs(baselineOf(l) - baselineOf(line)) > size * 2);
}

/** A line that may be a page number with its running head. */
interface Numbered {
  page: PdfPage;
  line: PdfLine;
  /** The same for all numbers that go up by one from page to page. */
  series: string;
  /** What is printed next to the number. */
  beside: string;
  opensLine: boolean;
}

/**
 * Found by counting: the first or last printed line of a page holds a number that
 * goes up by one from page to page. That number is the page number wherever it
 * stands, and what is printed beside it is the running head, even if every
 * chapter or section has another one.
 *
 * Footnotes and headings can count along with the pages too. So a page has one
 * page number, and a number that opens a line of words needs more to be it.
 */
function numberedLines(pages: readonly PdfPage[], bodySize: number): PdfLine[] {
  const series = new Map<string, Numbered[]>();
  for (const found of pages.flatMap((page, p) => numberedEdges(page, p, bodySize))) series.set(found.series, [...(series.get(found.series) ?? []), found]);
  // Books start over after the front matter, or leave plates out, so there can be several series.
  // Roman numbers are only used for a few pages, and hardly ever by chance.
  const enough = (name: string) => (name.startsWith("roman") ? 3 : Math.max(3, pages.length * 0.03));
  const pageNumbers = new Map<PdfPage, Numbered>();
  // The longest series has the first say.
  for (const [name, all] of [...series].sort(([, a], [, b]) => b.length - a.length)) {
    if (all.length < enough(name)) continue;
    const numbers = all.filter((n) => isPageNumber(n, all));
    // A head that is on one page only stands where the others do.
    const heads = all.filter((n) => numbers.some((o) => Math.abs(baselineOf(o.line) - baselineOf(n.line)) < 2));
    for (const n of [...numbers.filter((o) => o.beside === ""), ...heads]) if (!pageNumbers.has(n.page)) pageNumbers.set(n.page, n);
  }
  const counted = [...pageNumbers.values()];
  // A figure can reach below the number of its page. Then it stands where the others do.
  const isNumberOf = (p: number, line: PdfLine) => counted.some((n) => n.series === `arabic ${p - Number(textOf(line))}` && Math.abs(baselineOf(n.line) - baselineOf(line)) < 2);
  const passed = pages.flatMap((page, p) => (pageNumbers.has(page) ? [] : page.lines.filter((line) => isNumberOf(p, line))));
  return [...counted.flatMap(({ page, line }) => page.lines.filter((l) => onOneLine(l, line))), ...passed];
}

/** By itself, at the end of a line in the margin, or beside words that come again. A footnote, a heading or the end of a text is none of these. */
function isPageNumber({ page, line, beside, opensLine }: Numbered, series: readonly Numbered[]): boolean {
  const isInMargin = Math.min(baselineOf(line), page.height - baselineOf(line)) < page.height * MARGIN;
  return beside === "" || (!opensLine && isInMargin) || series.filter((o) => o.beside === beside).length > 1;
}

/** The first and the last printed line of a page, where they hold a number. */
function numberedEdges(page: PdfPage, index: number, bodySize: number): Numbered[] {
  const baselines = page.lines.map(baselineOf);
  const [first, last] = [Math.min(...baselines), Math.max(...baselines)];
  return page.lines.flatMap((line) => {
    const y = baselineOf(line);
    const atEdge = (y < first + 1.5 && y < page.height * FARTHEST) || (y > last - 1.5 && y > page.height * (1 - FARTHEST));
    // "Chapter 7" at the top of the seventh page is a title.
    if (!atEdge || (line.runs[0]!.size > bodySize + 0.5 && !PAGE_LABEL.test(textOf(line)))) return [];
    // A heading can stand a little apart from its number. A running head is at the other side of the page.
    const near = page.lines.filter((l) => l !== line && onOneLine(l, line) && Math.max(l.box.x0 - line.box.x1, line.box.x0 - l.box.x1) < bodySize * 3);
    return numbersOf(textOf(line)).map(({ value, roman, beside, opensLine }) => ({
      page, line, series: `${roman ? "roman" : "arabic"} ${index - value}`, beside: [beside, ...near.map(textOf)].join(" ").trim(), opensLine,
    }));
  });
}

function onOneLine(a: PdfLine, b: PdfLine): boolean {
  return Math.abs(baselineOf(a) - baselineOf(b)) < 1.5;
}

/** The numbers at the start and at the end of a line, one of which may be the page number. */
function numbersOf(text: string): { value: number; roman: boolean; beside: string; opensLine: boolean }[] {
  if (/^[ivxlc]+$/i.test(text)) return [{ value: fromRoman(text.toLowerCase()), roman: true, beside: "", opensLine: true }];
  // A long running head can touch the number: "396CHAPTER 17".
  const [start, end] = [/^(\d{1,4})(?=\s|$|\p{Lu}{2})/u.exec(text)?.[1], /\s(\d{1,4})$/.exec(text)?.[1]];
  return [
    ...(start === undefined ? [] : [{ value: Number(start), roman: false, beside: text.slice(start.length).trim(), opensLine: true }]),
    ...(end === undefined ? [] : [{ value: Number(end), roman: false, beside: text.slice(0, -end.length).trim(), opensLine: false }]),
  ];
}

function fromRoman(text: string): number {
  const values: Readonly<Record<string, number>> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  return [...text].reduce((sum, c, i) => sum + (values[c]! < (values[text[i + 1] ?? ""] ?? 0) ? -values[c]! : values[c]!), 0);
}
