/** What one of the three parts of the score is made of. */
export interface Share {
  /** Written down in the key, so leaving something out costs as much as getting it wrong. */
  expected: number;
  right: number;
  /** In the book, but not in the paper. */
  madeUp: number;
  faults: string[];
}

export const valueOf = ({ expected, right, madeUp }: Omit<Share, "faults">): number => (expected + madeUp === 0 ? 1 : right / (expected + madeUp));
