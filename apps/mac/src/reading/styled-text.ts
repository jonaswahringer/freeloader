import type { Book } from "@freeloader/core";
import { segments, type Piece, type Segment } from "@freeloader/reader";

export type Pictures = NonNullable<Book["pictures"]>;

export type FontDesign = "serif" | "system" | "mono";

export interface StyledRun {
  text: string;
  size: number;
  font: FontDesign;
  color: "text" | "secondary";
  bold?: true;
  italic?: true;
  /** How far the letters stand above the line; negative is below. */
  raised?: number;
  link?: string;
}

/** In points at this text size. The view shrinks one that is wider than its column. */
export interface StyledPicture {
  id: string;
  width: number;
  height: number;
  description: string;
  /** Drawn in the colour of the text. Any other picture gets a white background. */
  ink?: true;
}

export interface StyledParagraph {
  marker?: string;
  runs: readonly StyledRun[];
  spaceBefore: number;
  lineHeight: number;
  indent: number;
  /** Table rows: where each column after the first starts, in points. */
  columns?: readonly number[];
  /** Stands in for the text. */
  picture?: StyledPicture;
  /** The number of a formula, set at the right edge of the column. */
  number?: string;
}

export const TEXT_SIZES = { smallest: 11, standard: 17, largest: 32 } as const;

/** The column's width in ChapterTextView.swift, which table columns share. */
const COLUMN_WIDTH = 680;

interface Setting {
  scale: number;
  leading: number;
  /** In multiples of the text size, like `indent`. */
  spaceBefore: number;
  indent?: number;
  font?: FontDesign;
  bold?: boolean;
  italic?: boolean;
  secondary?: boolean;
}

function setting(piece: Piece): Setting {
  switch (piece.role) {
    case "chapterTitle": return { scale: 1.8, leading: 1.2, spaceBefore: 0, bold: true };
    case "heading": return { scale: piece.level === 1 ? 1.35 : piece.level === 2 ? 1.15 : 1, leading: 1.3, spaceBefore: 1.4, bold: true };
    case "label": return { scale: 0.85, leading: 1.4, spaceBefore: 0.9, bold: true };
    case "paragraph": return { scale: 1, leading: 1.5, spaceBefore: 0.75 };
    case "bulletList":
    case "numberedList": return { scale: 1, leading: 1.5, spaceBefore: 0.75, indent: 1.6 * (piece.depth + 1) };
    case "quote":
    case "box": return { scale: 1, leading: 1.5, spaceBefore: 0.75, indent: 1.4, secondary: true };
    case "verse":
    case "equation": return { scale: 1, leading: 1.5, spaceBefore: 0.75, indent: 1.4 };
    case "code": return { scale: 0.8, leading: 1.45, spaceBefore: 0.9, indent: 0.8, font: "mono" };
    case "picture": return { scale: 1, leading: 1.5, spaceBefore: 1 };
    case "caption": return { scale: 0.85, leading: 1.4, spaceBefore: 0.5, italic: true, secondary: true };
    case "table": return { scale: 0.85, leading: 1.4, spaceBefore: 0.8, font: "system", bold: piece.header ?? false };
    case "footnote": return { scale: 0.8, leading: 1.4, spaceBefore: 0.6, indent: 1.6, secondary: true };
  }
}

/** One paragraph per piece, in the same order, so that an index means the same in both. */
export function styledParagraphs(pieces: readonly Piece[], textSize: number, pictures: Pictures = {}): StyledParagraph[] {
  return pieces.map((piece) => {
    const { scale, leading, spaceBefore, indent = 0, font = "serif", bold = false, italic = false, secondary = false } = setting(piece);
    const size = round(textSize * scale);
    const base: StyledRun = {
      text: "", size, font, color: secondary ? "secondary" : "text",
      ...(bold && { bold }), ...(italic && { italic }),
    };
    return {
      ...(piece.marker !== undefined && indent > 0 && { marker: piece.marker }),
      runs: runsOf(piece, base),
      spaceBefore: round(textSize * (piece.startsBlock ? spaceBefore : tightSpace(piece))),
      lineHeight: Math.round(size * leading),
      indent: round(textSize * indent),
      ...(piece.cells && { columns: piece.cells.slice(1).map((_, i) => Math.round(((i + 1) * COLUMN_WIDTH) / piece.cells!.length)) }),
      ...(piece.picture && { picture: styledPicture(piece.picture, pictures, textSize) }),
      ...(piece.number !== undefined && { number: piece.number }),
    };
  });
}

function styledPicture({ id, description }: NonNullable<Piece["picture"]>, pictures: Pictures, textSize: number): StyledPicture {
  const { width, height, ink } = pictures[id]!;
  return { id, description, width: round(width * textSize), height: round(height * textSize), ...(ink && { ink }) };
}

/** Between two pieces of one block. Code lines touch. */
function tightSpace({ role }: Piece): number {
  return role === "code" ? 0 : 0.25;
}

function runsOf(piece: Piece, base: StyledRun): StyledRun[] {
  let offset = 0;
  const runs = segments(piece, 0, piece.text.length).map((segment) => {
    const run = { ...styledRun(segment, base), ...linkAt(piece, offset) };
    offset += segment.text.length;
    return run;
  });
  // An empty line still takes up its height.
  return runs.length > 0 ? runs : [base];
}

/** A book can come from anyone, and other addresses open files and apps on this Mac. */
const OPENS_SAFELY = /^(?:https?|mailto):/i;

function linkAt(piece: Piece, offset: number): { link?: string } {
  const span = piece.spans.find((s) => s.type === "link" && s.start <= offset && s.end > offset);
  return span?.type === "link" && span.href !== undefined && OPENS_SAFELY.test(span.href) ? { link: span.href } : {};
}

function styledRun({ text, styles }: Segment, base: StyledRun): StyledRun {
  const has = (style: Segment["styles"][number]) => styles.includes(style);
  const small = has("superscript") || has("subscript");
  // An italic word in an italic caption stands upright.
  const { italic: baseItalic, ...rest } = base;
  return {
    ...rest,
    text,
    ...((baseItalic ?? false) !== has("emphasis") && { italic: true as const }),
    ...(has("strong") && { bold: true as const }),
    ...(has("code") && { font: "mono" as const, size: round(base.size * 0.88) }),
    ...(small && { size: round(base.size * 0.7), raised: round(base.size * (has("superscript") ? 0.33 : -0.15)) }),
  };
}

const round = (value: number): number => Math.round(value * 10) / 10;
