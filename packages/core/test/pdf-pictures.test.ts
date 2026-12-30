import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type Block, type Book, type PdfGraphic, type PdfLine, type PdfSign, type PrintedFormula } from "../src/index.ts";
import { blocksOf, line, PAGE, valid, type Style } from "./helpers.ts";

/** Pages whose drawing is made here too: each letter is a box as high as the letter, or a stated one. */
interface Shape { svg: string; graphic?: PdfGraphic }

const text = (words: string, x: number, y: number, style: Style = {}) => line(words, y, { ...style, x });
const math = (words: string, x: number, y: number, size = 10) => text(words, x, y, { size, italic: true });
const prose = (y: number, words = "Words that fill the line from one side to the other") => text(words.padEnd((PAGE.right - PAGE.left) / 5, "x"), PAGE.left, y);
const rule = (x0: number, x1: number, y: number): Shape => ({ svg: `<path transform="matrix(1,0,0,1,0,${y})" stroke-width=".5" fill="none" stroke="#000000" d="M${x0} 0H${x1}"/>` });
const box = (x0: number, y0: number, x1: number, y1: number, fill = "#ff0000"): Shape => ({ svg: `<path fill="${fill}" d="M${x0} ${y0}H${x1}V${y1}H${x0}Z"/>`, graphic: { kind: "fill", box: { x0, y0, x1, y1 } } });

function draw(lines: readonly PdfLine[], shapes: readonly Shape[]): string {
  const letters = lines.flatMap((l) => l.runs).flatMap((r) => [...r.text].map((c, i) =>
    c === " " ? "" : `<use data-text="${c.replace("<", "&#x003c;")}" xlink:href="#font_1_1" transform="matrix(${r.size},0,0,-${r.size},${r.starts[i]},${r.baseline})"/>`));
  return `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><defs><path id="font_1_1" d="M0 0H.4V.7H0Z"/><path id="font_1_2" d="M0 0H9V9H0Z"/></defs>
<g>${letters.join("\n")}${shapes.map((s) => s.svg).join("\n")}</g></svg>`;
}

async function read(pages: { lines: PdfLine[]; shapes?: Shape[] }[], signs: () => Promise<readonly PdfSign[]> = async () => []): Promise<{ book: Book; blocks: Block[]; drawn: number[]; formulas: PrintedFormula[] }> {
  const drawn: number[] = [], formulas: PrintedFormula[] = [];
  const book = valid(await importPdf(new Uint8Array([1]), {
    open: async () => ({
      pageCount: pages.length, close: () => {},
      page: async (i) => ({ width: PAGE.width, height: PAGE.height, lines: pages[i]!.lines, graphics: (pages[i]!.shapes ?? []).flatMap((s) => s.graphic ?? []) }),
      drawing: async (i) => { drawn.push(i); return draw(pages[i]!.lines, pages[i]!.shapes ?? []); },
      signs,
    }),
  }, { onFormula: (formula) => formulas.push(formula) }));
  return { book, blocks: blocksOf(book), drawn, formulas };
}
const kinds = (blocks: readonly Block[]) => blocks.map((b) => [b.kind, b.label, b.picture !== undefined]);
/** How many letters and other shapes a picture has. */
const contents = (book: Book, block: Block) => {
  const { data } = book.pictures![block.picture!]!;
  return [data.match(/<use /g)?.length ?? 0, data.replace(/<defs>.*<\/defs>/s, "").match(/<path /g)?.length ?? 0];
};

test("a numbered formula is cut out with its fraction, and without its number or the text around it", async () => {
  const { book, blocks } = await read([{
    lines: [prose(100), math("dx", 100, 124), math("y =", 80, 130), text("(3.1)", 325, 130), math("dt", 100, 138), prose(160)],
    shapes: [rule(98, 112, 127)],
  }]);
  assert.deepEqual(kinds(blocks), [["paragraph", undefined, false], ["equation", "(3.1)", true], ["paragraph", undefined, false]]);
  assert.deepEqual(contents(book, blocks[1]!), [6, 1]);
  const { data, width, height, ink } = book.pictures![blocks[1]!.picture!]!;
  assert.match(data, /viewBox="79 116 34\.25 23"/);
  assert.deepEqual([width, height, ink], [3.43, 2.3, true]);
  // Only the letter shapes it needs, and nothing that is only for machines.
  assert.ok(!data.includes("font_1_2") && !data.includes("data-text"));
});

