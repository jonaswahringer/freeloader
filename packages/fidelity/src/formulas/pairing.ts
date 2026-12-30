/**
 * Gives each of `count` rows a column of its own so that all costs together are as small as they
 * can be (the Hungarian method). Returns the column of each row.
 */
export function cheapestPairing(count: number, cost: (row: number, column: number) => number): number[] {
  const rowPrice = new Array<number>(count + 1).fill(0);
  const columnPrice = new Array<number>(count + 1).fill(0);
  // Row and column 0 stand for "none", so the real ones count from 1.
  const rowOf = new Array<number>(count + 1).fill(0);
  for (let row = 1; row <= count; row++) {
    const cheapest = new Array<number>(count + 1).fill(Infinity);
    const from = new Array<number>(count + 1).fill(0);
    const isSeen = new Array<boolean>(count + 1).fill(false);
    rowOf[0] = row;
    let column = 0;
    while (rowOf[column] !== 0) {
      isSeen[column] = true;
      let [step, next] = [Infinity, 0];
      for (let c = 1; c <= count; c++) {
        if (isSeen[c]) continue;
        const price = cost(rowOf[column]! - 1, c - 1) - rowPrice[rowOf[column]!]! - columnPrice[c]!;
        if (price < cheapest[c]!) [cheapest[c], from[c]] = [price, column];
        if (cheapest[c]! < step) [step, next] = [cheapest[c]!, c];
      }
      for (let c = 0; c <= count; c++) {
        if (isSeen[c]) {
          rowPrice[rowOf[c]!] = rowPrice[rowOf[c]!]! + step;
          columnPrice[c] = columnPrice[c]! - step;
        } else cheapest[c] = cheapest[c]! - step;
      }
      column = next;
    }
    while (column !== 0) {
      rowOf[column] = rowOf[from[column]!]!;
      column = from[column]!;
    }
  }
  const columns = new Array<number>(count);
  for (let c = 1; c <= count; c++) columns[rowOf[c]! - 1] = c - 1;
  return columns;
}
