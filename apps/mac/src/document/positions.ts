import type { ReadingPosition } from "@freeloader/reader";
import { openDatabaseSync } from "expo-sqlite";

const database = openDatabaseSync("reader.db");
database.execSync(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS positions (book TEXT PRIMARY KEY NOT NULL, position TEXT NOT NULL);
`);

/** Where each book was left, by the book's id, which comes from its content. */
export const positions = {
  load(bookId: string): ReadingPosition | null {
    const row = database.getFirstSync<{ position: string }>("SELECT position FROM positions WHERE book = ?", [bookId]);
    return row ? (JSON.parse(row.position) as ReadingPosition) : null;
  },
  save(bookId: string, position: ReadingPosition): void {
    database.runSync("INSERT OR REPLACE INTO positions (book, position) VALUES (?, ?)", [bookId, JSON.stringify(position)]);
  },
};
