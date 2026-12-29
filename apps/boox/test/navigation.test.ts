import assert from "node:assert/strict";
import { test } from "node:test";
import { importMarkdownFile, type Book } from "@freeloader/core";
import type { LibraryBook } from "../src/library/library.ts";
import { Navigation } from "../src/navigation.ts";

const book = (title: string): Book => importMarkdownFile({ path: "book.md", bytes: new TextEncoder().encode(`# ${title}\n\nText.`) });
const A = book("A");
const B = book("B");

function shelf(openBook: string | null = null) {
  const books = new Map([A, B].map((b) => [b.id, b]));
  return {
    openBook,
    load(id: string): LibraryBook {
      const found = books.get(id);
      if (!found) throw new Error("no such file");
      return { book: found, pictures: {} };
    },
  };
}

test("an import that ends leaves a book opened meanwhile alone", () => {
  const library = shelf();
  const navigation = new Navigation(library);
  navigation.open(A.id);
  const reading = navigation.screen;
  navigation.imported(B.id);
  assert.equal(navigation.screen, reading);
  assert.equal(library.openBook, A.id);
});

test("an import that ends in the library opens its book", () => {
  const library = shelf();
  const navigation = new Navigation(library);
  let changes = 0;
  navigation.subscribe(() => changes++);
  navigation.imported(B.id);
  assert.ok(navigation.screen.name === "reader" && navigation.screen.book === B);
  assert.equal(library.openBook, B.id);
  assert.equal(changes, 1);
});

test("every opening is a new visit, so the reader starts afresh", () => {
  const navigation = new Navigation(shelf(A.id));
  const visits = [A, B, B].map(({ id }) => {
    navigation.open(id);
    assert.ok(navigation.screen.name === "reader");
    return navigation.screen.visit;
  });
  assert.equal(new Set(visits).size, 3);
});

test("the app starts in the book that was open, and in the library if that is gone", () => {
  const start = new Navigation(shelf(A.id)).screen;
  assert.ok(start.name === "reader" && start.book === A);
  const library = shelf("b_gone");
  const { screen } = new Navigation(library);
  assert.ok(screen.name === "library" && screen.problem);
  assert.equal(library.openBook, null);
});
