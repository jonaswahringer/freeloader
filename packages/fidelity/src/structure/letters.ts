import type { Words } from "./key.ts";

/**
 * Text reduced to its Latin letters, without accents and case. Spaces, hyphens,
 * figures and signs differ between a source and its print for many reasons that
 * say nothing about structure.
 */
export function lettersOf(text: string): string {
  return text.normalize("NFKD").toLowerCase().replaceAll("ß", "ss").replaceAll("ı", "i").replace(/[^\p{Script=Latin}]/gu, "");
}

/** Pieces of a text that must all be found, each with the room there may be before it. */
export interface Chunk { letters: string; room: number }

const LONGEST = 24, SHORTEST = 4;

/** Cuts words into short pieces, so that one letter that differs costs little. */
export function chunksOf(words: Words): Chunk[] {
  const out: Chunk[] = [];
  let room = 0;
  for (const word of words) {
    if (typeof word === "number") { room += word; continue; }
    const letters = lettersOf(word);
    if (letters.length < SHORTEST) { room += letters.length; continue; }
    const count = Math.ceil(letters.length / LONGEST);
    for (let i = 0; i < count; i++) {
      out.push({ letters: letters.slice(Math.round((i * letters.length) / count), Math.round(((i + 1) * letters.length) / count)), room });
      room = 0;
    }
  }
  return out;
}

/** The room after the last piece. */
export function roomAtEnd(words: Words): number {
  let room = 0;
  for (const word of [...words].reverse()) {
    if (typeof word === "number") room += word;
    else if (lettersOf(word).length < SHORTEST) room += lettersOf(word).length;
    else break;
  }
  return room;
}

/** Whether `text` says what `words` say. A gap in the words stands for anything of its size. */
export function saysTheSame(words: Words, text: string): boolean {
  const figures = (t: string) => t.normalize("NFKD").toLowerCase().replaceAll("ß", "ss").replace(/[^\p{Script=Latin}\p{Nd}]/gu, "");
  const pattern = words.map((w) => (typeof w === "number" ? `.{0,${w + 6}}` : figures(w))).join("");
  return new RegExp(`^${pattern}$`, "u").test(figures(text));
}
