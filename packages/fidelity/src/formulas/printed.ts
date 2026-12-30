import type { Box, PrintedFormula, Sign as PrintedSign } from "@freeloader/core";
import { assemble, BAR_OF_ARROW, BIG_OPERATOR, cover, DELIMITER, HOOK_LEFT, HOOK_RIGHT, isPiece, middleX, middleY, plainStyle, spell, styleOfCode, withRaisedPrime, type Sign, type Style } from "./sign.ts";
import { privateCharacter, ROOT_LINE } from "./symbol.ts";

/** What the judge knows of the page. The signs' lengths are in em of the formula. */
export interface Printed {
  readonly signs: readonly Sign[];
  readonly rules: readonly Box[];
  readonly bars: readonly Box[];
  /** Why the ink can't be compared: a sign nobody can name, or a drawing. */
  readonly unknown?: string;
}

/** What the fonts of TeX call the signs of mathematics. The engine can't tell their characters. */
const NAMES: Record<string, string> = {
  parenleft: "(", parenright: ")", bracketleft: "[", bracketright: "]", braceleft: "{", braceright: "}", angbracketleft: "⟨", angbracketright: "⟩",
  floorleft: "⌊", floorright: "⌋", ceilingleft: "⌈", ceilingright: "⌉", slash: "/", backslash: "\\", vextendsingle: "|", vextenddouble: "‖", arrowvertex: "|", arrowdblvertex: "‖",
  parenlefttp: "⎛", parenleftex: "⎜", parenleftbt: "⎝", parenrighttp: "⎞", parenrightex: "⎟", parenrightbt: "⎠",
  bracketlefttp: "⎡", bracketleftex: "⎢", bracketleftbt: "⎣", bracketrighttp: "⎤", bracketrightex: "⎥", bracketrightbt: "⎦",
  bracelefttp: "⎧", braceleftmid: "⎨", braceleftbt: "⎩", bracerighttp: "⎫", bracerightmid: "⎬", bracerightbt: "⎭", braceex: "⎪",
  radical: "√", radicalbt: "⎷", radicalvertex: "\ue001", radicaltp: "\ue000",
  summation: "∑", product: "∏", coproduct: "∐", integral: "∫", contintegral: "∮", union: "∪", intersection: "∩", unionmulti: "⊎", unionsq: "⊔", intersectionsq: "⊓",
  logicaland: "∧", logicalor: "∨", circledot: "⊙", circleplus: "⊕", circlemultiply: "⊗",
  hatwide: "^", hatwider: "^", hatwidest: "^", tildewide: "~", tildewider: "~", tildewidest: "~",
  negationslash: "\u0338", mapsto: BAR_OF_ARROW, arrowhookleft: HOOK_LEFT, arrowhookright: HOOK_RIGHT, vector: "⃗", macron: "¯", tie: "\u0361", dotlessj: "ȷ", dotlessi: "ı",
  similarequal: "≃", similar: "∼", equal: "=", star: "⋆", lscript: "ℓ", weierstrass: "℘", owner: "∋", latticetop: "⊤", perpendicular: "⊥",
  element: "∈", emptyset: "∅", nabla: "∇", prime: "'", asteriskmath: "*", minus: "-", periodcentered: "·", bar: "|", bardbl: "‖",
  lessmuch: "≪", greatermuch: "≫", precedes: "≺", follows: "≻", precedesequal: "⪯", followsequal: "⪰", reflexsubset: "⊆", reflexsuperset: "⊇", propersubset: "⊂", propersuperset: "⊃",
  circleminus: "⊖", circledivide: "⊘", circlecopyrt: "◯", openbullet: "∘", bullet: "∙", equivasymptotic: "≍", diamondmath: "⋄", squaresolid: "■", square: "□", lozenge: "◊",
  arrownortheast: "↗", arrownorthwest: "↖", arrowsoutheast: "↘", arrowsouthwest: "↙", arrowbothv: "↕", harpoonrightup: "⇀", harpoonleftup: "↼", harpoonrightdown: "⇁", harpoonleftdown: "↽",
  turnstileleft: "⊢", turnstileright: "⊣", wreathproduct: "≀", check: "ˇ", breve: "˘", ring: "˚", dotaccent: "˙", dieresis: "¨", hatwidestwo: "^",
  lessorequalslant: "⩽", greaterorequalslant: "⩾", defines: "≜", equalorfollows: "≽", equalorprecedes: "≼", lessorsimilar: "≲", greaterorsimilar: "≳", hslash: "ℏ", planckover2pi1: "ℏ",
};

