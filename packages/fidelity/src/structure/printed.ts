import type { Key, KeyUnit, Words } from "./key.ts";
import { chunksOf, lettersOf } from "./letters.ts";

/**
 * Leaves out of a key what the PDF doesn't print: text in a branch that wasn't
 * taken, a part the authors' class drops, or a change between two versions. Only
 * the letters on the pages are asked, not the importer, so its mistakes stay mistakes.
 */
export function onlyPrinted(key: Key, lines: readonly string[]): { key: Key; dropped: string[] } {
  const printed = lettersOf(lines.join("\n").replace(/-\s*\n/g, "\n"));
  const dropped: string[] = [];
  const share = (words: Words) => {
    const chunks = chunksOf(words).flatMap((c) => c.letters.match(/.{4,12}/g) ?? []);
    return chunks.length === 0 ? 1 : chunks.filter((c) => printed.includes(c)).length / chunks.length;
  };
  const drop = (what: string, words: Words) => { dropped.push(`${what}: ${words.join("·").slice(0, 100)}`); return false; };
  const units: KeyUnit[] = [];
  const places: number[] = [];
  for (const unit of key.units) {
    places.push(units.length);
    if (share(unit.words) >= 0.8) units.push({ ...unit });
    else {
      drop("text", unit.words);
      const last = units[units.length - 1];
      if (last) last.after = "cut";
    }
  }
  const tables = key.tables.filter((table, i) => {
    const cells = table.rows.flat().filter((c) => !c.unknown && lettersOf(c.text).length > 2);
    const found = cells.filter((c) => c.math || printed.includes(lettersOf(c.text))).length;
    return found >= cells.length * 0.7 || drop("table", [`${i + 1}, ${table.rows.length} rows, ${found} of ${cells.length} cells printed`, table.rows[0]!.map((c) => c.text).join(" | ")]);
  });
  const headings = key.headings.filter((h) => share(h.title) >= 0.8 || drop("heading", h.title)).map((h) => ({ ...h, before: places[h.before] ?? units.length }));
  return { key: { ...key, units, tables, headings }, dropped };
}
