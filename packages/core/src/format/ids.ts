import { sha256Hex } from "./hash.ts";

/**
 * Hands out ids that depend on content, not on position.
 *
 * The same content gets the same id on every import, on every device. When
 * content repeats, the first occurrence keeps the plain id and later ones are
 * numbered in reading order, passing over a number that other text already has.
 *
 * The content is hashed exactly as it is. If the id ignored a change, such as
 * one more space in a code line, stored offsets would silently point elsewhere.
 */
export class IdMaker {
  readonly #seen = new Map<string, number>();
  readonly #given = new Set<string>();

  make(prefix: string, content: string): string {
    const key = `${prefix}|${content}`;
    for (let n = (this.#seen.get(key) ?? 0) + 1; ; n++) {
      const id = `${prefix}_${sha256Hex(n === 1 ? key : `${key}|${n}`).slice(0, 16)}`;
      if (this.#given.has(id)) continue;
      this.#seen.set(key, n);
      this.#given.add(id);
      return id;
    }
  }
}
