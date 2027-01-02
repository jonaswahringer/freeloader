import type { Book } from "@freeloader/core";
import { flowOf, tablesOf } from "./book-flow.ts";
import { scoreHeadings } from "./headings.ts";
import type { Key } from "./key.ts";
import { locateAll, scoreOrder } from "./order.ts";
import { valueOf, type Share } from "./share.ts";
import { scoreTables } from "./tables.ts";

export const PARTS = ["headings", "order", "tables"] as const;
export type Scores = Record<(typeof PARTS)[number], Share>;

export function scoreBook(key: Key, book: Book): Scores {
  const flow = flowOf(book);
  const places = locateAll(key.units, flow.letters);
  return {
    headings: scoreHeadings(key.headings, key.neutral, flow.headings, places),
    order: scoreOrder(key.units, flow, places),
    tables: scoreTables(key.tables, tablesOf(book)),
  };
}

/** Each share over all papers together, and their mean: the score, in percent. */
export function total(papers: readonly Scores[]): { score: number } & Record<(typeof PARTS)[number], Omit<Share, "faults"> & { percent: number }> {
  const sum = (part: (typeof PARTS)[number]) => {
    const all = papers.map((p) => p[part]).reduce((a, b) => ({ expected: a.expected + b.expected, right: a.right + b.right, madeUp: a.madeUp + b.madeUp }), { expected: 0, right: 0, madeUp: 0 });
    return { expected: all.expected, right: all.right, madeUp: all.madeUp, percent: 100 * valueOf(all) };
  };
  const shares = { headings: sum("headings"), order: sum("order"), tables: sum("tables") };
  return { score: PARTS.reduce((n, p) => n + shares[p].percent, 0) / PARTS.length, ...shares };
}
