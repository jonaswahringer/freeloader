import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, resolveAnchor, type Book } from "@freeloader/core";
import { random, type Random } from "../../core/test/random.ts";
import { pageAt, positionOf, restorePlace, turnPage, type Page, type Piece, type Place } from "../src/index.ts";
import { layOut, markdownBook } from "./helpers.ts";

/** Books made up at random, laid out on pages from a phone's to a large reader's. */
function randomBook(r: Random): Book {
  const text = (count: number) => r.times(count, () => "abcdefghij".slice(0, 1 + r.int(10)) + (r.int(30) ? "" : "😀")).join(" ");
  const block = () => r.pick([
    () => text(1 + r.int(80)), () => text(3), () => `### ${text(2)}`, () => `### ${text(2)}\n\n#### ${text(1)}`, () => `> ${text(1 + r.int(30))}`,
    () => r.times(1 + r.int(6), () => `- ${text(1 + r.int(20))}`).join("\n"),
    () => `\`\`\`\n${r.times(1 + r.int(20), () => (r.int(4) ? text(r.int(6)) : "")).join("\n")}\n\`\`\``,
    () => `| a | b |\n| - | - |\n${r.times(1 + r.int(5), () => `| ${text(1 + r.int(30))} | ${text(1)} |`).join("\n")}`,
  ])();
  // It ends in text, as a last page that holds nothing but a title has no place of its own.
  return markdownBook(r.times(1 + r.int(3), (c) => `# Chapter ${c}\n\n${r.times(1 + r.int(30), block).join("\n\n")}\n\nThe end.`).join("\n\n"));
}
const layout = (r: Random) => [35 + r.int(30), 180 + r.int(220)] as const;

/** The character a position names, in every spelling a page can start with. */
const holds = (pieces: readonly Piece[], page: Page, { blockId, offset }: { blockId: string; offset: number }) => page.slices.some(({ piece, start, end }) => {
  const source = pieces[piece]!.source;
  return source?.blockId === blockId && source.offset + start <= offset && offset <= source.offset + end;
});

test("every character of a chapter is on exactly one page, in order", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed);
    const book = randomBook(r);
    // Also on pages too small for the rules about titles and short ends.
    const { pieces, pages } = layOut(book, 0, 10 + r.int(60), 10 + r.int(300));
    const shown = pieces.map(() => "");
    let last = 0;
    for (const { slices } of pages) for (const { piece, start, end } of slices) {
      assert.ok(piece >= last && start === shown[piece]!.length, `seed ${seed}: piece ${piece} from ${start}`);
      shown[piece] += pieces[piece]!.text.slice(start, end);
      last = piece;
    }
    assert.deepEqual(shown, pieces.map((p) => p.text), `seed ${seed}`);
  }
});

test("a book opens on the page it was left on, and at another text size on the page with the same words", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed);
    const book = randomBook(r);
    const [before, after] = [layout(r), layout(r)];
    let place: Place | null = { chapter: 0, at: { piece: 0, offset: 0 } };
    for (let turned = 0; place; turned++) {
      const { pieces, pages } = layOut(book, place.chapter, ...before);
      const stored = JSON.parse(JSON.stringify(positionOf(book, place, pieces, pages))) as ReturnType<typeof positionOf>;
      const again = restorePlace(book, stored);
      const where = `seed ${seed}, page ${turned}`;
      assert.deepEqual([again.chapter, pageAt(pages, again.at)], [place.chapter, pageAt(pages, place.at)], where);
      if (place.at !== "end" && !pieces[place.at.piece]!.source) {
        assert.ok(again.at !== "end" && again.at.piece <= place.at.piece, `${where}: opens below the title it was left on`);
      }
      // Storing it once more, as the screen does when a book opens, doesn't move it.
      assert.deepEqual(positionOf(book, again, pieces, pages), stored, where);

      const other = layOut(book, place.chapter, ...after);
      const page = other.pages[pageAt(other.pages, again.at)]!;
      const above = pieces.findIndex((p) => p.source?.blockId === stored.anchor!.blockId);
      const titled = stored.anchor!.offset === 0 && page.slices.some((s) => s.piece < above && !pieces[s.piece]!.source);
      assert.ok(titled || holds(other.pieces, page, stored.anchor!), `${where}: the words are on another page`);
      place = turnPage(place, pages, "forward", book.chapters.length);
    }
  }
});

test("turning through a book and back shows every page once each way", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const r = random(seed);
    const book = randomBook(r);
    const size = layout(r);
    const chapters = book.chapters.map((_, c) => layOut(book, c, ...size).pages);
    const walk = (from: Place, direction: "forward" | "back") => {
      const seen: string[] = [];
      for (let place: Place | null = from; place; place = turnPage(place, chapters[place.chapter]!, direction, chapters.length)) seen.push(`${place.chapter}/${pageAt(chapters[place.chapter]!, place.at)}`);
      return seen;
    };
    const all = chapters.flatMap((pages, c) => pages.map((_, p) => `${c}/${p}`));
    assert.deepEqual(walk({ chapter: 0, at: { piece: 0, offset: 0 } }, "forward"), all, `seed ${seed}`);
    assert.deepEqual(walk({ chapter: chapters.length - 1, at: "end" }, "back"), all.toReversed(), `seed ${seed}`);
  }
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
  assert.deepEqual(restorePlace(book, { chapterId, anchor: { blockId: "b_gone", offset: 4 } }), { chapter: 1, at: { piece: 0, offset: 0 } });
  assert.deepEqual(restorePlace(book, { chapterId: "c_gone", anchor: { blockId, offset: 0 } }).chapter, 1, "the words count more than the chapter");
  assert.equal(restorePlace(book, { chapterId: "c_gone" }).chapter, 0);
});
