/**
 * The codes of the Symbol font, which Word sets mathematics with, from Adobe's table (unicode.org,
 * MAPPINGS/VENDORS/ADOBE/symbol.txt). PDFs give them as private characters, U+F000 and the code.
 * The table is older than today's ϕ and φ: the font draws the straight one at 0x66.
 */
const ROWS: Record<number, string> = {
  0x20: " !∀#∃%&∋()∗+,−./", 0x30: "0123456789:;<=>?", 0x40: "≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟ", 0x50: "ΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_",
  0x60: "‾αβχδεϕγηιφκλμνο", 0x70: "πθρστυϖωξψζ{|}∼ ", 0xa0: " ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓", 0xb0: "°±″≥×∝∂•÷≠≡≈…   ",
  0xc0: "ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉", 0xd0: "∠∇   ∏√⋅¬∧∨⇔⇐⇑⇒⇓", 0xe0: "◊⟨   ∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪", 0xf0: " ⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭ ",
};

/** Adobe's own private characters for the pieces of tall signs, in every font. */
const PIECES: Record<number, string> = { 0xf8e5: "‾     ⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪", 0xf8f5: "⎮⎞⎟⎠⎤⎥⎦⎫⎬⎭" };

/** The line of a root, which this font has as a sign. */
export const ROOT_LINE = "‾";

/** What a private character of the page is, when it is known. */
export function privateCharacter(text: string, font: string): string | undefined {
  const code = text.codePointAt(0)!;
  // MathType's font of extra signs has an "ħ".
  if (/^MT-?Extra/i.test(font)) return code === 0xf068 ? "ℏ" : undefined;
  for (const [first, piece] of Object.entries(PIECES)) if (code >= Number(first) && code < Number(first) + piece.length) return known(piece[code - Number(first)]);
  if (!/^symbol/i.test(font) || code < 0xf020 || code > 0xf0ff) return undefined;
  return known(ROWS[code & 0xf0]?.[code & 0xf]);
}

const known = (char: string | undefined): string | undefined => (char === " " ? undefined : char);