test("two formulas below each other don't share ink, and a further line goes to its own", async () => {
  const { book, blocks } = await read([{
    lines: [prose(100), math("a = b", 80, 130), text("(1)", 335, 130), math("c = d", 80, 160), text("(2)", 335, 160), math("+ e", 95, 176), prose(210)],
  }]);
  assert.deepEqual(kinds(blocks).slice(1, 3), [["equation", "(1)", true], ["equation", "(2)", true]]);
  assert.deepEqual([contents(book, blocks[1]!), contents(book, blocks[2]!)], [[3, 0], [5, 0]]);
});

test("a formula as wide as the page has its number on the line below", async () => {
  const { blocks } = await read([{ lines: [prose(100), math("a = b + c + d + e", 80, 130), text("(5.60)", 320, 148), prose(180)] }]);
  assert.deepEqual(kinds(blocks)[1], ["equation", "(5.60)", true]);
});

test("a formula without a number is one too, but signs in a sentence and the end of a paragraph are not", async () => {
  const { blocks } = await read([{ lines: [prose(100), math("= 9 < 10", PAGE.left, 113), math("a = b", 150, 140), prose(170)] }]);
  assert.deepEqual(kinds(blocks), [["paragraph", undefined, false], ["equation", undefined, true], ["paragraph", undefined, false]]);
  assert.match(blockText(blocks[0]!), /= 9 < 10$/);
});

test("the lower half of a fraction is not a list, though it reads b.", async () => {
  const { book, blocks } = await read([{ lines: [prose(100), math("a", 101, 124), math("y =", 80, 130), text("(1)", 335, 130), math("b.", 100, 138), prose(160)], shapes: [rule(98, 110, 127)] }]);
  assert.deepEqual(contents(book, blocks[1]!), [5, 1]);
});

test("a figure is what is drawn above its caption: with its labels, without the frame, the text and the running head", async () => {
  const page = (n: number) => [text(`${n} THE BOOK`, PAGE.left, 40, { size: 8 })];
  const { book, blocks } = await read([
    { lines: [...page(1), prose(100)] }, { lines: [...page(2), prose(100)] },
    {
      lines: [...page(3), text("axis", 150, 180, { size: 6 }), text("Figure 1.2: What was seen.", 100, 210), prose(250), prose(262)],
      shapes: [rule(PAGE.left, PAGE.right, 60), box(120, 80, 280, 170)],
    },
  ]);
  const caption = blocks.find((b) => b.kind === "caption")!;
  assert.deepEqual([caption.label, blockText(caption)], ["Figure 1.2", "What was seen."]);
  assert.deepEqual(contents(book, caption), [4, 1]);
  const { width, height, ink } = book.pictures![caption.picture!]!;
  assert.deepEqual([width, height, ink], [16.2, 10.2, undefined]);
  assert.ok(!blocks.some((b) => blockText(b).includes("axis")));
});

test("an image shown twice is stored once, where every reader finds it", async () => {
  const pixels = '<image id="image_1" width="2" height="2" xlink:href="data:image/png;base64,AAAA"/>';
  const masked = (x: number, inside: string) => `<mask id="mask_${x}"><g transform="matrix(40,0,0,40,${x},100)">${inside}</g></mask><g mask="url(#mask_${x})"><path d="M${x} 100H${x + 80}V180H${x}Z"/></g>`;
  const image = (x: number, inside: string): Shape => ({ svg: masked(x, inside), graphic: { kind: "image", box: { x0: x, y0: 100, x1: x + 80, y1: 180 } } });
  const { book, blocks } = await read([{
    lines: [prose(60), prose(72), text("Figure 1: Two of a kind.", 100, 200), prose(240), prose(252)],
    shapes: [image(100, pixels), image(200, '<use xlink:href="#image_1" x="0" y="0" width="2" height="2"/>')],
  }]);
  const { data } = book.pictures![blocks.find((b) => b.kind === "caption")!.picture!]!;
  assert.equal(data.match(/data:image/g)!.length, 1);
  assert.match(data, /^<svg [^>]*><defs>.*<image id="image_1"/s);
  assert.doesNotMatch(data.replace(/<mask .*?<\/mask>/gs, (m) => (m.includes("<image") ? "IMAGE IN MASK" : "")), /IMAGE IN MASK/);
});

