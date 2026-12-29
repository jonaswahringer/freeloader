import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, resolveAnchor, type Book } from "@freeloader/core";
import { chapterPieces, firstPlace, pageAt, positionAt, positionOf, restorePlace, settlePlace, turnPage, type Page, type Place } from "../src/index.ts";
import { layOut, markdownBook, words } from "./helpers.ts";

const BOOK = markdownBook(
  `# One\n\n${words(200, "a")}\n\n## Inner\n\n- ${words(30, "b")}\n- ${words(30, "c")}\n\n${words(200, "d")}\n\n# Only a title\n\n# Three\n\n${words(150, "e")}`,
);
const SMALL = [40, 200] as const;
const LARGE = [18, 90] as const;

/** All places from the first page to the last. */
function walk(book: Book, [columns, height]: readonly [number, number]): { place: Place; pages: Page[] }[] {
  const steps = [];
  let place: Place | null = { chapter: 0, at: { piece: 0, offset: 0 } };
  while (place) {
    const { pages } = layOut(book, place.chapter, columns, height);
    steps.push({ place, pages });
    assert.ok(steps.length < 500, "turning pages must reach the end");
    place = turnPage(place, pages, "forward", book.chapters.length);
  }
  return steps;
}

const pageOf = ({ place, pages }: { place: Place; pages: Page[] }) => `${place.chapter}/${pageAt(pages, place.at)}`;

test("turning forward shows every page once, and back shows them in reverse", () => {
  const forward = walk(BOOK, LARGE).map(pageOf);
  assert.equal(new Set(forward).size, forward.length);
  assert.equal(forward.length, BOOK.chapters.reduce((sum, _, c) => sum + layOut(BOOK, c, ...LARGE).pages.length, 0));

  const back = [];
  let place: Place | null = { chapter: 2, at: "end" };
  while (place) {
    const { pages } = layOut(BOOK, place.chapter, ...LARGE);
    back.push(pageOf({ place, pages }));
    place = turnPage(place, pages, "back", BOOK.chapters.length);
  }
  assert.deepEqual(back, forward.toReversed());
});

test("every page reopens on itself after being stored", () => {
  for (const { place, pages } of walk(BOOK, LARGE)) {
    const pieces = chapterPieces(BOOK.chapters[place.chapter]!);
    const stored = JSON.parse(JSON.stringify(positionOf(BOOK, place, pieces, pages)));
    if (stored.anchor) assert.ok(resolveAnchor(BOOK, stored.anchor), "the anchor is a real place in the book");
    assert.equal(pageOf({ place: restorePlace(BOOK, stored), pages }), pageOf({ place, pages }));
  }
});

test("a new text size opens on the page with the same words, and going back returns to the same page", () => {
  for (const { place, pages } of walk(BOOK, SMALL)) {
    assert.ok(place.at !== "end");
    const large = layOut(BOOK, place.chapter, ...LARGE);
    const shown = large.pages[pageAt(large.pages, place.at)]!.slices;
    const { piece, offset } = place.at;
    assert.ok(shown.some((s) => s.piece === piece && s.start <= offset && offset <= s.end), "the first word is on the new page");

    const stored = positionOf(BOOK, place, large.pieces, large.pages);
    assert.equal(pageOf({ place: restorePlace(BOOK, stored), pages }), pageOf({ place, pages }));
  }
});

test("turning back into a chapter stays with the words of that page at a larger text size", () => {
  const small = layOut(BOOK, 0, ...SMALL);
  const back = turnPage({ chapter: 1, at: { piece: 0, offset: 0 } }, layOut(BOOK, 1, ...SMALL).pages, "back", BOOK.chapters.length)!;
  const place = settlePlace(back, small.pages);
  assert.ok(place.at !== "end");
  assert.equal(pageAt(small.pages, place.at), small.pages.length - 1);
  const { piece, offset } = place.at;
  const large = layOut(BOOK, 0, ...LARGE).pages;
  assert.ok(large[pageAt(large, place.at)]!.slices.some((s) => s.piece === piece && s.start <= offset && offset < s.end), "its first word is still shown");
  assert.equal(settlePlace(place, large), place);
});

test("a stored offset counts from the start of the block, across list entries", () => {
  const { pieces, pages } = layOut(BOOK, 0, ...LARGE);
  const second = pieces.findIndex((p) => p.text.startsWith("c0"));
  const { anchor } = positionOf(BOOK, { chapter: 0, at: { piece: second, offset: 3 } }, pieces, pages);
  assert.ok(blockText(resolveAnchor(BOOK, anchor!)!.block).slice(anchor!.offset).startsWith("c1 c2"));
});

test("a position whose text is gone falls back to its chapter, then to the start", () => {
  const chapterId = BOOK.chapters[2]!.id;
  const gone = { blockId: "b_gone", offset: 5 };
  assert.deepEqual(restorePlace(BOOK, { chapterId, anchor: gone }), { chapter: 2, at: { piece: 0, offset: 0 } });
  assert.deepEqual(restorePlace(BOOK, { chapterId: "c_gone", anchor: gone }), firstPlace(BOOK));
});

test("a book opens past its title page", () => {
  const [front, ...rest] = BOOK.chapters;
  assert.equal(firstPlace({ ...BOOK, chapters: [{ ...front!, role: "front" }, ...rest] }).chapter, 1);
  assert.equal(firstPlace(BOOK).chapter, 0);
});

test("a scrolled place is saved without pages and found again", () => {
  const pieces = chapterPieces(BOOK.chapters[0]!);
  const piece = pieces.findIndex((p) => p.role === "bulletList") + 1;
  const position = positionAt(BOOK, 0, pieces, { piece, offset: 7 });
  assert.deepEqual(restorePlace(BOOK, position), { chapter: 0, at: { piece, offset: 7 } });
});

test("a stored place that no longer fits the book opens near it, and never fails", () => {
  const book = markdownBook("# One\n\nFirst.\n\n# Two\n\nSecond 😀.");
  const block = book.chapters[1]!.sections[0]!.blocks[0]!;
  const [chapterId, blockId] = [book.chapters[1]!.id, block.id];
  for (const offset of [-5, 1e9]) {
    const { chapter } = restorePlace(book, { chapterId, anchor: { blockId, offset } });
    assert.equal(chapter, 1);
  }
  assert.equal(resolveAnchor(book, { blockId, offset: 1e9 })!.offset, blockText(block).length);
  assert.deepEqual(restorePlace(book, { chapterId: "c_gone", anchor: { blockId, offset: 0 } }).chapter, 1, "the words count more than the chapter");
  assert.equal(restorePlace(book, { chapterId: "c_gone" }).chapter, 0);
});