/** The same names stand for the large signs when they end in "text" or "display". */
const LARGE: Record<string, string> = { "∪": "⋃", "∩": "⋂", "⊎": "⨄", "⊔": "⨆", "∧": "⋀", "∨": "⋁", "⊙": "⨀", "⊕": "⨁", "⊗": "⨂" };

/** Letters with two forms, as the math fonts of TeX name them. */
const VARIANTS: Record<string, string> = { epsilon1: "ϵ", epsilon: "ε", theta: "θ", theta1: "ϑ", rho: "ρ", rho1: "ϱ", sigma: "σ", sigma1: "ς", phi: "ϕ", phi1: "φ", pi: "π", pi1: "ϖ", kappa1: "ϰ" };

/** The fonts of mathabx have Latin names for signs that aren't Latin. */
const MATHABX: Record<string, string> = {
  p: "(", q: ")", r: "[", s: "]", quotedblleft: "=", grave: "+", acute: "-", circumflex: "×", dieresis: "·", quoteleft: "⊕", one: "'", P: "∈",
};

const MATHABX_LARGE: Record<string, string> = { ydieresis: "∑", Abreve: "~", r: "~" };

const TIPS = /^bracehtip(down|up)(left|right)$/;

export function readPrinted(formula: PrintedFormula): Printed {
  const em = sizeOf(formula.signs);
  const origin = { x: formula.box.x0, y: formula.box.y0 };
  const scale = ({ x0, y0, x1, y1 }: Box): Box => ({ x0: (x0 - origin.x) / em, y0: (y0 - origin.y) / em, x1: (x1 - origin.x) / em, y1: (y1 - origin.y) / em });

  let unknown: string | undefined;
  const signs: Sign[] = [];
  const tips: { box: Box; tip: string }[] = [];
  const lines: Box[] = formula.shapes.map(scale);
  for (const sign of formula.signs) {
    const box = scale(sign.box);
    const tip = TIPS.exec(sign.name ?? "");
    if (tip) { tips.push({ box, tip: `${tip[1]} ${tip[2]}` }); continue; }
    const char = charOf(sign);
    if (char === undefined) { unknown ??= `nobody knows the sign ${sign.name ?? sign.text} of ${sign.font}`; continue; }
    if (char === ROOT_LINE) { lines.push(box); continue; }
    const chars = spell(char);
    // A bracket or a sum taken from larger type stands in the line like any other.
    const size = isLarge(sign) ? sign.size / em : Math.min(1, sign.size / em);
    const width = (box.x1 - box.x0) / chars.length;
    chars.forEach((c, i) => signs.push({
      char: c, style: plainStyle(c, styleOf(sign, char)), x: (sign.x - origin.x) / em + width * i, y: (sign.baseline - origin.y) / em, size,
      box: chars.length > 1 ? { ...box, x0: box.x0 + width * i, x1: box.x0 + width * (i + 1) } : box, ...(chars.length > 1 ? { isPart: true } : {}),
    }));
  }
  let rules: Box[] = [];
  const bars: Box[] = [];
  for (const box of lines) {
    const [width, height] = [box.x1 - box.x0, box.y1 - box.y0];
    if (Math.min(width, height) > 0.15) unknown ??= "a drawing";
    else (width > height ? rules : bars).push(box);
  }
  for (const brace of bracesOf(tips)) {
    signs.push(brace);
    rules = rules.filter((r) => !(r.y0 > brace.box.y0 - 0.1 && r.y1 < brace.box.y1 + 0.1 && r.x0 > brace.box.x0 - 0.1 && r.x1 < brace.box.x1 + 0.1));
  }
  return { signs: joinHandmade(assemble(signs).map(withRaisedPrime)), rules: joined(rules), bars, ...(unknown === undefined ? {} : { unknown }) };
}

