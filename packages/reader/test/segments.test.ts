import assert from "node:assert/strict";
import { test } from "node:test";
import { chapterPieces, segments } from "../src/index.ts";
import { markdownBook } from "./helpers.ts";

const [, paragraph] = chapterPieces(markdownBook("# T\n\nplain **bold *both*** `code` end").chapters[0]!);
const shape = (start: number, end: number) => segments(paragraph!, start, end).map((s) => [s.text, ...s.styles].join("|"));

test("text is cut where its style changes", () => {
  assert.deepEqual(shape(0, paragraph!.text.length), ["plain ", "bold |strong", "both|strong|emphasis", " ", "code|code", " end"]);
});

test("a link brings its address, also when it is styled or cut by a page", () => {
  const [, linked] = chapterPieces(markdownBook("# T\n\nSee [the *best* page](https://x.org/a) or [this](#t).").chapters[0]!);
  const seen = segments(linked!, 6, linked!.text.length).filter((s) => s.styles.includes("link")).map((s) => [s.text, s.href]);
  assert.deepEqual(seen, [["e ", "https://x.org/a"], ["best", "https://x.org/a"], [" page", "https://x.org/a"], ["this", undefined]]);
});

test("a page break inside a style keeps the style on both pages", () => {
  assert.deepEqual(shape(0, 8), ["plain ", "bo|strong"]);
  assert.deepEqual(shape(8, 13), ["ld |strong", "bo|strong|emphasis"]);
  assert.deepEqual(shape(3, 3), []);
});
