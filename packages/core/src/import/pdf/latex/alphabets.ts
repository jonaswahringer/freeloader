import type { Face } from "./node.ts";

/** Where each mathematical alphabet of Unicode starts, and its face. */
const ALPHABETS: readonly (readonly [number, Face])[] = [
  [0x1d400, "bold"], [0x1d434, "italic"], [0x1d468, "bold italic"], [0x1d49c, "calligraphic"], [0x1d504, "fraktur"], [0x1d538, "blackboard"], [0x1d56c, "fraktur"], [0x1d5a0, "sans"], [0x1d670, "mono"], [0x1d6a4, "italic"],
  [0x1d6a8, "bold"], [0x1d6e2, "italic"], [0x1d71c, "bold italic"], [0x1d756, "sans"], [0x1d7ce, "bold"], [0x1d7d8, "blackboard"], [0x1d7e2, "sans"], [0x1d7f6, "mono"],
];
const END = 0x1d800;

/** Letters that Unicode had before its alphabets, and that are missing there. */
const EARLIER: readonly (readonly [string, Face])[] = [["ℎ", "italic"], ["ℂℍℕℙℚℝℤ", "blackboard"], ["ℬℰℱℋℐℒℳℛℯℊℴ", "calligraphic"], ["ℭℌℨ", "fraktur"]];

/** The Greek letters of an alphabet, in order. Unicode's own plain form would make one letter of ϕ and φ. */
const GREEK = [..."ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΘΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ"];
const [FIRST_GREEK, FIRST_DIGIT] = [0x1d6a8, 0x1d7ce];

/** Newer fonts say with the character itself that an x is italic. This splits "𝑥" into the letter and its face. */
export function plainLetter(char: string): { letter: string; face: Face } | undefined {
  const code = char.codePointAt(0)!;
  const alphabet = ALPHABETS.filter(([from]) => code >= from).at(-1);
  if (alphabet && code < END) {
    const isGreek = code >= FIRST_GREEK && code < FIRST_DIGIT;
    return { letter: (isGreek && GREEK[(code - FIRST_GREEK) % GREEK.length]) || char.normalize("NFKD"), face: alphabet[1] };
  }
  const earlier = EARLIER.find(([letters]) => letters.includes(char));
  return earlier && { letter: char.normalize("NFKD"), face: earlier[1] };
}
