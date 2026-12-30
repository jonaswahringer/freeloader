import type { Box } from "@freeloader/core";

/**
 * A sign as the judge sees it, from the page or from the LaTeX typeset again. Both sides are
 * brought to the same spelling first, so that equal means equal. Lengths are in em, y goes down.
 */
export interface Sign {
  /** One character without its style, or the name of a sign Unicode has none for. */
  readonly char: string;
  readonly style: Style;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly box: Box;
  /** A part of a sign that some fonts draw as one and others put together. Its place says little. */
  readonly isPart?: boolean;
}

/** Only letters and digits have one. */
export type Style = "" | "upright" | "italic" | "bold" | "bold italic" | "script" | "fraktur" | "blackboard" | "sans" | "mono";

export const BIG_OPERATOR = /^[∑∏∐∫∮⋃⋂⨁⨂⨀⨄⨆⋁⋀]$/u;
export const DELIMITER = /^[()[\]{}|‖⌊⌋⌈⌉⟨⟩/\\√↑↓]$/u;

/** Accents stand as high as their font wants them to. */
export const ACCENT = /^[~^¯˙¨ˇ˘´`˚⃗⃛]$/u;

/** Characters that look the same, or that fonts and typesetters don't agree on. */
const SAME: Record<string, string> = {
  "−": "-", "–": "-", "‐": "-", "\u00ad": "-", "∣": "|", "❘": "|", "⏐": "|", "∥": "‖", "∗": "*", "⋅": "·", "•": "∙",
  "\u2329": "⟨", "\u232a": "⟩", "\u3008": "⟨", "\u3009": "⟩", "∆": "Δ", "\u2126": "Ω", "µ": "μ", "′": "'", "’": "'", "▵": "△", "◦": "∘", "∕": "/", "⁄": "/", "∖": "\\",
  "˜": "~", "\u0303": "~", "ˆ": "^", "\u0302": "^", "¯": "¯", "ˉ": "¯", "\u0304": "¯", "\u0307": "˙", "\u0308": "¨", "\u030c": "ˇ",
  // These would lose what makes them a sign of their own in Unicode's normal form.
  "ℓ": "ℓ", "ı": "ı", "℘": "℘", "ℏ": "ℏ", "ϖ": "ϖ",
  "\u20d7": "⃗", "◻": "□", "◽": "□", "✷": "□", "⟂": "⊥", "⧸": "/", "𝚤": "ı", "𝚥": "ȷ", "∶": ":", "ǁ": "‖", "★": "⋆", "\u20db": "⃛", "ϒ": "Υ", "∊": "∈",
};

/** Halves of arrows. They have no character of their own. */
export const BAR_OF_ARROW = "\ue010", HOOK_LEFT = "\ue011", HOOK_RIGHT = "\ue012";

/** What some fonts have as one sign and TeX puts together from several, from left to right. */
const PARTS: Record<string, string> = {
  "…": "...", "⋯": "···", "⋮": "...", "⋱": "...", "⋰": "...", "⟶": "-→", "⟵": "←-", "⟹": "=⇒", "⟸": "⇐=", "⟺": "⇐⇒", "⟷": "←→",
  "↦": `${BAR_OF_ARROW}→`, "⟼": `${BAR_OF_ARROW}-→`, "↪": `${HOOK_LEFT}→`, "↩": `←${HOOK_RIGHT}`, "≅": "∼=", "≐": "=˙", "⊨": "|=", "⋈": "▹◃", "∬": "∫∫", "∭": "∫∫∫", "≔": ":=", "≜": "=△", "″": "''", "‴": "'''", "⁗": "''''",
};

export const NOT = "\u0338";

/** The Greek letters of a mathematical alphabet in Unicode, in order. Its normal form would make one letter of ϕ and φ. */
const GREEK = [..."ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΘΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ"];
const FIRST_GREEK = 0x1d6a8;

function plainGreek(char: string): string | undefined {
  const at = char.codePointAt(0)! - FIRST_GREEK;
  if (at >= 0 && at < GREEK.length * 5) return GREEK[at % GREEK.length];
  return /[ϵϑϰϕϱϖ]/.test(char) ? char : undefined;
}

/** Splits a character into the letters and signs both sides agree on. */
export function spell(text: string): string[] {
  const out: string[] = [];
  for (const char of text) {
    if (PARTS[char]) { out.push(...PARTS[char]); continue; }
    const known = SAME[char] ?? plainGreek(char);
    if (known !== undefined) { out.push(known); continue; }
    // "≠" becomes "=" and a stroke, "ﬁ" becomes "f" and "i".
    for (const part of char.normalize("NFKD")) if (!/[\s\u200b-\u200f\u2061-\u2064\ufe00-\ufe0f]/u.test(part)) out.push(part === NOT ? NOT : (SAME[part] ?? part));
  }
  return out;
}

/** The style a mathematical letter of Unicode has, such as the italic x of U+1D465. */
export function styleOfCode(code: number): Style | undefined {
  const at = [
    [0x1d400, "bold"], [0x1d434, "italic"], [0x1d468, "bold italic"], [0x1d49c, "script"], [0x1d504, "fraktur"], [0x1d538, "blackboard"], [0x1d56c, "fraktur"],
    [0x1d5a0, "sans"], [0x1d670, "mono"], [0x1d6a4, "italic"], [0x1d6a8, "bold"], [0x1d6e2, "italic"], [0x1d71c, "bold italic"], [0x1d756, "sans"],
    [0x1d7ce, "bold"], [0x1d7d8, "blackboard"], [0x1d7e2, "sans"], [0x1d7f6, "mono"], [0x1d800, ""],
  ] as const;
  if (code >= 0x1d400 && code < 0x1d800) return at.filter(([from]) => code >= from).at(-1)![1];
  const char = String.fromCodePoint(code);
  if ("ℂℍℕℙℚℝℤ𝕜".includes(char)) return "blackboard";
  if ("ℬℰℱℋℐℒℳℛ".includes(char)) return "script";
  if ("ℭℌℑℜℨ".includes(char)) return "fraktur";
  if (char === "ℎ") return "italic";
  return undefined;
}

/** Greek is slanted or not as a font likes, and digits and signs are what they are. */
export function plainStyle(char: string, style: Style): Style {
  if (/^[A-Za-z]$/.test(char)) return style || "upright";
  if (/^[0-9]$/.test(char)) return style === "blackboard" || style.startsWith("bold") ? (style === "blackboard" ? style : "bold") : "";
  if (/^\p{Script=Greek}$/u.test(char)) return style.startsWith("bold") ? "bold" : "";
  return "";
}

/** The prime of a text font is raised already. It stands where TeX puts its own, which is a small sign on a raised line. */
export function withRaisedPrime<S extends Sign>(sign: S): S {
  return sign.char === "'" && sign.y - sign.box.y1 > 0.3 * sign.size ? { ...sign, y: sign.box.y1, size: 0.7 * sign.size } : sign;
}

// MARK: Pieces

/** The pieces tall brackets and roots are put together from, by the bracket they make. */
const PIECES: Record<string, { of: string; part: "top" | "more" | "middle" | "bottom" }> = {
  "⎛": { of: "(", part: "top" }, "⎜": { of: "(", part: "more" }, "⎝": { of: "(", part: "bottom" }, "⎞": { of: ")", part: "top" }, "⎟": { of: ")", part: "more" }, "⎠": { of: ")", part: "bottom" },
  "⎡": { of: "[", part: "top" }, "⎢": { of: "[", part: "more" }, "⎣": { of: "[", part: "bottom" }, "⎤": { of: "]", part: "top" }, "⎥": { of: "]", part: "more" }, "⎦": { of: "]", part: "bottom" },
  "⎧": { of: "{", part: "top" }, "⎨": { of: "{", part: "middle" }, "⎩": { of: "{", part: "bottom" }, "⎪": { of: "{", part: "more" },
  "⎫": { of: "}", part: "top" }, "⎬": { of: "}", part: "middle" }, "⎭": { of: "}", part: "bottom" },
  "|": { of: "|", part: "more" }, "‖": { of: "‖", part: "more" }, "⎷": { of: "√", part: "bottom" }, "\ue001": { of: "√", part: "more" }, "\ue000": { of: "√", part: "top" },
};

export const isPiece = (char: string): boolean => PIECES[char] !== undefined;

/** Puts the pieces of tall signs together to one sign each. */
export function assemble(signs: readonly Sign[]): Sign[] {
  const columns: { signs: Sign[]; box: Box }[] = [];
  const whole: Sign[] = [];
  for (const sign of [...signs].sort((a, b) => a.box.y0 - b.box.y0)) {
    if (!PIECES[sign.char]) { whole.push(sign); continue; }
    const family = familyOf(sign.char);
    const column = columns.find(({ signs, box }) => familyOf(signs[0]!.char).some((f) => family.includes(f)) && Math.abs(signs[0]!.x - sign.x) < 0.1 && sign.box.y0 < box.y1 + 0.12);
    if (column) { column.signs.push(sign); column.box = cover(column.box, sign.box); }
    else columns.push({ signs: [sign], box: sign.box });
  }
  return [...whole, ...columns.map(({ signs, box }): Sign => ({ ...signs[0]!, char: bracketOf(signs.map((s) => s.char)), box }))];
}

/** The straight piece of a brace serves both sides. */
function familyOf(piece: string): string[] {
  return piece === "⎪" ? ["{", "}"] : [PIECES[piece]!.of];
}

function bracketOf(pieces: readonly string[]): string {
  const known = pieces.map((p) => PIECES[p]!);
  const sure = known.find((_, i) => pieces[i] !== "⎪") ?? known[0]!;
  const has = (part: string) => known.some((k) => k.part === part);
  // A bracket without its upper hook rounds down, one without its lower hook rounds up.
  if (sure.of === "[") return has("top") ? (has("bottom") ? "[" : "⌈") : "⌊";
  if (sure.of === "]") return has("top") ? (has("bottom") ? "]" : "⌉") : "⌋";
  return sure.of;
}

export function cover(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

export const middleX = ({ box }: Pick<Sign, "box">): number => (box.x0 + box.x1) / 2;
export const middleY = ({ box }: Pick<Sign, "box">): number => (box.y0 + box.y1) / 2;