test("a caption without a drawing is kept and reported, and pages without either are never drawn", async () => {
  const { book, blocks, drawn } = await read([{ lines: [prose(100), prose(112)] }, { lines: [prose(100), text("Figure 9. Lost.", 100, 140, { size: 8 })] }]);
  assert.deepEqual(drawn, [1]);
  assert.deepEqual(kinds(blocks).at(-1), ["caption", "Figure 9", false]);
  assert.equal(book.pictures, undefined);
  assert.equal(book.diagnostics.find((d) => d.code === "figure.missing")?.count, 1);
});

test("lines drawn in one go are told apart, and white paper under a formula is no ink", async () => {
  const lines: Shape = { svg: '<path stroke-width="1" fill="none" stroke="#000000" d="M98 127H112M130 120V134"/>' };
  const { formulas } = await read([{
    lines: [prose(100), math("dx", 100, 124), math("y =", 80, 130), math("dt", 100, 138), prose(160)],
    shapes: [box(78, 114, 140, 142, "#ffffff"), lines],
  }]);
  assert.deepEqual(formulas.map((f) => f.shapes), [[{ x0: 97.5, y0: 126.5, x1: 112.5, y1: 127.5 }, { x0: 129.5, y0: 119.5, x1: 130.5, y1: 134.5 }]]);
});

test("a coloured area behind a formula stays, and so does a white line on it", async () => {
  const { formulas } = await read([{
    lines: [prose(100), math("dx", 100, 124), math("y =", 80, 130), math("dt", 100, 138), prose(160)],
    shapes: [box(78, 114, 140, 142, "#000080"), box(98, 127, 112, 128, "#ffffff")],
  }]);
  assert.equal(formulas[0]!.shapes.length, 2);
});

test("a formula says when a part of it seems to be missing, such as the lower half of a fraction", async () => {
  const lines = [prose(100), math("dx", 100, 124), math("y =", 80, 130), prose(160)];
  const isUnsure = async (more: PdfLine[]) => (await read([{ lines: [...lines, ...more], shapes: [rule(98, 112, 127)] }])).formulas.map((f) => f.isUnsure);
  assert.deepEqual([await isUnsure([math("dt", 100, 138)]), await isUnsure([])], [[false], [true]]);
});

test("a book is read all the same when the engine can't name the signs of its formulas", async () => {
  const { blocks, formulas } = await read([{ lines: [prose(100), math("y = x", 100, 130), prose(160)] }], async () => { throw new Error("no fonts"); });
  assert.deepEqual([blocks.filter((b) => b.picture !== undefined).length, formulas.length], [1, 0]);
});

test("two captions below each other don't share a drawing", async () => {
  const { book, blocks } = await read([{
    lines: [prose(60), prose(72), text("Figure 1. The first.", 100, 200, { size: 8 }), text("Figure 2. The second.", 100, 210, { size: 8 }), prose(240), prose(252)],
    shapes: [box(120, 90, 280, 180)],
  }]);
  assert.deepEqual(kinds(blocks).slice(1, 3), [["caption", "Figure 1", true], ["caption", "Figure 2", false]]);
  assert.equal(book.diagnostics.find((d) => d.code === "figure.missing")?.count, 1);
});

test("a caption goes on with a line that opens with another figure's number", async () => {
  const { blocks } = await read([{ lines: [prose(100), prose(112), text("Figure 9. The same as in", 100, 140, { size: 8 }), text("Figure 2 but larger.", 100, 150, { size: 8 }), prose(180)] }]);
  assert.deepEqual(blocks.filter((b) => b.kind === "caption").map(blockText), ["The same as in Figure 2 but larger."]);
});

test("words in a drawing that isn't found are reported as lost, not as part of the picture", async () => {
  const { book } = await read([{ lines: [prose(100), prose(112), text("axis", 150, 180, { size: 6 }), text("Figure 9. Lost.", 100, 200, { size: 8 }), prose(240)] }]);
  const count = (code: string) => book.diagnostics.find((d) => d.code === code)?.count;
  assert.deepEqual([count("figure.labels"), count("figure.text-lost")], [undefined, 1]);
});
