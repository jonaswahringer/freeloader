import type { Picture } from "@freeloader/core";
import { Directory, File } from "expo-file-system";

/** What the reader needs to place a picture and to load it. */
export interface StoredPicture {
  uri: string;
  /** In multiples of the text size. */
  width: number;
  height: number;
}
export type StoredPictures = Readonly<Record<string, StoredPicture>>;

/** The same with the name of the file, as the app's folder can move with an update. */
export type PictureIndex = Record<string, Omit<StoredPicture, "uri"> & { file: string }>;

const EXTENSIONS: Record<Picture["type"], string> = {
  "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
};

/**
 * The pictures of the books, a file each in a folder named after the book. A textbook
 * has tens of megabytes of them, too many to read before the first page shows.
 */
export class PictureStore {
  readonly #books: Directory;

  constructor(books: Directory) {
    this.#books = books;
  }

  /** An id comes from the content, so a file that is there already holds the same picture. */
  async write(bookId: string, pictures: Readonly<Record<string, Picture>>): Promise<PictureIndex> {
    const index: PictureIndex = {};
    const folder = this.#folder(bookId);
    if (Object.keys(pictures).length > 0) folder.create({ intermediates: true, idempotent: true });
    for (const [id, { type, data, width, height }] of Object.entries(pictures)) {
      const file = new File(folder, `${id}.${EXTENSIONS[type]}`);
      index[id] = { file: file.name, width, height };
      if (file.exists) continue;
      // So that a kill halfway leaves no broken picture under a good name.
      const draft = new File(folder, `${id}.tmp`);
      draft.create({ overwrite: true });
      await draft.write(data, type === "image/svg+xml" ? {} : { encoding: "base64" });
      await draft.move(file, { overwrite: true });
    }
    return index;
  }

  /** Removes what an earlier import of the book left behind. */
  keepOnly(bookId: string, index: PictureIndex): void {
    const folder = this.#folder(bookId);
    if (!folder.exists) return;
    const used = new Set(Object.values(index).map(({ file }) => file));
    for (const entry of folder.list()) if (!used.has(entry.name)) entry.delete();
  }

  locate(bookId: string, index: PictureIndex): StoredPictures {
    const folder = this.#folder(bookId);
    return Object.fromEntries(Object.entries(index).map(([id, { file, width, height }]) => [id, { uri: new File(folder, file).uri, width, height }]));
  }

  #folder(bookId: string): Directory {
    return new Directory(this.#books, bookId);
  }
}
