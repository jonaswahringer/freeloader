import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { blockText, bookJsonSchema, importMarkdownFile, InvalidBookError, parseBook, resolveAnchor, validateBook, type Book } from "../src/index.ts";
import { blocksOf, file, valid } from "./helpers.ts";

const SOURCE = `# A Book

## One

First paragraph.

Repeated line.

Repeated line.

- alpha
- beta 😀 gamma

## Two

Last **bold** paragraph.

| a | b |
| - | - |
| 1 | 2 |
`;
const make = (text = SOURCE) => valid(importMarkdownFile(file("book.md", text)));

test("the committed JSON Schema matches the code", () => {
  const committed = JSON.parse(readFileSync(new URL("../schema/book.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(committed, JSON.parse(JSON.stringify(bookJsonSchema())), "run: bun run schema");
});

test("importing the same source again gives the same book, byte for byte", () => {
  assert.equal(JSON.stringify(make()), JSON.stringify(make()));
});

test("a book survives JSON", () => {
  assert.deepEqual(parseBook(JSON.parse(JSON.stringify(make()))), make());
});

test("an edit changes the id of the edited block only", () => {
  const before = blocksOf(make());
  const after = blocksOf(make(SOURCE.replace("First paragraph.", "New opening.\n\nFirst paragraph, edited.")));
  const kept = new Set(after.map((b) => b.id));
  assert.deepEqual(before.filter((b) => !kept.has(b.id)).map(blockText), ["First paragraph."]);
});

test("moving a block to another chapter keeps its id", () => {
  const id = (book: Book, text: string) => blocksOf(book).find((b) => blockText(b) === text)!.id;
  const moved = make(SOURCE.replace("First paragraph.\n\n", "").replace("## Two\n", "## Two\n\nFirst paragraph.\n"));
  assert.equal(id(moved, "First paragraph."), id(make(), "First paragraph."));
});

test("repeated text gets different ids, and the first keeps the plain one", () => {
  const ids = (book: Book) => blocksOf(book).filter((b) => blockText(b) === "Repeated line.").map((b) => b.id);
  const both = ids(make());
  assert.equal(new Set(both).size, 2);
  assert.deepEqual(ids(make(SOURCE.replace("Repeated line.\n\n", ""))), [both[0]]);
});

test("ids do not change between releases", () => {
  // Stored notes point at these. If this fails, readers lose their anchors.
  assert.deepEqual(blocksOf(make()).slice(0, 3).map((b) => b.id), ["b_7732d3ded7bb533c", "b_a09781f57b633447", "b_3f84d0b1ebb049ad"]);
});

test("anchors count UTF-16 units and are found again after a re-import", () => {
  const list = blocksOf(make()).find((b) => b.kind === "bulletList")!;
  const offset = blockText(list).indexOf("gamma");
  assert.equal(offset, "alpha\nbeta 😀 ".length);
  const place = resolveAnchor(make(SOURCE.replace("First", "1st")), { blockId: list.id, offset })!;
  assert.equal(blockText(place.block).slice(place.offset), "gamma");
  assert.equal(resolveAnchor(make(), { blockId: "b_gone", offset: 0 }), null);
});

test("validation names the place and the rule", () => {
  const broken = (change: (book: any) => void) => {
    const book = structuredClone(make()) as any;
    change(book);
    return validateBook(book).map((p) => `${p.path}: ${p.message}`).join("\n");
  };
  const block = (book: any, kind: string) => blocksOf(book).find((b) => b.kind === kind) as any;
  assert.match(broken((b) => (b.chapters[0].sections[0].blocks[1].id = b.chapters[0].sections[0].blocks[0].id)), /blocks\.1: duplicate id/);
  assert.match(broken((b) => (block(b, "table").items[0].cells[1].end = 99)), /cell ends at 99, past the text/);
  assert.match(broken((b) => delete block(b, "table").items[0].cells), /every table row has them/);
  assert.match(broken((b) => (block(b, "bulletList").items[1].spans = [{ type: "strong", start: 6, end: 9 }])), /surrogate pair/);
  assert.match(broken((b) => (block(b, "bulletList").items[1].spans = [{ type: "link", start: 0, end: 2, target: "nowhere" }])), /nowhere does not exist/);
  assert.match(broken((b) => (block(b, "paragraph").kind = "poem")), /blocks\.0\.kind/);
  assert.match(broken((b) => (b.extra = 1)), /extra/);
  assert.match(broken((b) => (block(b, "paragraph").language = "swift")), /only code/);
});

test("a picture belongs to a caption or an equation, and every picture is shown", () => {
  const book = make();
  const block = book.chapters.flatMap((c) => c.sections.flatMap((s) => s.blocks)).find((b) => b.kind === "paragraph")!;
  const picture = { type: "image/svg+xml" as const, data: "<svg/>", width: 10, height: 4 };
  const problems = (kind: "caption" | "paragraph", shown: string | undefined, pictures?: Book["pictures"]) => {
    const copy = structuredClone({ ...book, ...(pictures ? { pictures } : {}) });
    const same = copy.chapters.flatMap((c) => c.sections.flatMap((s) => s.blocks)).find((b) => b.id === block.id)!;
    Object.assign(same, { kind, ...(shown ? { picture: shown } : {}) });
    return validateBook(copy).map((p) => p.message);
  };
  assert.deepEqual(problems("caption", "p_1", { p_1: picture }), []);
  assert.deepEqual(problems("paragraph", "p_1", { p_1: picture }), ["only an equation or a caption has a picture"]);
  assert.deepEqual(problems("caption", "p_1"), ["picture p_1 does not exist"]);
  assert.deepEqual(problems("caption", undefined, { p_1: picture }), ["no block shows this picture"]);
});

test("a book from before there were pictures still opens", () => {
  assert.deepEqual(parseBook({ ...make(), formatVersion: 1 }), make());
});

test("a book from a newer format is refused by name", () => {
  assert.throws(() => parseBook({ ...make(), formatVersion: 3 }), (e: Error) => e instanceof InvalidBookError && /version 3 is not supported/.test(e.message));
  assert.throws(() => parseBook(null), InvalidBookError);
});

test("text that looks like a numbered copy of other text still gets its own id", () => {
  make("x\n\nx\n\nx|2\n\nx|2\n\nx|2|2\n\nx");
  assert.deepEqual(blocksOf(make("x\n\nx\n\ny")).map((b) => b.id), blocksOf(make("x\n\nx\n\ny\n\nx|2")).map((b) => b.id).slice(0, 3), "the ids of the others stay");
});
