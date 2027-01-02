import type { BlockKind, Picture } from "../../format/schema.ts";
import type { Piece } from "./text.ts";
import type { Row } from "./layout.ts";

/** One line of styled text, still separate so that a hyphen at its end can be judged. */
export type TextLine = Piece[];

export interface Entry {
  marker?: string | undefined;
  lines: TextLine[];
  /** Lists: how deep the entry is nested. Missing at the outer level. */
  depth?: number;
  /** Table rows: the text of each cell. */
  cells?: TextLine[][];
  /** Lines of code: where the line starts, from the column's left edge, and how wide a character is. */
  printed?: { x: number; advance: number };
}

/**
 * What a run of rows turned out to be. Elements still belong to one column;
 * stitching joins those a page break cut in two.
 */
export interface Element {
  kind: BlockKind | "heading" | "contents";
  page: number;
  column: number;
  entries: Entry[];
  label?: TextLine[] | undefined;
  language?: string | undefined;
  /** Headings with a number, or that look like one: 1 is the outermost. */
  level?: number | undefined;
  headerRows?: number;
  /** Captions and equations: the figure or formula as it is printed. */
  picture?: Picture | undefined;
  /** First and last printed row, to decide whether text runs on. */
  first: Row;
  last: Row;
  /** Distance of the first row, and of the text of the last entry, from the column's left edge. */
  indent: number;
  textIndent: number;
  /** Continues the entry before it for certain, such as a hanging line at the top of a column. */
  continues?: boolean;
  /** A list whose last item ran on into this column, where more items may follow. */
  resumed?: boolean;
  /** Starts with a first-line indent. */
  opens?: boolean;
  /** The edges of its column. */
  left: number;
  right: number;
}
