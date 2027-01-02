import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type PdfEngine, type PdfLine } from "../src/index.ts";
import { line, PAGE, valid } from "./helpers.ts";

const full = (text: string, y: number): PdfLine => line(text.padEnd(60, " word"), y);
const bold = (text: string, y: number): PdfLine => line(text, y, { bold: true });

/** The titles of a page, those of sections inside a chapter set in. */
async function titles(lines: PdfLine[]): Promise<string[]> {
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ ...PAGE, lines, graphics: [] }), drawing: async () => "<svg/>", close: () => {} }) };
  const book = valid(await importPdf(new Uint8Array([1]), engine, { name: "book.pdf" }));
  return book.chapters.flatMap((c) => [c.title ?? "", ...c.sections.filter((s) => s.title).map((s) => `  ${s.title}`)]);
}

/** Three sections in bold, with lines after the title of the second. */
const paper = (names: [string, string, string], middle: PdfLine[]): PdfLine[] => [
  bold(names[0], 60), full("The first text", 84), full("goes on", 96), bold(names[1], 130), ...middle,
  bold(names[2], 400), full("The last text", 424), full("goes on", 436),
];
const names: [string, string, string] = ["1. Introduction", "2. Methods", "3. Results"];

test("headings: a title right below another one is its own", async () => {
  const found = await titles(paper(names, [bold("2.1. Samples", 143.5), full("All of them", 170), full("were new", 182)]));
  assert.ok(found.includes("  2.1. Samples"), found.join(" | "));
});

test("headings: a title can open with a sign and a hyphen", async () => {
  const found = await titles(paper(names, [full("Some text", 154), full("goes on", 166), bold("2.1. h-spherical waves", 200), full("They are", 224), full("round", 236)]));
  assert.ok(found.includes("  2.1. h-spherical waves"), found.join(" | "));
});

test("headings: below titles in capitals, the same type in small letters is a title too where it stands apart", async () => {
  const capitals: [string, string, string] = ["1. INTRODUCTION", "2. METHODS", "3. RESULTS"];
  const small = (gap: number) => titles(paper(capitals, [full("Some text", 154), full("goes on", 166), bold("Samples of water", 166 + gap), full("They are", 166 + 2 * gap), full("clear", 178 + 2 * gap)]));
  assert.ok((await small(24)).includes("  Samples of water"));
  assert.ok(!(await small(13)).includes("  Samples of water"));
});

test("headings: a name within a bold title can be in type of its own", async () => {
  const runs = [bold("2. Our ", 130), line("Click and Move", 130, { x: 85, size: 9 }), bold(" case", 130)].flatMap((l) => l.runs);
  const title: PdfLine = { ...line("2. Our Click and Move case", 130), runs };
  const found = await titles(paper(names, []).map((l) => (l.box.y1 === title.box.y1 ? title : l)));
  assert.deepEqual(found.map((t) => t.trim()), ["1. Introduction", "2. Our Click and Move case", "3. Results"]);
});

test("headings: a usual title in the middle of an empty stretch needs no type of its own", async () => {
  const middle = (y: number) => line("Acknowledgement", y, { x: 162.5 });
  const end = (y: number) => [full("We thank all", y), full("of them", y + 12)];
  assert.ok((await titles([...paper(names, []), middle(470), ...end(494)])).includes("Acknowledgement"));
  assert.ok(!(await titles([...paper(names, []), middle(448), ...end(460)])).includes("Acknowledgement"));
});

/** A title in small capitals whose number is a cell of its own. */
function smallCapitals(number: string, title: string, y: number): PdfLine[] {
  const words = title.split(" ");
  let x = 120;
  const runs = words.flatMap((word) => {
    const [first, rest] = [line(word[0]!, y, { size: 10, x }), line(`${word.slice(1)} `, y, { size: 8, x: x + 5 })];
    x = rest.box.x1;
    return [...first.runs, ...rest.runs];
  });
  return [line(number, y, { x: 90 }), { box: { x0: 120, x1: x, y0: y - 10, y1: y + 3 }, runs }];
}

