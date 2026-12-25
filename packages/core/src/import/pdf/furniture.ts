import type { PdfLine, PdfPage } from "./engine.ts";
import { mostCommon } from "./statistics.ts";

/** Running heads and page numbers: what is printed on a page but isn't part of the text. */
export function findFurniture(pages: readonly PdfPage[]): Set<PdfLine> {
  return pages.length < 3 ? new Set() : new Set([...repeatedLines(pages), ...numberedLines(pages)]);
}

const textOf = (line: PdfLine) => line.runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim();
const baselineOf = (line: PdfLine) => line.runs[0]!.baseline;

/**
 * Found by where they are: the same baseline in the top or bottom margin of many
 * pages, with text that repeats there once numbers are ignored. Text that repeats
 * anywhere else is content (P-01).
 */
function repeatedLines(pages: readonly PdfPage[]): PdfLine[] {
  const slots = new Map<string, { page: number; line: PdfLine; key: string }[]>();
  pages.forEach((page, p) => {
    for (const line of page.lines) {
      const y = baselineOf(line);
      const key = textOf(line).replace(/\d+/g, "#").replace(/^[ivxlc]+$/i, "#");
      // A bare page number is sometimes set close to the text.
      const margin = page.height * (key === "#" ? 0.16 : 0.1);
      if (y > margin && y < page.height - margin) continue;
      const slot = `${y < page.height / 2 ? "top" : "bottom"}${Math.round(y / 2)}`;
      slots.set(slot, [...(slots.get(slot) ?? []), { page: p, line, key }]);
    }
  });
  return [...slots.values()].flatMap((slot) => {
    const onPages = new Set(slot.map((s) => s.page)).size;
    if (onPages < Math.max(3, pages.length * 0.25)) return [];
    const counts = new Map<string, number>();
    for (const s of slot) counts.set(s.key, (counts.get(s.key) ?? 0) + 1);
    const repeated = slot.filter((s) => counts.get(s.key)! > 1).length;
    return repeated >= slot.length * 0.6 ? slot.map((s) => s.line) : [];
  });
}

/**
 * Found by counting: the first or last printed line of a page holds a number that
 * goes up by one from page to page. That number is the page number wherever it
 * stands, and what is printed beside it is the running head, even if every
 * chapter or section has another one.
 */
function numberedLines(pages: readonly PdfPage[]): PdfLine[] {
  const bodySize = mostCommon(pages.flatMap((p) => p.lines).flatMap((l) => l.runs), (r) => r.size, (r) => r.text.trim().length) ?? 10;
  const found: { line: PdfLine; page: PdfPage; series: string }[] = [];
  pages.forEach((page, p) => {
    const baselines = page.lines.map(baselineOf);
    const [first, last] = [Math.min(...baselines), Math.max(...baselines)];
    for (const line of page.lines) {
      const y = baselineOf(line);
      const atEdge = (y < first + 1.5 && y < page.height * 0.16) || (y > last - 1.5 && y > page.height * 0.84);
      // "Chapter 7" at the top of the seventh page is a title.
      if (!atEdge || line.runs[0]!.size > bodySize + 0.5) continue;
      for (const number of pageNumbers(textOf(line))) found.push({ line, page, series: `${number.roman ? "roman" : "arabic"} ${p - number.value}` });
    }
  });
  const counts = new Map<string, number>();
  for (const { series } of found) counts.set(series, (counts.get(series) ?? 0) + 1);
  // Books start over after the front matter, or leave plates out, so there can be several series.
  // Roman numbers are only used for a few pages, and hardly ever by chance.
  const enough = (series: string) => counts.get(series)! >= (series.startsWith("roman") ? 3 : Math.max(3, pages.length * 0.03));
  return found.filter((f) => enough(f.series)).flatMap(({ line, page }) => page.lines.filter((l) => Math.abs(baselineOf(l) - baselineOf(line)) < 1.5));
}

/** The numbers at the start and at the end of a line, one of which may be the page number. */
function pageNumbers(text: string): { value: number; roman: boolean }[] {
  if (/^[ivxlc]+$/i.test(text)) return [{ value: fromRoman(text.toLowerCase()), roman: true }];
  // A long running head can touch the number: "396CHAPTER 17".
  return [/^(\d{1,4})(?=\s|$|\p{Lu}{2})/u.exec(text)?.[1], /\s(\d{1,4})$/.exec(text)?.[1]].flatMap((n) => (n === undefined ? [] : [{ value: Number(n), roman: false }]));
}

function fromRoman(text: string): number {
  const values: Readonly<Record<string, number>> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  return [...text].reduce((sum, c, i) => sum + (values[c]! < (values[text[i + 1] ?? ""] ?? 0) ? -values[c]! : values[c]!), 0);
}
