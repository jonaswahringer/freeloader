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

/** The number around which the most weight lies: those less than `near` apart count as one, as the sizes of one font do that are rounded in their own way. */
export function mostCommonNear<T>(items: readonly T[], value: (item: T) => number, near: number, weight: (item: T) => number = () => 1): number | undefined {
  const counts = new Map<number, number>();
  for (const item of items) counts.set(value(item), (counts.get(value(item)) ?? 0) + weight(item));
  const sums = [...counts].map(([v, own]) => ({ v, own, all: [...counts].reduce((sum, [other, n]) => (Math.abs(other - v) < near ? sum + n : sum), 0) }));
  return sums.sort((a, b) => b.all - a.all || b.own - a.own)[0]?.v;
}