test("headings: titles in small capitals are alike, however many words they have", async () => {
  const found = await titles([
    ...smallCapitals("I.", "INTRODUCTION", 60), full("The first text", 84), full("goes on", 96),
    ...smallCapitals("II.", "RELATED WORK", 130), full("Some text", 154), full("goes on", 166), line("A. Of our own", 200, { italic: true }), full("They are", 224), full("many", 236), line("B. Of others", 270, { italic: true }), full("They are", 294), full("more", 306),
    ...smallCapitals("III.", "RESULTS", 340), full("The last text", 364), full("goes on", 376),
  ]);
  assert.deepEqual(found.filter(Boolean), ["I. INTRODUCTION", "II. RELATED WORK", "  A. Of our own", "  B. Of others", "III. RESULTS"]);
});

test("headings: words in bold that open several paragraphs are the smallest titles", async () => {
  const opening = (title: string, y: number): PdfLine => {
    const first = bold(title, y);
    const rest = line(" We use the following".padEnd((PAGE.right - first.box.x1) / 5, "x"), y, { x: first.box.x1 });
    return { box: { ...first.box, x1: rest.box.x1 }, runs: [...first.runs, ...rest.runs] };
  };
  const paragraphs = (...openings: string[]) => openings.flatMap((title, i) => [opening(title, 160 + i * 40), full("and go on", 172 + i * 40)]);
  assert.ok((await titles(paper(names, paragraphs("Data sets", "Features", "Training")))).includes("  Data sets"));
  assert.ok(!(await titles(paper(names, paragraphs("Data sets")))).includes("  Data sets"));
});

test("headings: a few words in bold alone on their line are a title, and the label of a figure is none", async () => {
  const alone = (text: string) => titles(paper(names, [full("Some text", 154), full("goes on", 166), line(text, 200, { bold: true, size: 9.5 }), full("They are", 224), full("clear", 236)]));
  assert.ok((await alone("Samples of water")).includes("  Samples of water"));
  assert.ok(!(await alone("Figure 1")).some((t) => t.includes("Figure")));
});

test("headings: points in a list with a plain number and a bold name are none, and neither are names after a dash or labels", async () => {
  const point = (text: string, name: string, y: number): PdfLine => { const first = line(text, y); const rest = line(name, y, { bold: true, x: first.box.x1 }); return { box: { ...first.box, x1: rest.box.x1 }, runs: [...first.runs, ...rest.runs] }; };
  const label = (y: number): PdfLine => { const first = bold("Speed and size", y); const rest = line(" are what we look at in the", y, { x: first.box.x1 }); return { box: { ...first.box, x1: rest.box.x1 }, runs: [...first.runs, ...rest.runs] }; };
  const found = await titles(paper(names, [full("Some text", 154), point("3. ", "Encoder", 180), full("reads", 192), point("– ", "Price mode", 216), full("writes", 240), label(270), full("end", 290)]));
  assert.deepEqual(found.filter((t) => t), names);
});

test("headings: names with the signs of their notes are no title, in a document without numbers", async () => {
  const large = (text: string, y: number) => line(text, y, { size: 14 });
  const found = await titles([large("The Stars Above", 60), large("Ann Lee1, Bo Yang2∗, Cy Fox1", 90), full("The text", 130), full("goes on", 142)]);
  assert.ok(!found.some((t) => t.includes("Lee")), found.join(" | "));
});

test("headings: after a number with several parts a title can be a short sign", async () => {
  const found = await titles(paper(names, [bold("2.1. 46Sc", 154), full("It decays", 178), full("fast", 190), bold("2.2. 7Be", 224), full("It decays", 248), full("slowly", 260)]));
  assert.ok(found.includes("  2.1. 46Sc") && found.includes("  2.2. 7Be"), found.join(" | "));
});

test("headings: one sentence that opens with a letter in the type of the text is no title", async () => {
  const found = await titles([...paper(names, [full("Some text", 154), line("A Dynkin diagram has nodes", 190), full("Some text", 226)])]);
  assert.ok(!found.some((t) => /Dynkin/.test(t)), found.join(" | "));
});

test("headings: a title like the known ones can end with a full stop where it is larger than the text", async () => {
  const large = (text: string, y: number): PdfLine => line(text, y, { bold: true, size: 13 });
  const found = await titles([large("1 Introduction", 60), full("The first text", 90), full("goes on", 102), large("2 Methods", 140), full("Some text", 170), full("goes on", 182),
    large("Thanks to all.", 230), full("They helped", 260), full("a lot", 272), large("3 Results", 310), full("The last text", 340), full("goes on", 352)]);
  assert.ok(found.some((t) => t.trim() === "Thanks to all."), found.join(" | "));
});

