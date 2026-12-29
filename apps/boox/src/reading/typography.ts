import type { InlineStyle, Piece, Segment } from "@freeloader/reader";
import type { TextStyle } from "react-native";
import { BLACK } from "../ui/theme.ts";

export const TEXT_SIZES = [15, 17, 19, 21, 24, 27, 31, 36] as const;
export const DEFAULT_TEXT_SIZE = 24;

/** The text size one step up or down, or null at the end of the scale. */
export function nextTextSize(size: number, step: 1 | -1): number | null {
  return TEXT_SIZES[TEXT_SIZES.findIndex((s) => s >= size) + step] ?? null;
}

export interface PieceStyle {
  text: TextStyle & { fontSize: number; lineHeight: number };
  spaceBefore: number;
  /** Room on the left; a list marker stands in it. */
  indent: number;
  /** A line down the left side sets quotes and boxes apart. */
  rule: boolean;
}

const SERIF = "serif";
const MONO = "monospace";

/** How a piece is set at a text size. Heights are whole numbers, so lines add up exactly. */
export function pieceStyle(piece: Piece, size: number): PieceStyle {
  const set = (scale: number, leading: number, spaceBefore: number, extra: TextStyle = {}, indent = 0, rule = false): PieceStyle => {
    const fontSize = Math.round(size * scale);
    return {
      text: { color: BLACK, fontFamily: SERIF, includeFontPadding: false, ...extra, fontSize, lineHeight: Math.round(fontSize * leading) },
      spaceBefore: Math.round(size * (piece.startsBlock ? spaceBefore : Math.min(spaceBefore, 0.25))),
      indent: Math.round(size * indent),
      rule,
    };
  };
  const bold = { fontWeight: "bold" } as const;
  switch (piece.role) {
    case "chapterTitle": return set(1.6, 1.25, 0, bold);
    case "heading": return set(piece.level === 1 ? 1.3 : piece.level === 2 ? 1.15 : 1, 1.3, 1.2, bold);
    case "label": return set(0.85, 1.4, 0.9, bold);
    case "paragraph": return set(1, 1.45, 0.65);
    case "bulletList":
    case "numberedList": return set(1, 1.45, 0.65, {}, 1.6 * (piece.depth + 1));
    case "quote":
    case "box": return set(1, 1.45, 0.65, {}, 1, true);
    case "verse": return set(1, 1.45, 0.65, {}, 1.2);
    case "equation": return set(1, 1.45, 0.65, {}, 1.2);
    case "code": return { ...set(0.8, 1.4, 0.8, { fontFamily: MONO }), ...(piece.startsBlock ? {} : { spaceBefore: 0 }) };
    case "picture": return set(1, 1.45, 0.9);
    case "caption": return set(0.85, 1.4, 0.5, { fontStyle: "italic" });
    case "table": return set(0.85, 1.35, 0.8, piece.header ? bold : {});
    case "footnote": return set(0.8, 1.4, 0.6, {}, 1.4);
  }
}

const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** Note numbers use the raised digits of the font: React Native can't lift small text off the line. */
export function displayText({ text, styles }: Segment): string {
  return isRaisedNumber(text, styles) ? [...text].map((digit) => RAISED[Number(digit)]).join("") : text;
}

function isRaisedNumber(text: string, styles: readonly InlineStyle[]): boolean {
  return styles.includes("superscript") && /^[0-9]+$/.test(text);
}

export function inlineStyle({ text, styles }: Segment, base: PieceStyle["text"]): TextStyle {
  const has = (style: InlineStyle) => styles.includes(style);
  return {
    ...(has("strong") && { fontWeight: "bold" }),
    ...(has("emphasis") && { fontStyle: base.fontStyle === "italic" ? "normal" : "italic" }),
    ...(has("code") && { fontFamily: MONO }),
    ...(has("link") && { textDecorationLine: "underline" }),
    ...((has("superscript") || has("subscript")) && !isRaisedNumber(text, styles) && { fontSize: Math.round(base.fontSize * 0.7) }),
  };
}
