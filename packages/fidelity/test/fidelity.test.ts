import assert from "node:assert/strict";
import { test } from "node:test";
import { compare } from "../src/compare.ts";
import { canonical, type Outline } from "../src/expected.ts";
import { scoreAll } from "../src/score.ts";

/** Every page of every PDF is read, which takes a while on a busy computer. */
const SLOW = { timeout: 60_000 };
let scored: ReturnType<typeof scoreAll> | undefined;

test("the test PDFs come out exactly as reviewed", SLOW, async () => {
  const results = await (scored ??= scoreAll());
  assert.equal(results.length, 4);
  for (const r of results) assert.deepEqual(r.mismatches, [], r.source);
});

test("importing a PDF twice gives the same block ids", SLOW, async () => {
  const ids = (results: Awaited<ReturnType<typeof scoreAll>>) => results.map((r) => r.book.chapters.flatMap((c) => c.sections.flatMap((s) => s.blocks.map((b) => b.id))));
  assert.deepEqual(ids(await (scored ??= scoreAll())), ids(await scoreAll()));
});

test("the scorer notices what a reader would", () => {
  const outline = (...parts: Partial<Outline["parts"][number]>[]): Outline => ({
    title: "T", author: "A",
    parts: parts.map((p) => ({ type: "block", page: 1, kind: "paragraph", items: [], ...p })),
  });
  const text = (t: string) => ({ items: [{ text: canonical(t) }] });
  const good = outline(text("One <strong>bold</strong> word here"), text("Second paragraph of text"));
  const what = (actual: Outline) => compare(good, actual).mismatches.map((m) => m.what).join("\n");
  assert.equal(what(good), "");
  assert.match(what(outline(text("One bold word here"), good.parts[1]!)), /<strong>/);
  assert.match(what(outline(good.parts[0]!)), /^missing paragraph: Second/);
  assert.match(what(outline(...good.parts, text("Page 7"))), /^extra paragraph: Page 7/);
  assert.match(what(outline(good.parts[0]!, { ...good.parts[1]!, kind: "quote" })), /kind paragraph read as quote/);
  assert.match(what(outline(good.parts[0]!, { ...good.parts[1]!, page: 2 })), /page 1 read as 2/);
});

test("the order tags are nested in and the style of spaces do not matter", () => {
  assert.equal(canonical("<em><strong>a </strong></em>b"), canonical("<strong><em>a</em></strong> b"));
  assert.equal(canonical("1 &lt; 2 &amp; 3"), "1 &lt; 2 &amp; 3");
});
