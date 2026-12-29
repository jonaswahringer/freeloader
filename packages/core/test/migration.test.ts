import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { blockText, importMarkdownFile, parseBook, resolveAnchor, type Book } from "../src/index.ts";
import { blocksOf, valid } from "./helpers.ts";

const bytes = (name: string) => new Uint8Array(readFileSync(new URL(`books/${name}`, import.meta.url)));
const stored = (name: string) => JSON.parse(new TextDecoder().decode(bytes(name))) as { formatVersion: number } & Omit<Book, "formatVersion">;
/** A PNG as far as its size, which is all the importer reads. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 0, 0, 0, 1, 0]);

for (const name of ["v1-notes.json", "v1-kitchen-sink.json"]) {
  test(`${name}: a book written in format v1 opens with all its text, and as a valid v2 book`, () => {
    const old = stored(name);
    assert.equal(old.formatVersion, 1);
    const book = valid(parseBook(old));
    assert.equal(book.formatVersion, 2);
    assert.deepEqual({ ...book, formatVersion: 1 }, old);
    assert.equal(old.formatVersion, 1, "what was read stays as it was");
  });
}

test("importing the source of a v1 book again keeps the book's id and every place in it", () => {
  const old = parseBook(stored("v1-notes.json"));
  const book = valid(importMarkdownFile({ path: "notes.md", bytes: bytes("notes.md") }, { readFile: (path) => (path === "wall.png" ? PNG : undefined) }));
  assert.equal(book.id, old.id);
  assert.equal(Object.keys(book.pictures!).length, 1);
  for (const block of blocksOf(old)) {
    const found = resolveAnchor(book, { blockId: block.id, offset: 3 });
    assert.ok(found, `lost: ${blockText(block)}`);
    assert.equal(blockText(found.block), blockText(block));
  }
});

test("only versions this build knows are opened", () => {
  const book = stored("v1-notes.json");
  for (const formatVersion of [0, 1.5, 3, "2", "1", null, undefined]) assert.throws(() => parseBook({ ...book, formatVersion }), { name: "InvalidBookError" }, String(formatVersion));
  assert.throws(() => parseBook({ ...book, formatVersion: 3 }), /version 3 is not supported; this build reads 1 to 2/);
  for (const value of [null, undefined, 1, "book", [], {}]) assert.throws(() => parseBook(value), { name: "InvalidBookError" });
});
