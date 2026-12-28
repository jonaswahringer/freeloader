import { concat, EMPTY, mark, plain, type RichText } from "../../format/rich-text.ts";
import type { PdfRun } from "./engine.ts";

/** A stretch of text in one style, on the way from printed lines to a paragraph. */
export interface Piece {
  text: string;
  strong: boolean;
  emphasis: boolean;
  code: boolean;
  /** Set above or below the line. */
  script?: "superscript" | "subscript" | undefined;
  /** The footnote this raised number points to. */
  note?: string | undefined;
  size: number;
}

export interface Dominant {
  size: number;
  baseline: number;
}

const SOFT_HYPHEN = "\u00AD";
/** Marks a hyphen that exists only because the line was broken there. */
const SOFT_BREAK = "\u0001";

/** Turns the runs of a line into styled text without typesetting characters. */
export function piecesOf(runs: readonly PdfRun[], main: Dominant): Piece[] {
  const pieces = runs.map((run): Piece => {
    const small = run.size < main.size * 0.85;
    const shift = main.baseline - run.baseline;
    return {
      text: cleanText(run.text),
      strong: run.bold, emphasis: run.italic, code: run.mono,
      script: small && shift > main.size * 0.08 ? "superscript" : small && shift < -main.size * 0.08 ? "subscript" : undefined,
      size: run.size,
    };
  });
  const last = pieces[pieces.length - 1];
  if (last) last.text = last.text.replace(/\u00AD-?\s*$/, SOFT_BREAK);
  for (const p of pieces) p.text = p.text.replaceAll(SOFT_HYPHEN, "");
  return pieces;
}

function cleanText(text: string): string {
  // Letterspacing is typeset as a thin space after every letter.
  const thin = text.match(/\S\u2009(?=\S|\s)/gu)?.length ?? 0;
  const letterspaced = thin > 1 && thin * 3 >= [...text].filter((c) => c.trim()).length;
  return (letterspaced ? text.replaceAll("\u2009", "") : text).replace(/[\u2000-\u200A\u00A0\u202F\t]/g, " ").replace(/\u200B/g, "");
}

/**
 * Decides what a hyphen at a line end means, from the book's own words. No
 * dictionary is involved, so every device gives the same answer.
 */
export class Hyphenation {
  readonly #marksSoftBreaks: boolean;
  readonly #words = new Set<string>();

  constructor(lines: Iterable<string>) {
    let soft = false;
    for (const line of lines) {
      if (line.includes(SOFT_HYPHEN)) soft = true;
      const text = line.replaceAll(SOFT_HYPHEN, "");
      // The last word of a line may be half a word.
      for (const word of text.replace(/[\p{L}\p{N}]+-\s*$/u, "").match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? []) this.#words.add(word.toLowerCase());
    }
    this.#marksSoftBreaks = soft;
  }

  /** What goes between two lines, and whether the first one loses its hyphen. */
  join(before: string, after: string): { drop: boolean; glue: string } {
    if (before.endsWith(SOFT_BREAK)) return { drop: true, glue: "" };
    if (/—$|\S\/$/.test(before)) return { drop: false, glue: "" };
    const head = /([\p{L}\p{N}]+)-$/u.exec(before)?.[1];
    if (head === undefined) return { drop: false, glue: " " };
    const tail = /^[\p{L}\p{N}]+/u.exec(after)?.[0];
    if (tail === undefined) return { drop: false, glue: " " };
    const keep = { drop: false, glue: "" };
    // The PDF says which hyphens are breaks, so this one is a real hyphen. A
    // name such as "Anglo-Saxon" keeps its hyphen in any PDF.
    if (this.#marksSoftBreaks || !/^\p{Ll}/u.test(tail) || /\p{N}$/u.test(head)) return keep;
    const [h, t] = [head.toLowerCase(), tail.toLowerCase()];
    if (this.#words.has(h + t)) return { drop: true, glue: "" };
    if (this.#words.has(`${h}-${t}`)) return keep;
    return this.#words.has(h) && this.#words.has(t) ? keep : { drop: true, glue: "" };
  }
}

/** Joins the lines of one paragraph. */
export function joinLines(lines: readonly (readonly Piece[])[], hyphenation: Hyphenation): Piece[] {
  const out: Piece[] = [];
  for (const line of lines) {
    const next = trimPieces(line);
    if (next.length === 0) continue;
    const last = out[out.length - 1];
    if (last) {
      const { drop, glue } = hyphenation.join(out.slice(-3).map((p) => p.text).join(""), next.map((p) => p.text).join(""));
      if (drop) last.text = last.text.replace(/[\u0001-]$/, "");
      if (glue) out.push({ ...PLAIN, text: glue, size: last.size });
    }
    out.push(...next.map((p) => ({ ...p })));
  }
  const last = out[out.length - 1];
  if (last) last.text = last.text.replace(SOFT_BREAK, "-");
  return out;
}

const PLAIN: Omit<Piece, "size"> = { text: "", strong: false, emphasis: false, code: false };

export function trimPieces(pieces: readonly Piece[]): Piece[] {
  const out = pieces.map((p) => ({ ...p }));
  while (out[0] && !out[0].text.trim()) out.shift();
  while (out.length > 0 && !out[out.length - 1]!.text.trim()) out.pop();
  if (out[0]) out[0].text = out[0].text.trimStart();
  const last = out[out.length - 1];
  if (last) last.text = last.text.trimEnd();
  return out;
}

export function pieceText(pieces: readonly Piece[]): string {
  return pieces.map((p) => p.text).join("").replaceAll(SOFT_BREAK, "-");
}

export interface RichOptions {
  /** Drop a style that covers everything: a block's own look is not emphasis. */
  dropWhole?: boolean;
  keepSpaces?: boolean;
}

export function toRichText(source: readonly Piece[], options: RichOptions = {}): RichText {
  const pieces = options.keepSpaces ? source.map((p) => ({ ...p })) : splitSpaces(trimPieces(source));
  const words = pieces.filter((p) => p.text.trim());
  for (const style of ["strong", "emphasis"] as const) {
    const whole = options.dropWhole && words.some((p) => p[style]) && words.every((p) => p[style] || p.code);
    // A space belongs to a style only when the words on both sides do.
    pieces.forEach((p, i) => {
      if (whole) p[style] = false;
      else if (!p.text.trim()) p[style] = (pieces[i - 1]?.[style] ?? false) && (pieces[i + 1]?.[style] ?? false);
    });
  }
  pieces.forEach((p, i) => {
    if (!p.text.trim()) p.code = (pieces[i - 1]?.code ?? false) && (pieces[i + 1]?.code ?? false);
  });
  const out = pieces.map((p) => {
    let rich = plain(p.text);
    if (p.note) return mark(rich, { type: "noteRef", label: p.note });
    if (p.script) rich = mark(rich, { type: p.script });
    if (p.code) rich = mark(rich, { type: "code" });
    if (p.emphasis) rich = mark(rich, { type: "emphasis" });
    if (p.strong) rich = mark(rich, { type: "strong" });
    return rich;
  });
  return out.length > 0 ? concat(...out) : EMPTY;
}

/** Puts the spaces at the edges of a piece into pieces of their own, and collapses them. */
function splitSpaces(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    for (const text of p.text.match(/^\s+|\s+$|\S(?:.*\S)?/gsu) ?? []) {
      const isSpace = !text.trim();
      if (isSpace && out.length > 0 && !out[out.length - 1]!.text.trim()) continue;
      out.push(isSpace ? { ...p, text: " ", script: undefined, note: undefined } : { ...p, text: text.replace(/\s+/g, " ") });
    }
  }
  return out;
}
