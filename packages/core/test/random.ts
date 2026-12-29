/** Random numbers that are the same on every run, so that a failure can be repeated from its seed. */
export function random(seed: number) {
  let state = seed >>> 0;
  const next = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const int = (below: number) => Math.floor(next() * below);
  return {
    int,
    pick: <T>(list: readonly T[]): T => list[int(list.length)]!,
    times: <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i)),
  };
}
export type Random = ReturnType<typeof random>;
