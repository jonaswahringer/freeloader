import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { line, PAGE, valid } from "./helpers.ts";

const text = (y: number) => [0, 12, 24].map((down) => line("These words are the running text of the page around it.".padEnd((PAGE.right - PAGE.left) / 5, "x"), y + down));
/** A title in the middle of the page. */
const centred = (title: string, y: number, bold = false) => line(title, y, { bold, x: (PAGE.left + PAGE.right - title.length * 5) / 2 });

async function outline(...pages: PdfLine[][]): Promise<string[]> {
  const engine: PdfEngine = { open: async () => ({ pageCount: pages.length, page: async (i) => ({ ...PAGE, lines: pages[i]!, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const book = valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" }));
  return book.chapters.flatMap((c) => [...(c.title && c.title !== "book" ? [`1 ${c.title}`] : []), ...c.sections.flatMap((s) => (s.title ? [`${s.level + 1} ${s.title}`] : []))]);
}

test("quiet titles: several in capitals and in italics are sections, and the first look stands above the other", async () => {
  const pages = ["THE STARS", "THE PLANETS", "THE MOONS"].map((title, i) => [
    ...text(60), centred(title, 120), ...text(140), line(`What we saw in part ${i + 1}`, 200, { italic: true }), ...text(220),
  ]);
  assert.deepEqual(await outline(...pages), ["1 THE STARS", "2 What we saw in part 1", "1 THE PLANETS", "2 What we saw in part 2", "1 THE MOONS", "2 What we saw in part 3"]);
});

test("quiet titles: one of them, or sentences in italics above a formula, are none", async () => {
  const sentence = (y: number) => [line("Then all of them have the form", y, { italic: true }), line("M = a + b", y + 20, { x: 180 }), ...text(y + 40)];
  const pages = [[...text(60), line("A few words", 120, { italic: true }), ...text(140)], [...text(60), ...sentence(120)], [...text(60), ...sentence(120), ...sentence(240)]];
  assert.deepEqual(await outline(...pages), []);
});

test("titles of one size: those in capitals stand above the others", async () => {
  const title = (words: string, y: number) => line(words, y, { size: 12, bold: true });
  const pages = [[title("THE STARS", 60), ...text(80), title("The large ones", 150), ...text(170)], [title("THE MOONS", 60), ...text(80), title("The small ones", 150), ...text(170)]];
  assert.deepEqual(await outline(...pages), ["1 THE STARS", "2 The large ones", "1 THE MOONS", "2 The small ones"]);
});

test("titles of one size: where the introduction is in small letters, those in capitals are on its level", async () => {
  const title = (words: string, y: number) => line(words, y, { size: 12, bold: true });
  const pages = [[title("Introduction", 60), ...text(80), title("Related work", 150), ...text(170)], [title("METHODS", 60), ...text(80), title("RESULTS", 150), ...text(170)]];
  assert.deepEqual(await outline(...pages), ["1 Introduction", "1 Related work", "1 METHODS", "1 RESULTS"]);
});

test("quiet titles: one can end with a formula or fill most of its line, where others look the same", async () => {
  const title = (words: string, length = words.length) => line(words, 120, { size: 9, bold: true, x: (PAGE.left + PAGE.right - length * 4.5) / 2 });
  const start = title("Further data for", 23);
  const formula = line(" V = 3E", 120, { size: 9, x: start.box.x1 });
  const ended: PdfLine = { box: { ...start.box, x1: formula.box.x1 }, runs: [...start.runs, ...formula.runs] };
  const wide = "The width of the stage between all of the smallest stars of them";
  const titles = ["Data of the stars", "Data of the moons", "Data of the planets", wide].map((words) => title(words));
  const pages = [...titles, ended].map((printed) => [...text(60), printed, ...text(146)]);
  assert.deepEqual(await outline(...pages), ["Data of the stars", "Data of the moons", "Data of the planets", wide, "Further data for V = 3E"].map((words) => `1 ${words}`));
});

test("quiet titles: one in italics is a title where the numbered ones of a level look like it, and no statement", async () => {
  const italic = (words: string, y: number) => line(words, y, { italic: true });
  const section = (number: string, ...lines: PdfLine[]) => [line(number, 60, { bold: true }), ...text(84), ...lines];
  const pages = [
    section("1. STARS", italic("1.1. The large ones", 140), ...text(160), italic("1.2. The small ones", 220), ...text(240)),
    section("2. MOONS", italic("What we can see of them", 140), ...text(160)),
    section("3. PLANETS", italic("Bemerkung 3. Sie haben Monde", 140), ...text(160)),
  ];
  assert.deepEqual(await outline(...pages), ["1 1. STARS", "2 1.1. The large ones", "2 1.2. The small ones", "1 2. MOONS", "2 What we can see of them", "1 3. PLANETS"]);
});

test("quiet titles: those in bold can stand right above their text", async () => {
  const pages = ["The data set", "The names of them", "How they are counted"].map((title) => [...text(60), line(title, 110, { bold: true }), ...text(122)]);
  assert.deepEqual(await outline(...pages), ["1 The data set", "1 The names of them", "1 How they are counted"]);
});

test("quiet titles: names of speakers that come again and again are none", async () => {
  const said = (name: string, y: number) => [line(name, y, { bold: true }), ...text(y + 20)];
  const pages = [0, 1, 2].map(() => [...said("DOCTOR", 60), ...said("NURSE", 140), ...said("DOCTOR", 220)]);
  assert.deepEqual(await outline(...pages), []);
});

test("quiet titles: the same parts below each of several larger titles are titles, and speakers in a little larger type are none", async () => {
  const part = (name: string, y: number, size = 10) => [line(name, y, { bold: true, size }), ...text(y + 20)];
  const recipes = ["Bread", "Soup", "Cake"].map((name) => [line(name, 50, { size: 18, bold: true }), ...text(80), ...part("Ingredients", 150), ...part("Method", 230)]);
  assert.deepEqual(await outline([line("A Book of Recipes", 50, { size: 24, bold: true }), ...text(80)], ...recipes).then((titles) => titles.slice(1)), ["Bread", "Soup", "Cake"].flatMap((name) => [`1 ${name}`, "2 Ingredients", "2 Method"]));
  const turns = ["ANNA", "BEN", "ANNA", "CARL", "BEN", "ANNA"];
  const play = [0, 1].map((n) => turns.slice(n * 3, n * 3 + 3).flatMap((name, i) => part(name, 60 + i * 80, 12)));
  assert.deepEqual(await outline(...play), []);
});

test("titles of one size: one that comes again and again between others makes them no speakers", async () => {
  const names = ["The mill", "Summary", "The river", "Summary", "The sea", "Summary"];
  const pages = [0, 1, 2].map((n) => names.slice(n * 2, n * 2 + 2).flatMap((name, i) => [line(name, 60 + i * 100, { size: 12, bold: true }), ...text(80 + i * 100)]));
  assert.deepEqual(await outline(...pages), names.map((name) => `1 ${name}`));
});

test("titles of one size: a few that come again do not make the others the names of speakers", async () => {
  const names = ["Forecast", "Summary", "Summary", "Notes", "Findings", "Summary", "Notes", "Notes"];
  const title = (words: string, y: number) => line(words, y, { size: 12, bold: true });
  const pages = [0, 2, 4, 6].map((i) => [title(names[i]!, 100), ...text(126), title(names[i + 1]!, 240), ...text(266)]);
  assert.deepEqual(await outline(...pages), names.map((name) => `1 ${name}`));
});
