import type { Row } from "./layout.ts";

/** The number a line is counted with, and where its text begins. Nothing but the number stands at an empty line. */
interface Counted { value: number; textAt?: number }

/** The small number before a line. It is as low as the line, unlike the mark of a note, and stands apart from it. */
export function lineNumber({ cells, size, baseline }: Row): Counted | undefined {
  const [number, next] = cells.flatMap((cell) => cell.runs).filter((run) => run.text.trim());
  if (!number || !/^\d{1,3}\s*$/.test(number.text) || Math.abs(number.baseline - baseline) > size * 0.1) return undefined;
  const end = number.starts[number.text.trim().length - 1]! + number.size * 0.5;
  const textAt = next?.starts[next.text.search(/\S/)];
  if (!next || textAt === undefined) return { value: Number(number.text) };
  return number.size < next.size * 0.8 && textAt - end > size * 0.3 ? { value: Number(number.text), textAt } : undefined;
}

/** Whether counted rows are those of a table: the row above them has a name over the numbers, and one over what stands beside them. */
export function isBelowNames(rows: readonly Row[], first: Row): boolean {
  const above = rows[rows.indexOf(first) - 1];
  const [number, text] = first.cells;
  const [overNumber, overText] = above?.cells ?? [];
  if (!number || !text || !overNumber || !overText || !/[\p{L}#]/u.test(overNumber.text) || !/\p{L}/u.test(overText.text)) return false;
  return overNumber.box.x0 < number.box.x1 && overNumber.box.x1 > number.box.x0 && Math.abs(overText.box.x0 - text.box.x0) < 1;
}

/** Most lines of a manuscript or a record are counted for its readers. The numbers are no part of the text that runs on beside them. */
export function withoutLineNumbers(rows: readonly Row[], cut: (row: Row, x: number) => Row): Row[] {
  const numbers = new Map(rows.map((row) => [row, lineNumber(row)]));
  const taken = new Map<Row, Counted>();
  let run: Row[] = [];
  const close = () => {
    if (run.length >= FEWEST && isRunningText(run) && !isBelowNames(rows, run[0]!)) for (const row of run) taken.set(row, numbers.get(row)!);
    run = [];
  };
  for (const row of rows) {
    const number = numbers.get(row);
    if (!number) continue;
    if (run.length > 0 && number.value !== numbers.get(run.at(-1)!)!.value + 1) close();
    run.push(row);
  }
  close();
  return rows.flatMap((row) => {
    const number = taken.get(row);
    return !number ? row : number.textAt === undefined ? [] : cut(row, number.textAt);
  });
}

/** Notes, entries and steps are counted as well, but seldom as many of them look like running text. */
const FEWEST = 8;

/**
 * Phrases that begin below each other, of which most reach the edge at the right and many go on from
 * the line above. In some a sentence ends and the next one begins, as in no list, poem or code.
 */
export function isRunningText(rows: readonly Row[]): boolean {
  const lines = rows.map((row) => ({ row, x0: lineNumber(row)?.textAt ?? row.x0, text: textOf(row) })).filter(({ text }) => /\p{L}/u.test(text));
  const right = Math.max(...lines.map(({ row }) => row.x1));
  const isMore = (share: number, test: (line: (typeof lines)[number]) => boolean) => lines.filter(test).length > lines.length * share;
  return lines.length * 2 > rows.length
    && lines.some(({ x0 }) => isMore(0.7, (line) => Math.abs(line.x0 - x0) < 1))
    && isMore(0.6, ({ row, text }) => (text.match(/\p{L}{2,}/gu)?.length ?? 0) > 4 && right - row.x1 < row.size * 6)
    && isMore(0.4, ({ text }) => /^\p{Ll}/u.test(text))
    && lines.some(({ text }) => /\p{Ll}[.?!]["”’)]?\s+["“‘(]?\p{Lu}/u.test(text));
}

/** What stands beside the number. Nothing where it is code or the cells of a table. */
function textOf({ cells, text }: Row): string {
  const runs = cells.flatMap((cell) => cell.runs).filter((run) => /\p{L}/u.test(run.text));
  return cells.length > 2 || runs.every((run) => run.mono) ? "" : text.replace(/^\s*\d{1,3}\s+/, "").trim();
}