/** How far above its baseline the middle of a line of signs is, in em. */
const AXIS = 0.25;

/**
 * How large the type of a formula is. Brackets and sums come in sizes of their own, so the letters
 * say it. But when none of them stands in line with a larger sign, they may all be its indices.
 */
function sizeOf(signs: readonly PrintedSign[]): number {
  const largest = (list: readonly PrintedSign[]) => Math.max(...(list.length > 0 ? list : signs).map((s) => s.size));
  const plain = signs.filter((s) => !isLarge(s));
  const letters = plain.filter((s) => !isStretched(charOf(s) ?? ""));
  const em = largest(letters);
  const larger = plain.filter((s) => s.size > em);
  const isInLine = (letter: PrintedSign) => larger.some(({ box }) => Math.abs((box.y0 + box.y1) / 2 - (letter.baseline - AXIS * em)) < 0.2 * em);
  const isSure = larger.length === 0 || larger.some((s) => HAS_NO_INDEX.test(charOf(s) ?? "")) || letters.some((s) => s.size > 0.85 * em && isInLine(s));
  return isSure ? em : largest(plain);
}

/** A root and the pieces of tall brackets always have letters of the line inside. */
const HAS_NO_INDEX = /^[√‾⎛⎜⎝⎞⎟⎠⎡⎢⎣⎤⎥⎦⎧⎨⎩⎪⎫⎬⎭]$/u;

function isLarge({ font, name }: PrintedSign): boolean {
  return /EX|ex\d*$/.test(font) || /(?:display|text|big+|Big+|tp|bt|ex|mid|vertex)$/.test(name ?? "");
}

/** Fonts without large signs lend them from larger type. */
function isStretched(char: string): boolean {
  return char === ROOT_LINE || BIG_OPERATOR.test(char) || DELIMITER.test(char) || isPiece(char);
}

function charOf({ name, text, font }: PrintedSign): string | undefined {
  if (/^TeX-math[abx]/.test(font)) return (font.startsWith("TeX-mathx") ? MATHABX_LARGE : MATHABX)[name ?? ""];
  if (name !== undefined) {
    if (isTexMath(font) && VARIANTS[name]) return VARIANTS[name];
    const base = name.replace(/(?:display|text|bigg?|Bigg?|big\d|v\d|\.\w+)$/, "");
    const known = NAMES[name] ?? NAMES[base];
    if (known !== undefined && (!/^[\p{L}\p{N}]/u.test(text) || text.length === 0)) return /(?:display|text)$/.test(name) ? (LARGE[known] ?? known) : known;
    if (/^[A-Za-z]$/.test(name)) return name;
  }
  if (/^[\uE000-\uF8FF]$/u.test(text)) return privateCharacter(text, font);
  // Without private codes, the engine gives the two by the names of Adobe's old table.
  if (/^[φϕ]$/.test(text) && /^symbol/i.test(font)) return text === "φ" ? "ϕ" : "φ";
  return text !== "" && !/[\uFFFD\uE000-\uF8FF\u0000-\u001F]/u.test(text) ? text : undefined;
}

function isTexMath(font: string): boolean {
  return /^(?:CMMI|CMMIB|LMMath|LMMathItalic|MSBM|EUEX|[a-z]?(?:rtx|r?px|ntx)?mi)/.test(font);
}

/** A letter of a mathematical alphabet says its style itself, whatever its font is called. */
function styleOf({ font }: PrintedSign, char: string): Style {
  return styleOfCode(char.codePointAt(0)!) ?? styleOfFont(font);
}

