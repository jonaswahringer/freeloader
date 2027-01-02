import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { blocksOf, line, PAGE, valid } from "./helpers.ts";

/** Words up to the right edge, as in a justified line. */
const fill = (text: string, x = PAGE.left) => text.padEnd((PAGE.right - x) / 5, "x");
const usual = (y: number) => Array.from({ length: 12 }, (_, i) => line(fill("Usual text. "), y + i * 12));

/** The blocks that are no usual text, with a slash between entries and a mark before those inside another one. */
async function read(...pages: PdfLine[][]): Promise<string[]> {
  const engine: PdfEngine = { open: async () => ({ pageCount: pages.length, page: async (i) => ({ ...PAGE, lines: pages[i]!, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const blocks = blocksOf(valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" })));
  return blocks.map((b) => `${b.kind} ${b.items.map((i) => (i.depth ? "> " : "") + i.text.replace(/x{2,}/g, "…")).join(" / ")}`).filter((t) => !t.includes("Usual"));
}

test("lists: entries that open with a dash are a list where their lines hang or another dash follows", async () => {
  const hanging = [line(fill("– The first is long", 56), 100, { x: 56 }), line("and goes on.", 112, { x: 66 }), line("– The second.", 124, { x: 56 })];
  assert.deepEqual(await read([...hanging, ...usual(160)]), ["bulletList The first is long… and goes on. / The second."]);
  assert.deepEqual(await read([line("– One.", 100, { x: 56 }), line("– Two.", 112, { x: 56 }), ...usual(160)]), ["bulletList One. / Two."]);
});

test("lists: what people say to each other after dashes is none", async () => {
  const spoken = [line("– Who is there?", 100, { x: 62 }), line("– Nobody.", 112, { x: 62 }), line("– Then come in.", 124, { x: 62 })];
  assert.ok(!(await read([...usual(200), ...spoken])).some((t) => t.startsWith("bulletList")));
  const long = [line("– Nobody is there.", 100, { x: 62 }), line(fill("– Then come in and tell us", 62), 112, { x: 62 }), line("what you have seen.", 124)];
  assert.ok(!(await read([...usual(200), ...long])).some((t) => t.startsWith("bulletList")));
});

test("lists: a dash in the middle of a sentence or before a source opens none", async () => {
  const sentence = [line(fill("The sea was calm"), 100), line(fill("– as it had been for days"), 112), line("when they left.", 124)];
  const source = line("— A sailor of the north", 150, { x: 200 });
  assert.ok(!(await read([...sentence, source, ...usual(200)])).some((t) => t.startsWith("bulletList")));
});

test("lists: entries with numbers at the edge of the text are a list when they count and their lines hang", async () => {
  const entry = (n: number, y: number) => [line(fill(`${n}. Take the stone`, 52), y, { x: 52 }), line("and throw it.", y + 12, { x: 64 })];
  assert.deepEqual(await read([line("There are two steps:", 88), ...entry(1, 100), ...entry(2, 124), ...usual(160)]), ["paragraph There are two steps:", "numberedList Take the stone… and throw it. / Take the stone… and throw it."]);
  const sentence = [line(fill("They went there in two ways:"), 88), line(fill("1) by sea, as it is"), 100), line(fill("the shortest way, and"), 112), line("2) by land.", 124)];
  assert.equal((await read([...sentence, ...usual(160)])).length, 1);
});

test("lists: an entry goes on below a bold name that is a little smaller", async () => {
  const name = line("– Step 1: Find all of the stones on the shore. ", 100, { x: 56, size: 9.5, bold: true });
  const rest = line("Then", 100, { x: name.box.x1, size: 10 });
  const first: PdfLine = { box: { ...name.box, x1: rest.box.x1 }, runs: [...name.runs, ...rest.runs] };
  assert.deepEqual(await read([first, line("count them.", 112, { x: 66 }), ...usual(160)]), ["bulletList Step 1: Find all of the stones on the shore. Then count them."]);
});

test("lists: a number that opens no count goes on with the entry", async () => {
  const entry = [line(fill("• The stones weigh from 313 to 736 (205–", 56), 100, { x: 56 }), line("990) pounds.", 112, { x: 68 })];
  assert.deepEqual(await read([...entry, ...usual(160)]), ["bulletList The stones weigh from 313 to 736 (205–… 990) pounds."]);
});

test("lists: a new paragraph at the top of the next page is no rest of the last entry", async () => {
  const entries = [line(fill("• One stone is larger than", 56), 544, { x: 56 }), line("the others.", 556, { x: 66 })];
  const top = [line(fill("Here begins a thought", 66), 100, { x: 66 }), line("that is new.", 112)];
  assert.deepEqual(await read([...usual(380), ...entries], [...top, ...usual(160)]), ["bulletList One stone is larger than… the others.", "paragraph Here begins a thought… that is new."]);
});

test("lists: the rest of an entry at the top of the next page belongs to it, also where it is set in far", async () => {
  const entries = [line(fill("1. The first is short", 62), 184, { x: 62 }), line("as this one.", 196, { x: 74 }), line(fill("2. The second goes on", 62), 208, { x: 62 }), line(fill("to the end of the page and", 74), 220, { x: 74 })];
  const rest = [line(fill("onto the next one where it", 74), 40, { x: 74 }), line("ends.", 52, { x: 74 })];
  assert.deepEqual(await read([...usual(30), ...entries], [...rest.map((l) => ({ ...l, runs: l.runs.map((r) => ({ ...r, italic: true })) })), ...usual(80)]), ["numberedList The first is short… as this one. / The second goes on… to the end of the page and… onto the next one where it… ends."]);
});

test("lists: a sentence that goes on with the number one is no list, and below the end of a sentence it is", async () => {
  const page = [line(fill("1. Only the first of them"), 40), line("is meant.", 52), ...usual(80)];
  const above = (text: string) => [...usual(30), line("Here it ends.", 178), line(text, 202)];
  assert.deepEqual(await read(above(fill("Others lie between 0 and")), page), ["paragraph Others lie between 0 and… 1. Only the first of them… is meant."]);
  assert.deepEqual(await read(above("These are the rules."), page), ["paragraph These are the rules.", "numberedList Only the first of them… is meant."]);
});

test("lists: an open entry goes on at the top of the next page, past a note at the foot of this one", async () => {
  const entry = [line(fill("• One stone is larger than", 56), 500, { x: 56 }), line(fill("the others, as is known from", 66), 512, { x: 66 })];
  const note = line("1 The stones are in the north.", 560, { size: 7 });
  const rest = [line(fill("Ada and from others who saw", 66), 40, { x: 66 }), line(fill("Annabella at the sea and in", 66), 52, { x: 66 }), line("the north.", 64, { x: 66 })];
  assert.equal((await read([...usual(330), ...entry, note], [...rest, ...usual(100)])).find((t) => t.startsWith("bulletList")), "bulletList One stone is larger than… the others, as is known from… Ada and from others who saw… Annabella at the sea and in… the north.");
});

test("lists: one entry that asks or calls leaves the others a list", async () => {
  const entries = (...texts: string[]) => [...usual(200), ...texts.map((text, i) => line(`– ${text}`, 100 + i * 12, { x: 62 }))];
  assert.deepEqual(await read(entries("bring water", "bring bread", "do not be late!", "bring a coat")), ["bulletList bring water / bring bread / do not be late! / bring a coat"]);
  assert.deepEqual(await read(entries("What the river is", "Where does it end?", "Who lives there")), ["bulletList What the river is / Where does it end? / Who lives there"]);
});
