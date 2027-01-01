/**
 * The answer key of one paper, made from its authors' LaTeX. A number stands for
 * something whose letters the key doesn't know, such as a formula or a citation,
 * and says how many letters it may take up in print.
 */
export type Words = (string | number)[];

export interface KeyHeading {
  level: number;
  title: Words;
  /** The unit it stands before, as an index into the units. */
  before: number;
}

export interface KeyUnit {
  /** A stretch of running text between two breaks: a paragraph, an entry of a list, or the text between two displayed formulas. */
  words: Words;
  /**
   * What follows before the next unit. `hard`: a new paragraph. `soft`: a displayed formula
   * or the like, which may but need not part them. `cut`: what comes next is not known.
   */
  after: "hard" | "soft" | "cut";
  /** Letters that are printed between this unit and the next, such as a heading. */
  between: number;
}

export interface KeyCell {
  /** Starting column, counted from 0, and how many columns and rows it spans. */
  column: number;
  text: string;
  columns?: number;
  rows?: number;
  /** Partly a formula: its signs can come out in another order. */
  math?: true;
  /** Holds something the key can't read, so any text in its place will do. */
  unknown?: true;
}

export interface KeyTable { rows: KeyCell[][] }

export interface Key {
  paper: string;
  /** Printed in large type, or as headings of their own, though they are no sections. */
  neutral: Words[];
  headings: KeyHeading[];
  units: KeyUnit[];
  tables: KeyTable[];
}
