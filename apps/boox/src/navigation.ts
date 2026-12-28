import type { Book } from "@freeloader/core";
import type { Library } from "./library/library.ts";

export type Screen =
  | { name: "library"; problem?: string }
  /** `visit` differs each time a book is opened. State of the reader belongs to one visit. */
  | { name: "reader"; book: Book; visit: number };

/** Decides what is on the screen, and remembers the open book for the next start. */
export class Navigation {
  readonly #library: Pick<Library, "load" | "openBook">;
  readonly #listeners = new Set<() => void>();
  #screen: Screen = { name: "library" };
  #visits = 0;

  /** Starts in the book that was open last. */
  constructor(library: Pick<Library, "load" | "openBook">) {
    this.#library = library;
    if (library.openBook) this.open(library.openBook);
  }

  get screen(): Screen {
    return this.#screen;
  }

  open(bookId: string): void {
    try {
      const book = this.#library.load(bookId);
      this.#library.openBook = bookId;
      this.#show({ name: "reader", book, visit: ++this.#visits });
    } catch {
      this.#library.openBook = null;
      this.#show({ name: "library", problem: "This book could not be opened. Open its file again to restore it; your place is kept." });
    }
  }

  close(): void {
    this.#library.openBook = null;
    this.#show({ name: "library" });
  }

  /** Opens a book that was just added, unless another one was opened while it was being made. */
  imported(bookId: string): void {
    if (this.#screen.name === "library") this.open(bookId);
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  #show(screen: Screen): void {
    this.#screen = screen;
    for (const listener of this.#listeners) listener();
  }
}
