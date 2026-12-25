/** The value that carries the most weight; the first of equals. */
export function mostCommon<T, V>(items: readonly T[], value: (item: T) => V, weight: (item: T) => number = () => 1): V | undefined {
  const counts = new Map<V, number>();
  let best: V | undefined;
  for (const item of items) {
    const v = value(item);
    const n = (counts.get(v) ?? 0) + weight(item);
    counts.set(v, n);
    if (best === undefined || n > counts.get(best)!) best = v;
  }
  return best;
}
