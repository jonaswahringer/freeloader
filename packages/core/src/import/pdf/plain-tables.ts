import type { Row } from "./layout.ts";
import { readGrid } from "./table-grid.ts";
import type { Table } from "./tables.ts";

/** What stands next to a table says that it is one. */
export interface Neighbours {
  /** Whether a row can be part of a table. */
  isFree: (row: Row) => boolean;
  /** Whether a row ends the caption of a table, which stands above it. */
  endsCaption: (row: Row) => boolean;
  /** Whether a row begins one, which stands below it. */
  opensCaption: (row: Row) => boolean;
}

/** Tables with no line drawn in them: rows of cells right below their caption, or right above it. */
export function findPlainTables(rows: readonly Row[], { isFree, endsCaption, opensCaption }: Neighbours): Table[] {
  return runsOf(rows, isFree).flatMap((run) => {
    const [above, below] = [rows[rows.indexOf(run[0]!) - 1], rows[rows.indexOf(run[run.length - 1]!) + 1]];
    const isBelowCaption = above !== undefined && endsCaption(above) && isNear(above, run[0]!);
    const isAboveCaption = below !== undefined && opensCaption(below) && isNear(run[run.length - 1]!, below);
    // A caption can stand as close as the next row.
    return (isBelowCaption || isAboveCaption) && isWhole(run, isBelowCaption ? undefined : above, isAboveCaption ? undefined : below) ? readRows(run) ?? [] : [];
  });
}

/** Nothing stands as close above and below as the rows do to each other, or they are a piece of a formula or a paragraph. */
function isWhole(run: readonly Row[], above: Row | undefined, below: Row | undefined): boolean {
  const steps = run.slice(1).map((row, i) => row.baseline - run[i]!.baseline);
  const isApart = (a: Row, b: Row) => b.baseline - a.baseline > Math.min(...steps) * 1.1;
  return (!above || isApart(above, run[0]!)) && (!below || isApart(run[run.length - 1]!, below));
}

/** How far a caption can be from its table, as a multiple of the size of the letters. */
const isNear = (a: Row, b: Row) => b.baseline - a.baseline < Math.max(a.size, b.size) * 4;

/** Rows of cells below each other, no further apart than lines of a table are. */
function runsOf(rows: readonly Row[], isFree: (row: Row) => boolean): Row[][] {
  const runs: Row[][] = [];
  let last: Row | undefined;
  for (const row of rows) {
    const isCells = isFree(row) && row.cells.length > 1;
    if (isCells && last && row.baseline - last.baseline < row.size * 2.2) runs[runs.length - 1]!.push(row);
    else if (isCells) runs.push([row]);
    last = isCells ? row : undefined;
  }
  return runs.filter((run) => run.length > 1);
}

const NO_LINES = { inHeader: () => false, inBody: () => false };

function readRows(printed: readonly Row[]): Table | undefined {
  // Parts of a formula stand closer to each other than rows do.
  if (printed.some((row, i) => i > 0 && row.baseline - printed[i - 1]!.baseline < row.size)) return undefined;
  const hasNames = printed.length > 2 && printed[0]!.cells.slice(1).every((cell) => /\p{L}/u.test(cell.text));
  const grid = readGrid(hasNames ? [printed.slice(0, 1), printed.slice(1)] : [printed], [], NO_LINES);
  if (!grid || grid.rows.length < 2) return undefined;
  const filled = grid.rows.flat().filter((cell) => cell.length > 0).length;
  return filled > grid.rows.length * grid.columns * 0.5 ? { ...grid, printed } : undefined;
}
