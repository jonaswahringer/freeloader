import type { Box } from "../engine.ts";
import { plainLetter } from "./alphabets.ts";
import { ACCENTS, AMS_A, AMS_B, BRACKET_PIECES, BRACKETS, CHARACTERS, COMMANDS, LARGE, MATHABX, MATHABX_LARGE, OPERATORS } from "./names.ts";
import { cover, heightOf, middleY, type Face, type Node, type Placed } from "./node.ts";
import type { PrintedFormula, Sign } from "./printed.ts";
import { ROOT_LINE, symbolCharacter } from "./symbol.ts";

/** A formula's ink with every sign known, in em. */
export interface Ink {
  readonly nodes: Node[];
  /** Lines that lie, such as those of fractions. */
  readonly rules: Box[];
  /** Lines that stand, between the columns of a table. */
  readonly bars: Box[];
}

/** Thicker than this, a shape is a drawing. */
const LINE = 0.15;

/** Names each sign, or gives undefined when there is one nobody can name or see, or a drawing. */
export function readSigns({ signs, shapes, box: { x0: left, y0: top } }: PrintedFormula): Ink | undefined {
  // Brackets, sums and roots come in sizes of their own, so the letters say how large the type is.
  const letters = signs.filter((s) => !isLarge(s) && !isStretched(characterOf(s) ?? ""));
  const type = Math.max(...(letters.length > 0 ? letters : signs).map((s) => s.size));
  // Unless all letters are in indices: then a sum is much larger than they are.
  const large = Math.max(0, ...signs.filter(isLarge).map((s) => s.size));
  const em = large > 1.3 * type ? large : type;
  const scale = (b: Box): Box => ({ x0: (b.x0 - left) / em, y0: (b.y0 - top) / em, x1: (b.x1 - left) / em, y1: (b.y1 - top) / em });

  const nodes: Node[] = [], lines: Box[] = shapes.map(scale);
  const pieces: (Placed & { char: string })[] = [];
  for (const sign of signs) {
    const printed = characterOf(sign);
    if (printed === undefined || sign.size === 0) return undefined;
    const { letter: char, face } = plainLetter(printed) ?? { letter: printed, face: faceOf(sign.font) };
    const placed = { box: scale(sign.box), y: (sign.baseline - top) / em, size: isLarge(sign) ? lineSize(sign.size / em) : Math.min(1, sign.size / em) };
    if (char === ROOT_LINE) lines.push(placed.box);
    else if (BRACKET_PIECES[char] || BRACKETS[char]?.side === "either") pieces.push({ ...placed, char });
    else nodes.push(...spell(char, placed).map(([letter, place]) => toNode(letter, place, face)));
  }
  const rules: Box[] = [], bars: Box[] = [];
  for (const shape of lines) {
    const [width, height] = [shape.x1 - shape.x0, shape.y1 - shape.y0];
    if (Math.min(width, height) > LINE) return undefined;
    (width > height ? rules : bars).push(shape);
  }
  return { nodes: [...nodes, ...joinBrackets(pieces)], rules: joinRules(rules), bars };
}

const isLarge = ({ font, name }: Sign): boolean => /EX|mathx/i.test(font) || SIZED.test(name ?? "");

/** Without a font of large signs, these are taken from larger type. */
const isStretched = (char: string): boolean => char === "√" || char === ROOT_LINE || BRACKETS[char] !== undefined || BRACKET_PIECES[char] !== undefined || OPERATORS[char] !== undefined;

/** A font of large signs often comes in one size for all sizes of text. */
const lineSize = (size: number): number => (size > 0.75 ? 1 : size);

/** The end of a name that only says how large the sign is. */
const SIZED = /(?:display|text|bigg?|Bigg?|big\d|\.\w+)$/;

const amsSign = (name: string, font: string): string | undefined => (font.startsWith("MSAM") ? AMS_A[name] : font.startsWith("MSBM") ? AMS_B[name] : undefined);

function characterOf({ name, text, font }: Sign): string | undefined {
  if (name !== undefined) {
    if (font.startsWith("TeX-mathx")) return MATHABX_LARGE[name];
    if (/^TeX-math[ab]/.test(font)) return MATHABX[name];
    const known = amsSign(name, font) ?? CHARACTERS[name] ?? CHARACTERS[name.replace(SIZED, "")];
    if (known !== undefined) return /(?:display|text)$/.test(name) ? (LARGE[known] ?? known) : known;
    // A math font can give its letters any code, but not any name.
    if (/^[A-Za-z]$/.test(name)) return name;
  }
  if (/^[\uE000-\uF8FFφϕ]$/.test(text)) return symbolCharacter(text, font);
  return text !== "" && !/[\uFFFD\uE000-\uF8FF\0-\x1F]/.test(text) ? text : undefined;
}

