import type { Box } from "../engine.ts";

/** A formula as it stands on the page: what is printed where, and nothing about what it means. */
export interface PrintedFormula {
  readonly page: number;
  /** Whether the page has ink right at it that wasn't taken for a part of it, or a fraction has only one half. Then signs may be missing, and its LaTeX can be right for less than what is printed. */
  readonly isUnsure?: boolean;
  readonly box: Box;
  readonly signs: readonly Sign[];
  /** All that isn't a letter. Fraction lines are flat ones. */
  readonly shapes: readonly Box[];
}

export interface Sign {
  /** The edges of the ink. */
  readonly box: Box;
  /** The point on the baseline it is set at. Large signs of TeX hang below that point. */
  readonly x: number;
  readonly baseline: number;
  readonly size: number;
  /** The character, or U+FFFD when the file doesn't say. */
  readonly text: string;
  readonly font: string;
  /** What the font calls it. */
  readonly name?: string | undefined;
}
