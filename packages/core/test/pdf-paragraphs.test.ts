import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { blocksOf, line, PAGE, valid } from "./helpers.ts";

/** Words up to an edge, as in a justified line. */
const fill = (text: string, x = PAGE.left, right = PAGE.right) => text.padEnd((right - x) / 5, "x");

async function read(...lines: PdfLine[]): Promise<string[]> {
  const usual = Array.from({ length: 12 }, (_, i) => line(fill("Usual text. "), 400 + i * 12));
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ ...PAGE, lines: [...lines, ...usual], graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const blocks = blocksOf(valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" })));
  return blocks.slice(0, -1).map((b) => `${b.kind} ${blockText(b).replace(/x{2,}/g, "…")}`);
}

test("paragraphs: a sentence goes on below a line that ends a little early, or under an indent", async () => {
  assert.deepEqual(await read(line(fill("One sentence that").slice(0, -4), 100), line("goes on here.", 112), line("Another one.", 124)), ["paragraph One sentence that… goes on here.", "paragraph Another one."]);
  assert.deepEqual(await read(line(fill("One sentence that"), 100), line("goes on here.", 112, { x: 62 })), ["paragraph One sentence that… goes on here."]);
});

test("paragraphs: below a full line that ends no sentence, a name or a sign goes on with it", async () => {
  assert.deepEqual(await read(line(fill("This was first shown by"), 100), line("Ada, and then by others.", 112, { x: 62 })), ["paragraph This was first shown by… Ada, and then by others."]);
});

test("paragraphs: a limit or a denominator between two lines cuts nothing", async () => {
  assert.deepEqual(await read(line(fill("All sums over the numbers"), 100), line("n+1", 107, { size: 7, x: 20 }), line("are finite.", 112)), ["paragraph All sums over the numbers… n+1 are finite."]);
});

test("paragraphs: a justified block that is set in from both sides is text and no verse", async () => {
  const [x, right] = [90, 300];
  const block = ["The block opens", "and has a few", "lines as long as", "each other"].map((text, i) => line(fill(text, x, right), 100 + i * 12, { x }));
  assert.deepEqual(await read(...block, line("until it ends.", 148, { x })), ["paragraph The block opens… and has a few… lines as long as… each other… until it ends."]);
});

test("paragraphs: small limits below a sum push the next line down and cut nothing", async () => {
  const limit = line("g∈G", 113, { size: 7, x: 140 });
  assert.deepEqual(await read(line(fill("The number is equal to the sum"), 100), limit, line("Σ over them, which is one.", 123)), ["paragraph The number is equal to the sum… g∈G Σ over them, which is one."]);
  assert.equal((await read(line(`${fill("The number is equal to the sum").slice(0, -1)}.`, 100), limit, line("Here is another thought.", 123))).length, 2);
});

test("paragraphs: an accent that is drawn last does not make a full line short", async () => {
  const full = line(fill("This theory has a field and we"), 100);
  const accent = line("ˆ", 99, { x: 100 }).runs[0]!;
  assert.deepEqual(await read({ ...full, runs: [...full.runs, accent] }, line("Look at it.", 112)).then((t) => t.length), 1);
});

test("paragraphs: a line with a wide space or a hair smaller stays in its set-in block", async () => {
  const [x, right] = [90, 300];
  const wide = line(fill("lines", x, 180), 124, { x });
  const block = [line(fill("The block opens", x, right), 100, { x }), line(fill("and has a few", x, right), 112, { x }), { ...wide, box: { ...wide.box, x1: right }, runs: [...wide.runs, line(fill("as long", 200, right), 124, { x: 200 }).runs[0]!] }, line(fill("as each other", x, right), 136, { x })];
  const texts = await read(...block, line("until it ends.", 148, { x }));
  assert.equal(texts.length, 1);
  assert.match(texts[0]!, /^paragraph The block opens.*until it ends\.$/);
});

test("paragraphs: a proof that ends with a box at the edge is not run into the next one", async () => {
  assert.equal((await read(line(`${fill("This is what was to be shown").slice(0, -3)}. □`, 100), line("The next thought is another.", 117))).length, 2);
  assert.equal((await read(line(fill("This goes on over a wider gap until"), 100), line("Ada says so.", 117))).length, 1);
});

test("paragraphs: a line in italics set in below an open one is no quote", async () => {
  const hanging = [line(fill("(1) The first of them is large, and so"), 100, { italic: true }), line("are all the others.", 112, { x: 72, italic: true })];
  assert.deepEqual(await read(...hanging), ["paragraph (1) The first of them is large, and so… are all the others."]);
});

test("paragraphs: a small name over a sign in the next line cuts nothing", async () => {
  const lines = [line(fill("There is a map that goes from one"), 100), line("ind", 114, { size: 7, x: 200 }), line("to the other and back.", 120)];
  assert.equal((await read(...lines)).length, 1);
});

test("paragraphs: a marked point whose further lines are set in is one paragraph, also below the end of a sentence", async () => {
  assert.deepEqual(await read(line(`(1) ${"x".repeat(43)} of the sky.`, 100), line("Ada has drawn them.", 112, { x: 68 }), line("(2) The others.", 124)), ["paragraph (1) … of the sky. Ada has drawn them.", "paragraph (2) The others."]);
});

test("paragraphs: an abbreviation at the end of a line ends no sentence", async () => {
  assert.equal((await read(line(`${"x".repeat(44)} as Lovelace et al.`, 100), line("(1984) showed first.", 112, { x: 62 }))).length, 1);
  assert.equal((await read(line(`${"x".repeat(44)} as Lovelace sees.`, 100), line("(1984) showed first.", 112, { x: 62 }))).length, 2);
});

test("paragraphs: tall brackets push the next line down and cut nothing", async () => {
  const after = (text: string) => read(line(fill(text), 100), line("Ada says it is so.", 122));
  assert.equal((await after("It is enough to look at the \uFFFD 0 1 \uFFFD and"))?.length, 1);
  assert.equal((await after("It is enough to look at the numbers and"))?.length, 2);
});

test("paragraphs: no paragraph ends with a comma near the edge", async () => {
  const first = (end: string) => line(`${"x".repeat(48)}${end}`, 100);
  assert.equal((await read(first(" the sun,"), line("Ada, and the moon.", 112))).length, 1);
  assert.equal((await read(first(" the sun."), line("Ada has the moon.", 112))).length, 2);
});

test("paragraphs: words in italics that are a little smaller go on in the next line", async () => {
  const join = (...parts: PdfLine[]): PdfLine => ({ box: { ...parts[0]!.box, x1: parts.at(-1)!.box.x1 }, runs: parts.flatMap((p) => p.runs) });
  const start = line("When they walk there, they often wonder ", 100);
  const words = line("if there are stones on", 100, { size: 9, italic: true, x: start.box.x1 });
  const rest = line("the shore and who has put all of them there", 112, { size: 9, italic: true });
  assert.equal((await read(join(start, words), join(rest, line(" [1].", 112, { x: rest.box.x1 })))).length, 1);
});

test("paragraphs: an accent drawn apart from its letter does not cut the line it stands in", async () => {
  const [start, end] = [line("The first of them is the large", 112), line("W which is one of the numbers.", 112, { x: 215 })];
  const texts = await read(line(fill("There are two of these, as we have seen."), 100), line("ˆ", 109.5, { x: 216 }), start, end);
  assert.equal(texts.length, 1);
  assert.match(texts[0]!, /is the large .*W which is one/);
});

test("paragraphs: an abstract below the places of work is whole, and its lines end at its own edge", async () => {
  const [x, right] = [60, 325];
  const places = ["Department of Words, Oxford", "Institute of Letters, Ghent", "Centre for Books, Berlin"].map((text, i) => line(text, 60 + i * 12, { x: 105 + i }));
  const text = [["We show that words", 72], ["of any kind can be joined as in T51. CAE-", x], ["T5 does so as well and", x], ["has the same meaning in", x], ["all", x]] as const;
  const abstract = text.map(([words, from], i) => line(i === 4 ? "of them." : i === 1 ? words.padStart((right - from) / 5, "x") : fill(words, from, right), 114 + i * 12, { x: from }));
  assert.deepEqual((await read(...places, ...abstract)).slice(1), ["paragraph We show that words… …of any kind can be joined as in T51. CAE-T5 does so as well and… has the same meaning in… of them."]);
});

test("paragraphs: a divided word goes on in the next line, also with a capital and far from the edge", async () => {
  assert.deepEqual(await read(line("This was first shown by Benjamin-", 100), line(fill("Bona and by others in the same"), 112), line("way.", 124)), ["paragraph This was first shown by Benjamin-Bona and by others in the same… way."]);
});

test("paragraphs: a sentence below a full line that is set in just as far opens no new paragraph", async () => {
  const end = (text: string, x: number) => `${fill(text, x).slice(0, -1)}.`;
  assert.deepEqual(await read(line("Here is one more.", 76), line(fill("4) The fourth way is known to"), 100), line(end("all", 68), 112, { x: 68 }), line("Ada knows it as well.", 124, { x: 68 })), ["paragraph Here is one more.", "paragraph 4) The fourth way is known to… all…. Ada knows it as well."]);
  // A marker that stands out to the left is the next point all the same.
  const points = [line(fill("(a) The first way is known to"), 100), line("all.", 112, { x: 68 }), line(fill("Ada knows it as well and", 68), 124, { x: 68 }), line(end("so do", 68), 136, { x: 68 }), line("(b) The others.", 148)];
  assert.deepEqual(await read(...points), ["paragraph (a) The first way is known to… all.", "paragraph Ada knows it as well and… so do….", "paragraph (b) The others."]);
});

test("paragraphs: the number one below a sign at the end of a full line is no list", async () => {
  assert.deepEqual(await read(line(`${fill("All shares together are").slice(0, -2)} =`, 100), line("1. This holds.", 112)), ["paragraph All shares together are… = 1. This holds."]);
});

test("paragraphs: the next marker below a full line that ends a sentence opens a new paragraph", async () => {
  const end = (text: string) => `${fill(text).slice(0, -1)}.`;
  assert.equal((await read(line(end("(a) The first is so"), 100), line(end("(b) The second as well"), 112), line("(c) The third is not.", 124))).length, 3);
  assert.equal((await read(line(end("The first is (a) and so"), 100), line("(b) is the second of them.", 112))).length, 1);
  assert.equal((await read(line(fill("(a) This is so because of"), 100), line("(b) which is the second.", 112))).length, 1);
});

test("paragraphs: a title in bold or italics at the start of a line opens a new paragraph below a full line", async () => {
  const end = line(`${fill("This is the last sentence").slice(0, -1)}.`, 100);
  const titled = (title: string, text: string, style: "bold" | "italic") => {
    const [first, rest] = [line(title, 112, { [style]: true }), line(text, 112, { x: 60 + (title.length + 1) * 5 })];
    return { ...first, box: { ...first.box, x1: rest.box.x1 }, runs: [...first.runs, ...rest.runs] };
  };
  for (const style of ["bold", "italic"] as const) assert.equal((await read(end, titled("Search of regions.", "The others do that as well.", style))).length, 2);
  assert.equal((await read(end, titled("Nature", "is where it stands.", "italic"))).length, 1);
});

test("paragraphs: what hangs from a line that is set in itself belongs to it", async () => {
  const places = [line("1 Department of Books, Ghent", 88, { x: 62 }), line("2 Department of Words, University of the East Country", 100, { x: 62 }), line("Literature, Oxford", 112, { x: 74 }), line("3 Centre of Signs, Basel", 124, { x: 62 })];
  assert.deepEqual(await read(...places), ["paragraph 1 Department of Books, Ghent", "paragraph 2 Department of Words, University of the East Country Literature, Oxford", "paragraph 3 Centre of Signs, Basel"]);
});

test("paragraphs: two or three lines set in that reach to the edge are one paragraph", async () => {
  const x = 75;
  assert.deepEqual(await read(line(fill("It begins with a word", x), 100, { x }), line(`${fill("Annabella has said", x).slice(0, -1)}.`, 112, { x }), line("Then it ends.", 124, { x })), ["paragraph It begins with a word… Annabella has said…. Then it ends."]);
});