function styleOfFont(font: string): Style {
  if (/^(?:CMSY|CMBSY|LMMathSymbols|EUSM|EUSB|RSFS|txsy|pxsy|rsfs|MTSY|NewTXSY)|[Ss]cript/.test(font)) return "script";
  if (/^(?:MSBM|BBOLD|bbold|DSROM|dsrom|BBM|bbm|DSSS|tx[sm]yb|LMMathBB)|[Bb]lackboard|doublestruck/.test(font)) return "blackboard";
  if (/^(?:EUF|euf)|[Ff]raktur/.test(font)) return "fraktur";
  const isMono = /^(?:CMTT|LMMono|SFTT)|[Mm]ono|Courier|cmtt/.test(font);
  if (isMono) return "mono";
  const isBold = /^(?:CMBX|CMB\d|CMMIB|LMMathItalic\d+-Bold|LMRoman\d+-Bold|SFBX|SFBI)|[Bb]old|Medi|-Bd|bx[a-z]*\d*$|^txbmi|MIB/.test(font);
  const isItalic = /^(?:CMMI|CMTI|CMBXTI|CMSL|CMBXSL|CMU|LMMathItalic|SFTI|SFSL|SFBI|TeXGyre\w+-\w*Italic)|Ital|Obl|Slant|[Mm]athMI|MMI|^(?:r?tx|r?px|zpl)?mi\d*$|MI\d*$|mi[ab]?\d*$/.test(font);
  if (isBold) return isItalic ? "bold italic" : "bold";
  if (/^(?:CMSS|LMSans|SFSS)|Helvet|[Ss]ans|NimbusSan/.test(font)) return "sans";
  return isItalic ? "italic" : "upright";
}

/** The tips of a brace that lies: four for each, and lines between them that belong to it. */
function bracesOf(tips: readonly { box: Box; tip: string }[]): Sign[] {
  const left = [...tips].sort((a, b) => a.box.x0 - b.box.x0);
  const braces: Sign[] = [];
  while (left.length > 0) {
    const first = left[0]!;
    const own = left.filter((t) => Math.abs(t.box.y0 + t.box.y1 - first.box.y0 - first.box.y1) < 1).slice(0, 4);
    for (const tip of own) left.splice(left.indexOf(tip), 1);
    const box = own.map((t) => t.box).reduce(cover);
    braces.push({ char: first.tip === "down left" ? "⏞" : "⏟", style: "", x: box.x0, y: box.y1, size: 1, box });
  }
  return braces;
}

/** Signs that papers build from two others: plain TeX draws "ℏ" as an h with a line through it, and "≳" was a sign over a tilde before there was a font with it. */
function joinHandmade(signs: readonly Sign[]): Sign[] {
  let list = [...signs];
  const join = (a: Sign, b: Sign, char: string, y: number) => { list = [...list.filter((s) => s !== a && s !== b), { ...b, char, style: "", y, box: cover(a.box, b.box) }]; };
  const isCentred = (a: Sign, b: Sign) => Math.abs(middleX(a) - middleX(b)) < 0.15 * b.size && Math.abs(a.size - b.size) < 0.05;
  for (const line of signs.filter((s) => s.char === "¯")) {
    const h = list.find((s) => s.char === "h" && s.style === "italic" && isCentred(line, s) && line.box.y0 > s.box.y0 && line.box.y1 < middleY(s));
    if (h) join(line, h, "ℏ", h.y);
  }
  for (const upper of signs.filter((s) => s.char === ">" || s.char === "<")) {
    const tilde = list.find((s) => s.char === "∼" && isCentred(upper, s) && middleY(upper) < s.box.y0 && s.box.y0 - upper.box.y1 < 0.15 * s.size);
    if (tilde) join(upper, tilde, upper.char === ">" ? "≳" : "≲", (upper.box.y0 + tilde.box.y1) / 2 + 0.25 * tilde.size);
  }
  return list;
}

/** A line can be drawn in several strokes. */
function joined(rules: readonly Box[]): Box[] {
  const out: Box[] = [];
  for (const rule of [...rules].sort((a, b) => a.x0 - b.x0)) {
    const i = out.findIndex((o) => Math.abs(o.y0 - rule.y0) < 0.03 && rule.x0 < o.x1 + 0.02);
    if (i < 0) out.push(rule);
    else out[i] = cover(out[i]!, rule);
  }
  return out;
}
