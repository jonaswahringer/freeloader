import { slice, trim, type RichText } from "../format/rich-text.ts";

const CAPTION = /^((?:figure|fig\.|table|listing|plate|example|exhibit|chart|diagram|map)\s+(?:\d+(?:[.\-–]\d+)*[a-z]?|[IVXLC]+))(?=[\s.:–—-]|$)[.:]?\s*(?:[-–—]\s+)?/i;

/** Splits "Figure 2.1. A map" into its label "Figure 2.1" and the text "A map". */
export function splitCaptionLabel(content: RichText): { label?: string; content: RichText } {
  const match = CAPTION.exec(content.text);
  if (!match || match[0].length === content.text.length) return { content };
  return { label: match[1]!.replace(/\s+/g, " "), content: trim(slice(content, match[0].length)) };
}
