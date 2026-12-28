/**
 * What the PDF importer needs from a PDF engine. An adapter per platform
 * implements it: mupdf.js on the computer, native MuPDF in the Boox and Mac apps.
 * All decisions about structure are made in the core, so an adapter only
 * reports what is on the page.
 *
 * Coordinates are in points with the origin at the top left of the page.
 */
export interface PdfEngine {
  /** What `contentHash` gives for the file, when the engine is quicker at it than JavaScript. */
  contentHash?(bytes: Uint8Array): Promise<string>;
  /** Throws an `ImportError` with code `password` or `unreadable` when it can't open the file. */
  open(bytes: Uint8Array): Promise<PdfDocument>;
}

export interface PdfDocument {
  readonly pageCount: number;
  readonly title?: string | undefined;
  readonly author?: string | undefined;
  /** 0-based. Pages are read once and in order, so the adapter may free each one. */
  page(index: number): Promise<PdfPage>;
  /**
   * The same page as it is drawn, as SVG with its text as outlines. Figures and
   * formulas are cut out of it. Asked for after all pages were read, and only
   * for pages that have some.
   */
  drawing(index: number): Promise<string>;
  /**
   * What the fonts call the letters of a page, in any order. Only formulas are read with this.
   * An adapter that can't tell leaves it out, and formulas are then pictures and nothing else.
   */
  signs?(index: number): Promise<readonly PdfSign[]>;
  close(): void;
}

/** A letter as its font knows it, at the point on the baseline it is set at. */
export interface PdfSign {
  readonly x: number;
  readonly baseline: number;
  /** The character, as far as the engine knows it. Two letters can be set at one point, such as the parts of "≠". */
  readonly text: string;
  /** Without the prefix of a font that was cut down to the letters used. */
  readonly font: string;
  /** Such as "alpha" or "parenleftbigg". See `glyphNames`. */
  readonly name?: string | undefined;
}

export interface PdfPage {
  readonly width: number;
  readonly height: number;
  /** Horizontal lines of text, in the order the file draws them. */
  readonly lines: readonly PdfLine[];
  /** Pictures and drawn shapes, in the order the file draws them. */
  readonly graphics: readonly PdfGraphic[];
}

export interface PdfLine {
  readonly box: Box;
  /** Left to right, with the spaces between words as characters. */
  readonly runs: readonly PdfRun[];
}

/**
 * Consecutive characters of a line that share style, size (to 0.1 pt) and
 * baseline (to 0.3 pt). A run also ends where the pen jumps back by more than a
 * quarter of the size, which is how two table cells that touch are told apart;
 * combining marks don't count. Soft hyphens (U+00AD) stay in the text.
 */
export interface PdfRun {
  readonly text: string;
  /** Left edge of each UTF-16 unit of `text`. */
  readonly starts: readonly number[];
  readonly x0: number;
  readonly x1: number;
  readonly baseline: number;
  readonly size: number;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly mono: boolean;
}

export interface PdfGraphic {
  readonly box: Box;
  readonly kind: "image" | "stroke" | "fill";
}

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}
