/**
 * The Symbol font, which Word and MathType set formulas with, has codes of its own. PDFs give
 * them as private characters: U+F000 and the code, or what Adobe called the pieces of tall signs.
 */
const FIRST = 0xf020;
const CODES = [
  ..." !∀#∃%&∋()∗+,−./0123456789:;<=>?", ..."≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_", ..."‾αβχδεϕγηιφκλμνοπθρστυϖωξψζ{|}∼\0", ..."\0".repeat(32),
  ..."€Υ′≤/∞ƒ♣♦♥♠↔←↑→↓", ..."°±″≥×∝∂•÷≠≡≈…│─↵", ..."ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉", ..."∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓", ..."◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪", ..."\0⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭\0",
];
const FIRST_PIECE = 0xf8e5;
const PIECES = [..."‾│─®©™⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪⎮⎞⎟⎠⎤⎥⎦⎫⎬⎭"];

/** The line over what stands in a root, where a font has it as a sign. */
export const ROOT_LINE = "‾";

/** The character that a private one of these fonts stands for. The two forms of phi changed places in Unicode after their names were given. */
export function symbolCharacter(char: string, font: string): string | undefined {
  if (char === "φ" || char === "ϕ") return /^symbol/i.test(font) === (char === "φ") ? "ϕ" : "φ";
  const code = char.codePointAt(0) ?? 0;
  // MathType has an "ħ" in its own font.
  if (/^MT-?Extra/i.test(font)) return code === 0xf068 ? "ℏ" : undefined;
  // Other fonts with pictures for letters use the same codes, but only Adobe's pieces mean the same in all.
  const known = code >= FIRST_PIECE ? PIECES[code - FIRST_PIECE] : /^symbol/i.test(font) ? CODES[code - FIRST] : undefined;
  return known === "\0" ? undefined : known;
}