export function faceOf(font: string): Face {
  if (/^(?:RSFS|rsfs|EUSM|EUSB)/.test(font)) return "script";
  if (/^(?:CMSY|CMBSY|LMMathSymbols|txsy|pxsy|MTSY|NewTXSY)/.test(font)) return "calligraphic";
  if (/^(?:MSBM|BBOLD|DSROM|BBM|DSSS|tx[sm]yb|LMMathBB)|blackboard|doublestruck/i.test(font)) return "blackboard";
  if (/^EUF|fraktur/i.test(font)) return "fraktur";
  if (/^(?:CMTT|LMMono|SFTT)|mono|courier/i.test(font)) return "mono";
  if (/^(?:CMTI|SFTI|LMRoman\d+-Italic)/.test(font)) return "text italic";
  const isBold = /^(?:CMBX|CMB\d|CMMIB|SFBX|SFBI|txbmi)|bold|medi|-bd|MIB/i.test(font);
  const isItalic = /^(?:CMMI|CMTI|CMBXTI|CMSL|CMBXSL|CMU|LMMathItalic|SFTI|SFSL|SFBI)|ital|obl|slant|math?mi|mmi|^(?:r?tx|r?px|zpl)?mi[ab]?\d*$|MI\d*$/i.test(font);
  if (isBold) return isItalic ? "bold italic" : "bold";
  if (/^(?:CMSS|LMSans|SFSS)|helvet|sans/i.test(font)) return "sans";
  return isItalic ? "italic" : "upright";
}

/** The letters of a ligature, such as "ﬃ", share its box. */
function spell(char: string, placed: Placed): [string, Placed][] {
  if (!/^[ﬀ-ﬄ]$/.test(char)) return [[char, placed]];
  const letters = [...char.normalize("NFKD")];
  const { x0, x1 } = placed.box;
  const at = (i: number) => x0 + ((x1 - x0) * i) / letters.length;
  return letters.map((letter, i) => [letter, { ...placed, box: { ...placed.box, x0: at(i), x1: at(i + 1) } }]);
}

const PIECES = new Set(["\u0338", "\ue010", "\ue011", "\ue012", "√", "│", "┌", "⏞", "⏟"]);

function toNode(char: string, placed: Placed, face: Face): Node {
  if (PIECES.has(char) || ACCENTS[char]) return { ...placed, kind: "piece", piece: char };
  if (OPERATORS[char]) {
    // Large signs hang below their baseline, and their middle is where a minus would be.
    const y = middleY(placed) + 0.25 * placed.size;
    return { ...placed, y, kind: "operator", latex: OPERATORS[char] };
  }
  const bracket = BRACKETS[char];
  if (bracket) return { ...onLine(placed), kind: "bracket", ...bracket };
  const latex = COMMANDS[char] ?? char;
  if (char === "-") return { ...placed, kind: "sign", latex, face };
  // The prime of a text font is raised already, that of a math font is a small sign on a raised line.
  if (/^[′']$/.test(char) && placed.y - placed.box.y1 > 0.3 * placed.size) return { ...placed, y: placed.box.y1, size: 0.7 * placed.size, kind: "sign", latex: "\\prime" };
  // Fonts often have the Greek letter as the sign for a difference.
  if (/^[\p{L}∆]$/u.test(char) || /^[0-9]$/.test(char)) return { ...placed, kind: "sign", latex, face };
  return { ...placed, kind: "sign", latex };
}

/** A tall bracket hangs below its baseline too, and so does any other from a font of large signs. */
function onLine(placed: Placed): Placed {
  return heightOf(placed) > 1.15 * placed.size || middleY(placed) > placed.y ? { ...placed, y: middleY(placed) + 0.25 * placed.size } : placed;
}

/** Tall brackets are put together from pieces that touch, and tall bars from short ones. */
function joinBrackets(pieces: readonly (Placed & { char: string })[]): Node[] {
  const columns: (Placed & { char: string })[][] = [];
  for (const piece of [...pieces].sort((a, b) => a.box.y0 - b.box.y0)) {
    const column = columns.find((c) => {
      const last = c.at(-1)!;
      const [a, b] = [familyOf(last.char), familyOf(piece.char)];
      const near = a === b && BRACKETS[a]?.side === "either" ? 0.05 : 0.35;
      return (a === b || a === "" || b === "") && Math.abs(last.box.x0 + last.box.x1 - piece.box.x0 - piece.box.x1) / 2 < near && piece.box.y0 < last.box.y1 + 0.12;
    });
    if (column) column.push(piece);
    else columns.push([piece]);
  }
  return columns.map((column) => {
    const box = cover(column.map((p) => p.box));
    const ends = column.map((p) => BRACKET_PIECES[p.char]?.end);
    const family = column.map((p) => familyOf(p.char)).find((f) => f !== "") ?? "{";
    // A bracket without its upper hook rounds down, one without its lower hook rounds up.
    const isWhole = !BRACKET_PIECES[column[0]!.char] || !/[[\]]/.test(family) || (ends.includes("top") && ends.includes("bottom"));
    const char = isWhole ? family : ends.includes("top") ? (family === "[" ? "⌈" : "⌉") : family === "[" ? "⌊" : "⌋";
    return { ...onLine({ box, y: column[0]!.y, size: column[0]!.size }), kind: "bracket", ...BRACKETS[char]! };
  });
}

const familyOf = (char: string): string => BRACKET_PIECES[char]?.of ?? char;

/** A line can be drawn in several strokes. */
function joinRules(rules: readonly Box[]): Box[] {
  const out: Box[] = [];
  for (const rule of [...rules].sort((a, b) => a.x0 - b.x0)) {
    const i = out.findIndex((o) => Math.abs(o.y0 - rule.y0) < 0.03 && rule.x0 < o.x1 + 0.02);
    if (i < 0) out.push(rule);
    else out[i] = cover([out[i]!, rule]);
  }
  return out;
}
