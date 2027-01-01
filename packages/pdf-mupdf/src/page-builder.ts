import type { Box, PdfGraphic, PdfLine, PdfPage, PdfRun } from "@freeloader/core";

/** Left, top, right, bottom, in MuPDF's page coordinates. */
export type Rect = readonly [number, number, number, number];

export interface FontInfo {
  name: string;
  bold: boolean;
  italic: boolean;
  mono: boolean;
}

/** `x0` and `x1` are the outer edges of the character's box, `y` is its baseline. */
export interface Char {
  text: string;
  x0: number;
  x1: number;
  y: number;
  size: number;
  font: FontInfo;
}

/**
 * Turns what MuPDF's structured text reports, in the order it reports it, into a
 * page of the engine port. It doesn't know how MuPDF is reached: mupdf.js and the
 * Mac app's native module both feed it, so both give the same page.
 */
export class PageBuilder {
  readonly #bounds: Rect;
  readonly #lines: PdfLine[] = [];
  readonly #graphics: PdfGraphic[] = [];
  #line: { box: Box; runs: Run[] } | null = null;

  constructor(bounds: Rect) {
    this.#bounds = bounds;
  }

  image(rect: Rect): void {
    this.#graphics.push({ box: this.#box(rect), kind: "image" });
  }

  vector(rect: Rect, stroked: boolean): void {
    this.#graphics.push({ box: this.#box(rect), kind: stroked ? "stroke" : "fill" });
  }

  beginLine(rect: Rect, directionX: number, directionY: number): void {
    // Turned text is a chart axis or a watermark, never part of the text.
    this.#line = Math.abs(directionY) < 0.01 && directionX > 0 ? { box: this.#box(rect), runs: [] } : null;
  }

  char(char: Char): void {
    if (!this.#line) return;
    const [left, top] = this.#bounds;
    const { text, size, font } = char;
    const x0 = char.x0 - left;
    const x1 = char.x1 - left;
    const baseline = char.y - top;
    const style = { size: Math.round(size * 10) / 10, bold: isBold(font), italic: isItalic(font), mono: isMono(font), ...(isSmallCapitals(font) ? { smallCapitals: true as const } : {}) };
    const { runs } = this.#line;
    const last = runs[runs.length - 1];
    const sameStyle = last?.size === style.size && last.bold === style.bold && last.italic === style.italic && last.mono === style.mono && last.smallCapitals === style.smallCapitals;
    if (last && sameStyle && Math.abs(last.baseline - baseline) < 0.3 && (x0 > last.x1 - size / 4 || /\p{M}/u.test(text))) {
      last.text += text;
      for (let i = 0; i < text.length; i++) last.starts.push(x0);
      last.x1 = Math.max(last.x1, x1);
    } else {
      runs.push({ text, starts: Array.from({ length: text.length }, () => x0), x0, x1, baseline, ...style });
    }
  }

  endLine(): void {
    if (this.#line?.runs.some((r) => r.text.trim())) this.#lines.push(this.#line);
    this.#line = null;
  }

  page(): PdfPage {
    const [left, top, right, bottom] = this.#bounds;
    return { width: right - left, height: bottom - top, lines: this.#lines, graphics: this.#graphics };
  }

  #box([x0, y0, x1, y1]: Rect): Box {
    const [left, top] = this.#bounds;
    return { x0: x0 - left, y0: y0 - top, x1: x1 - left, y1: y1 - top };
  }
}

/** Many fonts don't set the flags for their style either. TeX's own have short names such as CMBX10 and SFTI1000. */
const isBold = (font: FontInfo) => font.bold || /bold|-medi(?:ital)?$/i.test(font.name) || /^(?:[A-Z]{6}\+)?(?:cm|sf|ec|lm)(?:b|ss?bx)(?!sy)/i.test(font.name);
const isItalic = (font: FontInfo) => font.italic || /ital(?:ic)?$|oblique/i.test(font.name) || /^(?:[A-Z]{6}\+)?(?:cm|sf|ec|lm)(?:bx)?(?:ti|sl|ssi|itt)(?!y)/i.test(font.name);

const isSmallCapitals = (font: FontInfo) => /^(?:[A-Z]{6}\+)?(?:cm|sf|ec|lm)(?:b?x?)(?:csc|cc)|small-?cap|-sc$/i.test(font.name);

/** Many fixed-pitch fonts don't set the flag that says so, but nearly all have a telling name. */
function isMono(font: FontInfo): boolean {
  return font.mono || /mono|courier|consol|menlo|typewriter|cmtt|sourcecode|firacode/i.test(font.name);
}

type Run = { -readonly [K in keyof PdfRun]: K extends "starts" ? number[] : PdfRun[K] };
