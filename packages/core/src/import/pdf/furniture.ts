import type { PdfLine, PdfPage } from "./engine.ts";

/**
 * Running heads and page numbers, found by where they are: the same baseline in
 * the top or bottom margin of many pages, with text that repeats there once
 * numbers are ignored. Text that repeats anywhere else is content (P-01).
 */
export function findFurniture(pages: readonly PdfPage[]): Set<PdfLine> {
  const found = new Set<PdfLine>();
  if (pages.length < 3) return found;
  const slots = new Map<string, { page: number; line: PdfLine; key: string }[]>();
  pages.forEach((page, p) => {
    for (const line of page.lines) {
      const y = line.runs[0]!.baseline;
      const key = line.runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim().replace(/\d+/g, "#").replace(/^[ivxlc]+$/i, "#");
      // A bare page number is sometimes set close to the text.
      const margin = page.height * (key === "#" ? 0.16 : 0.1);
      if (y > margin && y < page.height - margin) continue;
      const slot = `${y < page.height / 2 ? "top" : "bottom"}${Math.round(y / 2)}`;
      slots.set(slot, [...(slots.get(slot) ?? []), { page: p, line, key }]);
    }
  });
  for (const slot of slots.values()) {
    const onPages = new Set(slot.map((s) => s.page)).size;
    if (onPages < Math.max(3, pages.length * 0.25)) continue;
    const counts = new Map<string, number>();
    for (const s of slot) counts.set(s.key, (counts.get(s.key) ?? 0) + 1);
    const repeated = slot.filter((s) => counts.get(s.key)! > 1).length;
    if (repeated >= slot.length * 0.6) for (const s of slot) found.add(s.line);
  }
  return found;
}