test("headings: a theorem right below a title in italics is no part of it", async () => {
  const italic = (text: string, y: number) => line(text, y, { italic: true });
  const found = await titles(paper(["I. FIRST", "II. SECOND", "III. THIRD"], [
    full("Some text", 154), full("goes on", 166), italic("A. The large ones", 200), full("They are", 215), full("round", 227),
    italic("B. The small ones", 260), italic("Theorem 1. Given a small one, it can be", 274), full("seen as well", 286),
  ]));
  assert.ok(found.includes("  B. The small ones"), found.join(" | "));
});

test("headings: parts of an appendix are counted from the first one again", async () => {
  const italic = (text: string, y: number) => line(text, y, { italic: true });
  const text = (y: number) => [full("Some text", y), full("goes on", y + 12)];
  const found = await titles([
    bold("I. FIRST", 60), ...text(84), bold("II. SECOND", 130), ...text(154), italic("A. The large ones", 200), ...text(224), italic("B. The small ones", 260), ...text(284),
    bold("APPENDIX", 330), italic("A. Names of the stars", 354), ...text(378), italic("B. Names of the moons", 420), ...text(444),
  ]);
  assert.deepEqual(found.filter((t) => t.startsWith("  ")), ["  A. The large ones", "  B. The small ones", "  A. Names of the stars", "  B. Names of the moons"]);
});

test("headings: a title in small capitals stays one where only its number is larger, or a Greek letter is in it", async () => {
  const capitals = (number: string, title: string, y: number): PdfLine => {
    const start = line(number, y, { size: 10 });
    const rest = line(title, y, { size: 8, x: start.box.x1 });
    return { box: { ...start.box, x1: rest.box.x1 }, runs: [...start.runs, ...rest.runs] };
  };
  const text = (y: number) => [full("Some text", y), full("goes on", y + 12)];
  const found = await titles([
    capitals("I. F", "IRST ONE", 60), ...text(84), capitals("II. S", "ECOND ONE", 130), ...text(154), capitals("III. ", "RESULTS", 200), ...text(224), capitals("IV. O", "F τ-DECAYS", 270), ...text(294),
  ]);
  assert.deepEqual(found.filter((t) => /^[IV]+\./.test(t)), ["I. FIRST ONE", "II. SECOND ONE", "III. RESULTS", "IV. OF τ-DECAYS"]);
});

test("headings: an entry with only its number in bold is no title", async () => {
  const entry = (number: string, text: string, y: number): PdfLine => {
    const [start, rest] = [bold(number, y), line(text, y, { x: PAGE.left + number.length * 5 })];
    return { box: { ...start.box, x1: rest.box.x1 }, runs: [...start.runs, ...rest.runs] };
  };
  const entries = ["1.", "2.", "3.", "4."].map((number, i) => entry(number, ` Stone, A. The order of the stars ${number}`, 200 + i * 28));
  const text = Array.from({ length: 8 }, (_, i) => full("Some text", 60 + i * 12));
  assert.deepEqual(await titles([...text, line("References", 176, { bold: true, size: 12 }), ...entries]), ["book", "References"]);
});

test("headings: a title in capitals in the middle needs no white between it and smaller print", async () => {
  const text = (y: number) => [full("Some text", y), full("goes on", y + 12)];
  const words = (title: string, y: number) => line(title, y, { size: 8, x: 200 - title.length * 2 });
  const found = await titles([line("Words: stars, moons", 60, { size: 9 }), words("I. INTRODUCTION", 72), ...text(88), words("II. METHODS", 130), ...text(146), words("III. RESULTS", 190), ...text(206)]);
  assert.deepEqual(found.filter((t) => /^I+\./.test(t)), ["I. INTRODUCTION", "II. METHODS", "III. RESULTS"]);
});

