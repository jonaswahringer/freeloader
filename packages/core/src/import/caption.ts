import type { DraftBlock } from "../format/draft.ts";
import { slice, trim, type RichText } from "../format/rich-text.ts";
import type { Picture } from "../format/schema.ts";

const CAPTION = /^((?:figure|fig\.?|table|listing|plate|example|exhibit|chart|diagram|map)\s+(?:(?:[A-Z][.\-–]?)?\d+(?:[.\-–]\d+)*[a-z]?|[IVXLC]+))(?=[\s.:–—-]|$)[.:]?\s*(?:[-–—]\s+)?/i;

/** The kind of thing a caption names, or undefined when the text doesn't open with a numbered label. */
export function captionType(text: string): "figure" | "table" | "listing" | undefined {
  const word = CAPTION.exec(text)?.[1]?.split(/\s/)[0]!.toLowerCase();
  if (word === undefined) return undefined;
  return word === "table" || word === "listing" ? word : "figure";
}

/**
 * Whether a line in the size of the text is a caption: "Figure 2.1: A map". A
 * sentence can begin with "Figure 2.1 shows" as well.
 */
export function opensCaption(text: string): boolean {
  return /^(?:figure|fig\.?|plate|chart|diagram|map)\s+[A-Z]?[.\-–]?\d+(?:[.\-–]\d+)*[a-z]?[.:]\s/i.test(text);
}

/** The same for what stands beside a table: "Table 2: Results", "Table 2 – Results". */
export function opensTableCaption(text: string): boolean {
  return /^table\s+(?:[A-Z]?[.\-–]?\d+(?:[.\-–]\d+)*[a-z]?|[IVXLC]+)(?:[.:]|\s+[-–—])\s/i.test(text);
}

/** Whether a line has nothing but the label, and the caption itself stands below. */
export function isCaptionLabel(text: string): boolean {
  return CAPTION.exec(text)?.[0].trim() === text.trim();
}

/** Splits "Figure 2.1. A map" into its label "Figure 2.1" and the text "A map". */
export function splitCaptionLabel(content: RichText): { label?: string; content: RichText } {
  const match = CAPTION.exec(content.text);
  if (!match || match[0].length === content.text.length) return { content };
  return { label: match[1]!.replace(/\s+/g, " "), content: trim(slice(content, match[0].length)) };
}

export function captionBlock(text: RichText, picture?: Picture): DraftBlock {
  const { label, content } = splitCaptionLabel(text);
  return { kind: "caption", label, items: [{ content }], picture };
}
