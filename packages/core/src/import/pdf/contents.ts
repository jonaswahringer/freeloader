import type { Column, Row } from "./layout.ts";
import { readNumber } from "./section-numbers.ts";

/** The dots that lead from a title to its page number in a table of contents. */
export const LEADER = /(?:[·.…]\s*){5,}/;
/** A title, dots and a page. Dots alone also stand for what a table or a formula leaves out. */
const DOTTED = new RegExp(`\\p{L}{2}.*?${LEADER.source}(?:\\d{1,4}|[ivxl]{1,6})\\s*$`, "u");

/** The rows of a table of contents. Dots lead to the pages, or numbered titles stand on pages that go up. */
export function findContents({ rows, right }: Column): Row[] {
  const dotted = rows.filter((row) => DOTTED.test(row.text));
  // Beside lines with dots, chapters have a number at the edge but no dots.
  const edges = dotted.length > 2 ? dotted.map((row) => row.x1) : [];
  const beside = rows.filter((row) => pageOf(row) !== undefined && edges.some((x) => Math.abs(row.x1 - x) < 2));
  return [...dotted, ...beside, ...undotted(rows, right)];
}

/** The number in the last cell of a row, which can be that of a page. */
export function pageOf(row: Row): number | undefined {
  const last = row.cells[row.cells.length - 1]!.text.trim();
  return row.cells.length > 1 && /^\d{1,4}$/.test(last) ? Number(last) : undefined;
}

/** Titles one below the other, each with its page at the edge. Between two of them there is room for a long title's first line. */
function undotted(rows: readonly Row[], right: number): Row[] {
  const runs: { row: Row; at: number; page: number }[][] = [];
  rows.forEach((row, at) => {
    const page = pageOf(row);
    // A number, a title and a page: with more cells it is a row of a table.
    if (page === undefined || row.cells.length > 3 || right - row.x1 > row.size || !/\p{L}{3}/u.test(row.text)) return;
    const last = runs.at(-1)?.at(-1);
    if (last && at - last.at < 3 && page >= last.page) runs.at(-1)!.push({ row, at, page });
    else runs.push([{ row, at, page }]);
  });
  const isList = (titles: readonly Row[]) => titles.length > 2 && titles.filter((row) => readNumber(row.text)).length * 2 >= titles.length;
  return runs.map((run) => run.map(({ row }) => row)).filter(isList).flat();
}