test("headings: words in bold right above a paragraph are none in the size that a part of the text is set in, such as an appendix", async () => {
  const large = (text: string, y: number, isBold = false) => line(text, y, { size: 12, bold: isBold });
  const appendix = [large("This part is set in larger type than the others", 470), large("and it goes on for a few lines", 484), large("A look at the sides", 512, true), large("of them all is next, and there are many", 526)];
  const found = await titles([...paper(names, [full("Some text", 154), full("goes on", 166)]), ...appendix]);
  assert.ok(!found.some((t) => /A look/.test(t)), found.join(" | "));
});

test("headings: a title goes on right below its first word, even where that line is short and in other letters", async () => {
  const words = (text: string, y: number) => line(text, y, { bold: true, x: 90 });
  const found = await titles(paper(names, [full("Some text", 154), full("goes on", 166), bold("2.1.", 200), words("THE SPEED OF", 200), words("46Sc nuclei", 212), full("They are", 236), full("fast", 248)]));
  assert.ok(found.includes("  2.1. THE SPEED OF 46Sc nuclei"), found.join(" | "));
});

test("headings: counted steps in the type of the text are none, with white between them or below larger titles", async () => {
  const large = (text: string, y: number) => line(text, y, { size: 16, bold: true });
  const chapters = ["The Case", "The Paper", "The Ink"].flatMap((title, i) => [large(title, 50 + i * 60), full("Some text", 75 + i * 60), full("goes on", 87 + i * 60)]);
  const steps = ["1. Open the cover", "2. Lift the lever", "3. Close the cover"];
  assert.deepEqual(await titles([...chapters, ...steps.map((step, i) => line(step, 250 + i * 20)), full("Then it", 330), full("works", 342)]), ["The Case", "The Paper", "The Ink"]);
  assert.deepEqual(await titles([...chapters, ...steps.flatMap((step, i) => [line(step, 250 + i * 60), full("This is", 270 + i * 60), full("easy", 282 + i * 60)])]), ["The Case", "The Paper", "The Ink"]);
  const found = await titles([full("Some text", 60), full("goes on", 72), ...steps.map((step, i) => line(step, 100 + i * 20)), full("Then it", 180), full("works", 192)]);
  assert.ok(!found.some((title) => /cover|lever/.test(title)), found.join(" | "));
});

test("headings: a title of three letters is one, like the numbered ones", async () => {
  const found = await titles([...paper(names, []), bold("Ink", 470), full("We made it", 494), full("of soot", 506)]);
  assert.ok(found.includes("Ink"), found.join(" | "));
});

test("headings: two counted steps right below each other are none", async () => {
  const text = (y: number) => [full("Some text", y), full("goes on", y + 12)];
  const found = await titles([...text(60), line("1. Open the cover", 96), line("2. Lift the lever", 120), ...text(144)]);
  assert.ok(!found.some((title) => /cover|lever/.test(title)), found.join(" | "));
});

test("headings: plain numbered titles are some where one of them has no text below it", async () => {
  const text = (y: number) => [full("Some text", y), full("goes on", y + 12)];
  const found = await titles([line("1. Introduction", 60), ...text(84), line("2. Methods", 130), line("3. Results", 154), ...text(178), line("4. Outlook", 224), ...text(248)]);
  assert.deepEqual(found.map((title) => title.trim()), ["1. Introduction", "2. Methods", "3. Results", "4. Outlook"]);
});

test("headings: two that count on right below each other are two", async () => {
  const found = await titles(paper(names, [bold("2.1. Fresh samples", 144), bold("2.2. Frozen samples", 158), full("All of them", 184), full("were new", 196)]));
  assert.deepEqual(found.filter((title) => title.startsWith("  2.")), ["  2.1. Fresh samples", "  2.2. Frozen samples"]);
});

test("headings: steps in bold right below each other are none", async () => {
  const found = await titles([full("Some text", 60), full("goes on", 72), bold("1. Open the cover", 110), bold("2. Lift the lever", 129), bold("3. Close the cover", 148), full("More text", 190), full("goes on", 202)]);
  assert.ok(!found.some((title) => /cover|lever/.test(title)), found.join(" | "));
});

test("headings: the name of a table without a mark after its number is none", async () => {
  const found = await titles(paper(names, [full("All of them", 154), full("were new", 166), bold("Table 1.1 Warmth by the time of day", 200), full("They are", 224), full("round", 236)]));
  assert.ok(!found.some((title) => /Table/.test(title)), found.join(" | "));
});
