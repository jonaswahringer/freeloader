import { sha256Hex } from "./hash.ts";

/**
 * Hands out ids that depend on content, not on position.
 *
 * The same content gets the same id on every import, on every device. When
 * content repeats, the first occurrence keeps the plain id and later ones are
 * numbered in reading order.
 *
 * The content is hashed exactly as it is. If the id ignored a change, such as
 * one more space in a code line, stored offsets would silently point elsewhere.
 */
export class IdMaker {
  readonly #seen = new Map<string, number>();

  make(prefix: string, content: string): string {
    const key = `${prefix}|${content}`;
    const n = (this.#seen.get(key) ?? 0) + 1;
    this.#seen.set(key, n);
    return `${prefix}_${sha256Hex(n === 1 ? key : `${key}|${n}`).slice(0, 16)}`;
  }
}
