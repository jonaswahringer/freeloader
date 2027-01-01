import type { KeyCell, KeyTable } from "./key.ts";
import type { Share } from "./share.ts";

/**
 * Each table in the source is worth one point, shared out among its cells. A cell is
 * right when its text stands in its own row and column. A book's cells that are in no
 * place of the source count as well, so a table can't be padded.
 */
export function scoreTables(expected: readonly KeyTable[], actual: readonly string[][][]): Share {
  const share: Share = { expected: expected.length, right: 0, madeUp: 0, faults: [] };
  const pairs = expected.flatMap((key, e) => actual.map((table, a) => ({ e, a, ...compareTable(key, table) }))).filter((p) => p.value > 0).sort((x, y) => y.value - x.value);
  const [doneKeys, doneTables] = [new Map<number, (typeof pairs)[number]>(), new Set<number>()];
  for (const pair of pairs) {
    if (doneKeys.has(pair.e) || doneTables.has(pair.a)) continue;
    doneKeys.set(pair.e, pair);
    doneTables.add(pair.a);
    share.right += pair.value;
  }
  expected.forEach((key, e) => {
    const pair = doneKeys.get(e);
    const name = `table ${e + 1} (${key.rows.length} rows) "${key.rows[0]!.map((c) => c.text).join(" | ").slice(0, 60)}"`;
    if (!pair) share.faults.push(`missing: ${name}`);
    else if (pair.value < 1) share.faults.push(`${(pair.value * 100).toFixed(0)} % of ${name}: ${pair.fault}`);
  });
  actual.forEach((table, a) => {
    if (doneTables.has(a)) return;
    share.madeUp++;
    share.faults.push(`made up: ${table.length} rows, "${table[0]?.join(" | ").slice(0, 80)}"`);
  });
  return share;
}

function compareTable(key: KeyTable, table: readonly string[][]): { value: number; fault: string } {
  const given = table.map((row) => row.map(plain));
  const columnsGiven = Math.max(0, ...given.map((r) => r.length));
  const columnsKey = Math.max(...key.rows.flatMap((r) => r.map((c) => c.column + (c.columns ?? 1))));
  // Rows first by what they say, then columns by the rows, then rows again by cells in their columns.
  let rows = pairUp(key.rows.length, given.length, (r, g) => {
    const left = [...given[g]!];
    return key.rows[r]!.filter((c) => { const at = left.findIndex((t) => t !== "" && agrees(c, t)); if (at >= 0) left.splice(at, 1); return at >= 0; }).length;
  });
  let columns = new Map<number, number>();
  for (let pass = 0; pass < 2; pass++) {
    columns = pairUp(columnsKey, columnsGiven, (c, d) => [...rows].filter(([r, g]) => key.rows[r]!.some((k) => k.column === c && k.text !== "" && (given[g]![d] ?? "") !== "" && agrees(k, given[g]![d]!))).length);
    rows = pairUp(key.rows.length, given.length, (r, g) => key.rows[r]!.filter((k) => stands(k, [given[g]!], columns)).length);
  }
  const known = key.rows.flatMap((row, r) => row.filter((c) => !c.unknown && plain(c.text) !== "").map((cell) => ({ cell, r })));
  const wrong: string[] = [];
  let right = 0;
  for (const { cell, r } of known) {
    const spanned = Array.from({ length: cell.rows ?? 1 }, (_, n) => rows.get(r + n)).flatMap((g) => (g === undefined ? [] : [given[g]!]));
    if (stands(cell, spanned, columns)) right++;
    else wrong.push(cell.text);
  }
  const unknown = key.rows.flat().filter((c) => c.unknown).length;
  const printed = Math.max(0, given.flat().filter((t) => t !== "").length - unknown);
  const value = known.length === 0 ? 0 : right / Math.max(known.length, printed);
  return { value, fault: `${table.length} rows read, ${right} of ${known.length} cells right, ${printed} read; wrong: ${wrong.slice(0, 4).join(", ").slice(0, 80)}` };
}

/** Whether a cell stands in one of these rows, in a column it covers. */
function stands(cell: KeyCell, rows: readonly (readonly string[])[], columns: ReadonlyMap<number, number>): boolean {
  if (cell.text === "") return false;
  const covered = Array.from({ length: cell.columns ?? 1 }, (_, n) => columns.get(cell.column + n)).filter((d) => d !== undefined);
  // A cell across several columns can come out between two of them.
  const [from, to] = [Math.min(...covered), Math.max(...covered)];
  return rows.some((row) => row.some((text, d) => text !== "" && d >= from && d <= to && agrees(cell, text)));
}

function agrees(cell: KeyCell, text: string): boolean {
  const wanted = plain(cell.text);
  return wanted === text || (cell.math === true && sorted(wanted) === sorted(text));
}

const sorted = (text: string) => [...text.replace(/[^\p{L}\p{N}]/gu, "")].sort().join("");

/** Letters, figures and the signs that change what a number says. */
function plain(text: string): string {
  const signs = text.normalize("NFKD").toLowerCase().replace(/[\u2010-\u2015\u2212]/g, "-").replace(/ϵ/g, "ε").replace(/[ϕ]/g, "φ").replace(/µ/g, "μ").replace(/[^\p{L}\p{N}.\-+<>=%±]/gu, "");
  return signs.replace(/^[.]+$/, "") || (/\S/.test(text) ? "sign" : "");
}

/** Pairs two rows of things in order, so that the sum of what the pairs are worth is largest. */
function pairUp(count: number, others: number, value: (i: number, j: number) => number): Map<number, number> {
  const width = others + 1;
  const values = Array.from({ length: count }, (_, i) => Array.from({ length: others }, (_, j) => value(i, j)));
  const best = new Float64Array((count + 1) * width);
  for (let i = count - 1; i >= 0; i--) for (let j = others - 1; j >= 0; j--) {
    const pair = values[i]![j]!;
    best[i * width + j] = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!, pair > 0 ? pair + best[(i + 1) * width + j + 1]! : 0);
  }
  const out = new Map<number, number>();
  for (let i = 0, j = 0; i < count && j < others; ) {
    const pair = values[i]![j]!;
    if (pair > 0 && best[i * width + j] === pair + best[(i + 1) * width + j + 1]!) out.set(i++, j++);
    else if (best[i * width + j] === best[(i + 1) * width + j]!) i++;
    else j++;
  }
  return out;
}
