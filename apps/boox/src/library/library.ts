import type { Book } from "@freeloader/core";
import type { ReadingPosition } from "@freeloader/reader";
import { Directory, File, Paths } from "expo-file-system";
import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import { PictureStore, type PictureIndex, type StoredPictures } from "./picture-store.ts";

export interface LibraryEntry {
  id: string;
  title: string;
  author: string | null;
}

/** What the JSON file holds. A book from before there were pictures has no index. */
type StoredBook = Omit<Book, "pictures"> & { pictures?: PictureIndex };

/** A book without its pictures, and where those are. */
export interface LibraryBook {
  book: Book;
  pictures: StoredPictures;
}

/**
 * The books on this device. A book is a JSON file named by its id, which comes
 * from its content, and its pictures lie beside it; everything that changes while
 * reading is in the database.
 */
export class Library {
  readonly #db: SQLiteDatabase;
  readonly #books = new Directory(Paths.document, "books");
  readonly #pictures = new PictureStore(this.#books);

  constructor() {
    this.#books.create({ intermediates: true, idempotent: true });
    this.#db = openDatabaseSync("library.db");
    this.#db.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS books (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        author TEXT,
        opened_at INTEGER NOT NULL,
        position TEXT
      );
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    `);
  }

  /** Most recently read first. */
  list(): LibraryEntry[] {
    return this.#db.getAllSync<LibraryEntry>("SELECT id, title, author FROM books ORDER BY opened_at DESC");
  }

  /** Adding a book again replaces its text and keeps the reading position. */
  async add(book: Book): Promise<void> {
    const pictures = await this.#pictures.write(book.id, book.pictures ?? {});
    const stored: StoredBook = { ...book, pictures };
    // Written beside the old file first, so that a kill halfway leaves no broken book.
    const draft = new File(this.#books, `${book.id}.tmp`);
    draft.create({ overwrite: true });
    await draft.write(JSON.stringify(stored));
    await draft.move(this.#file(book.id), { overwrite: true });
    this.#pictures.keepOnly(book.id, pictures);
    this.#db.runSync(
      `INSERT INTO books (id, title, author, opened_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET title = excluded.title, author = excluded.author`,
      [book.id, book.title, book.author ?? null, Date.now()],
    );
  }

  /** The file was checked when the book was added. */
  load(id: string): LibraryBook {
    const { pictures = {}, ...book } = JSON.parse(this.#file(id).textSync()) as StoredBook;
    return { book, pictures: this.#pictures.locate(id, pictures) };
  }

  position(id: string): ReadingPosition | null {
    const row = this.#db.getFirstSync<{ position: string | null }>("SELECT position FROM books WHERE id = ?", [id]);
    return row?.position ? (JSON.parse(row.position) as ReadingPosition) : null;
  }

  /** Returns after the position is on disk, so a kill right after a page turn loses nothing. */
  savePosition(id: string, position: ReadingPosition): void {
    this.#db.runSync("UPDATE books SET position = ?, opened_at = ? WHERE id = ?", [JSON.stringify(position), Date.now(), id]);
  }

  /** The book to go back to when the app starts, or null when it was closed in the library. */
  get openBook(): string | null {
    return this.#setting("openBook") || null;
  }
  set openBook(id: string | null) {
    this.#set("openBook", id ?? "");
  }

  get textSize(): number | null {
    return Number(this.#setting("textSize")) || null;
  }
  set textSize(size: number) {
    this.#set("textSize", String(size));
  }

  #file(id: string): File {
    return new File(this.#books, `${id}.json`);
  }
  #setting(name: string): string | undefined {
    return this.#db.getFirstSync<{ value: string }>("SELECT value FROM settings WHERE name = ?", [name])?.value;
  }
  #set(name: string, value: string): void {
    this.#db.runSync("INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)", [name, value]);
  }
}
