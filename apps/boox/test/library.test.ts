import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { importMarkdownFile, type Book } from "@freeloader/core";
import { openBookFile, restorePlace, type ReadingPosition } from "@freeloader/reader";
import { device, files, remove, reset } from "./fake-device.ts";

// After the stand-ins, which have to be in place first.
const { Library } = await import("../src/library/library.ts");
beforeEach(reset);
after(remove);

const png = (size: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, size, 0, 0, 1, size]);
const bytes = (text: string) => new TextEncoder().encode(text);
const SOURCE = "# A\n\nOne.\n\n![Map](map.png)\n\n![Plan](plan.png)\n\nTwo.";
const illustrated = (map = 1) => importMarkdownFile({ path: "a.md", bytes: bytes(SOURCE) }, { readFile: (path) => png(path === "map.png" ? map : 2) });
const without = () => importMarkdownFile({ path: "a.md", bytes: bytes(SOURCE) });
const other = () => importMarkdownFile({ path: "b.md", bytes: bytes("# B\n\nText.") });
const place = (book: Book, block: number, offset: number): ReadingPosition => ({ chapterId: book.chapters[0]!.id, anchor: { blockId: book.chapters[0]!.sections[0]!.blocks[block]!.id, offset } });

test("a book, its pictures, its place and the settings are there after a restart", async () => {
  const book = illustrated();
  const library = new Library();
  await library.add(book);
  library.savePosition(book.id, place(book, 3, 2));
  library.openBook = book.id;
  library.textSize = 21;

  const again = new Library();
  const { pictures, book: { pictures: _none, ...loaded } } = again.load(book.id) as { pictures: Record<string, { uri: string; width: number }>; book: Book };
  const { pictures: whole, ...text } = book;
  assert.deepEqual(loaded, text);
  assert.deepEqual(Object.keys(pictures), Object.keys(whole!));
  for (const [id, { uri, width }] of Object.entries(pictures)) {
    assert.equal(readFileSync(uri).toString("base64"), whole![id]!.data);
    assert.equal(width, whole![id]!.width);
  }
  assert.deepEqual(again.position(book.id), place(book, 3, 2));
  assert.deepEqual([again.openBook, again.textSize], [book.id, 21]);
});

test("a book added again keeps its place and drops the pictures it no longer has", async () => {
  const library = new Library();
  const book = illustrated();
  await library.add(book);
  await library.add(other());
  library.savePosition(book.id, place(book, 0, 2));
  await library.add(illustrated(5));
  assert.deepEqual(library.position(book.id), place(book, 0, 2));
  assert.equal(files().filter((f) => f.endsWith(".png")).length, 2);
  assert.deepEqual(library.list().map((e) => e.title).sort(), ["A", "B"]);
  library.load(other().id);
});

test("a book kept since format v1 opens, and its place survives adding it again with pictures", async () => {
  const library = new Library();
  const old = { ...without(), formatVersion: 1 } as unknown as Book;
  await library.add(old);
  library.savePosition(old.id, place(old, 3, 1));
  assert.deepEqual(library.load(old.id), { book: old, pictures: {} });

  const book = illustrated();
  await library.add(book);
  const { chapter, at } = restorePlace(book, library.position(book.id)!);
  assert.equal(chapter, 0);
  assert.ok(at !== "end" && at.offset === 1, "the place in the text is found again");
});

test("a kill at any step of adding a book again leaves a book that opens, whole and at its place", async () => {
  const [before, now] = [illustrated(), { ...illustrated(5), title: "New" }];
  for (let killAt = 0; ; killAt++) {
    assert.ok(killAt < 50);
    reset();
    const library = new Library();
    await library.add(before);
    library.savePosition(before.id, place(before, 0, 2));
    device.killAt = killAt;
    const finished = await library.add(now).then(() => true, () => false);
    device.killAt = Infinity;
    if (finished) break;

    const restarted = new Library();
    const { book, pictures } = restarted.load(before.id);
    const expected = book.title === "New" ? now : before;
    assert.deepEqual(book.chapters, expected.chapters);
    for (const [id, { uri }] of Object.entries(pictures)) assert.equal(readFileSync(uri).toString("base64"), expected.pictures![id]!.data, `step ${killAt}`);
    assert.deepEqual(restarted.position(before.id), place(before, 0, 2));
    await restarted.add(now);
    for (const [id, { uri }] of Object.entries(restarted.load(now.id).pictures)) assert.equal(readFileSync(uri).toString("base64"), now.pictures![id]!.data, `step ${killAt}, added again`);
    assert.deepEqual(files().filter((f) => f.endsWith(".tmp")), [], `step ${killAt} leaves nothing behind for good`);
  }
});

test("a book file from someone else can't delete or replace anything outside its own folder", async () => {
  const library = new Library();
  await library.add(other());
  library.savePosition(other().id, place(other(), 0, 1));
  const before = files();
  for (const id of [".", "..", "../SQLite", "../../elsewhere", `${other().id}/x`]) {
    const harmful = bytes(JSON.stringify({ ...illustrated(), id }));
    await assert.rejects(async () => library.add(openBookFile({ path: "gift.json", bytes: harmful })), { name: "InvalidBookError" }, id);
  }
  assert.deepEqual(files(), before);
  assert.deepEqual(new Library().position(other().id), place(other(), 0, 1));
  assert.ok(readFileSync(join(device.root, "documents", "books", `${other().id}.json`)).length > 0);
});
