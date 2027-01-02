import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importPdf, type Block, type Book, type PdfGraphic, type PdfLine } from "../src/index.ts";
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

async function read(pages: { lines: PdfLine[]; shapes?: Shape[] }[]): Promise<{ book: Book; blocks: Block[]; drawn: number[] }> {
  const drawn: number[] = [];
  const book = valid(await importPdf(new Uint8Array([1]), {
    open: async () => ({
      pageCount: pages.length, close: () => {},
      page: async (i) => ({ width: PAGE.width, height: PAGE.height, lines: pages[i]!.lines, graphics: (pages[i]!.shapes ?? []).flatMap((s) => s.graphic ?? []) }),
      drawing: async (i) => { drawn.push(i); return draw(pages[i]!.lines, pages[i]!.shapes ?? []); },
    }),
  }));
  return { book, blocks: blocksOf(book), drawn };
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

test("the labels of a chart are part of it, also where the box of its curve is larger than the space for it", async () => {
  const { blocks } = await read([{
    lines: [prose(60), prose(72), text("axis", 150, 130), text("(a) All schemes of both kinds.", 120, 185, { size: 8 }), text("Figure 1: A curve.", 100, 210, { size: 8 }), prose(250), prose(262)],
    shapes: [{ svg: '<path fill="none" stroke="#ff0000" d="M120 100C150 180 200 180 280 110"/>', graphic: { kind: "stroke", box: { x0: 20, y0: 40, x1: 380, y1: 240 } } }],
  }]);
  assert.ok(!blocks.some((b) => /axis|schemes/.test(blockText(b))), blocks.map(blockText).join(" | "));
});

test("a figure of two drawings below each other has the names of both in it, and a caption in the size of the text is whole", async () => {
  const caption = [text("Figure 1: Both of the parts in one figure, where the caption", 50, 330, { size: 9.9 }), text("goes on in a line whose letters are rounded otherwise.", 50, 341, { size: 10.1 })];
  const { blocks } = await read([{
    lines: [prose(60), prose(72), text("(a) Before the change, which takes two lines", 100, 180, { size: 8 }), text("of small print", 100, 190, { size: 8 }), text("(b) After it", 100, 305, { size: 8 }), ...caption, prose(380), prose(392)],
    shapes: [box(100, 90, 300, 168), box(100, 205, 300, 293)],
  }]);
  // The text goes on past the figure.
  assert.deepEqual(blocks.map((b) => b.kind), ["paragraph", "caption"]);
  assert.match(blockText(blocks[1]!), /caption goes on in a line/);
});

test("the numbers and names of axes are part of the charts they stand under, and a table above a drawing is not", async () => {
  const axis = (y: number) => [text("0", 110, y), text("10", 190, y), text("20", 280, y), text("Energy of the beams", 150, y + 13)];
  const charts = await read([{
    lines: [prose(40), prose(52), ...axis(180), ...axis(315), text("Figure 1: Two charts.", 100, 350, { size: 8 }), prose(390), prose(402)],
    shapes: [[70, 168], [205, 303]].flatMap(([y0, y1]) => [box(100, y0! + 40, 180, y1!), box(190, y0!, 300, y1!)]),
  }]);
  assert.deepEqual(charts.blocks.filter((b) => b.kind !== "caption" && !/^Words/.test(blockText(b))), []);
  const ruled = (y: number): Shape => ({ ...rule(60, 340, y), graphic: { kind: "stroke", box: { x0: 60, x1: 340, y0: y, y1: y + 0.5 } } });
  const cells = (y: number, a: string, b: string) => [text(a, 70, y), text(b, 260, y)];
  const table = await read([{
    lines: [prose(40), prose(52), ...cells(95, "Name", "Value"), ...cells(112, "alpha", "1.5"), ...cells(125, "beta", "2.5"), text("In metres", 70, 145), text("Figure 1: A drawing.", 100, 350, { size: 8 }), prose(390), prose(402)],
    shapes: [ruled(83), ruled(100), ruled(130), box(100, 160, 300, 338)],
  }]);
  assert.ok(table.blocks.some((b) => b.kind === "table" && b.items.length === 3), table.blocks.map((b) => `${b.kind}: ${blockText(b)}`).join(" | "));
});

test("the numbers of a chart, in rows of cells between it and its caption, are part of the picture", async () => {
  const cells = (y: number, ...words: string[]) => words.map((w, i) => text(w, PAGE.left + i * 50, y));
  const { book, blocks } = await read([{
    lines: [prose(40), prose(52), prose(64), ...cells(222, "Errors", "one", "two", "three", "four", "five", "six"), ...cells(245, "Mean", "1.1", "1.2", "1.3", "1.4", "1.5", "1.6"), ...cells(257, "Most", "2.1", "2.2", "2.3", "2.4", "2.5", "2.6"), text("Figure 1: A chart with its numbers.", PAGE.left, 290), prose(330), prose(342), prose(354)],
    shapes: [box(70, 90, 100, 205), box(150, 130, 180, 205), { ...rule(PAGE.left, PAGE.right, 230), graphic: { kind: "stroke", box: { x0: PAGE.left, x1: PAGE.right, y0: 229.7, y1: 230.2 } } }],
  }]);
  assert.deepEqual(kinds(blocks), [["paragraph", undefined, false], ["caption", "Figure 1", true]]);
  assert.equal(contents(book, blocks[1]!)[1], 3);
});

test("a drawing can stand below its caption, with small print under it, and one with a caption of its own is left to that", async () => {
  const chart = (y: number) => [box(100, y + 40, 180, y + 100), box(190, y, 300, y + 100)];
  const labels = (y: number) => [text("left", 120, y + 60, { size: 9 }), text("0", 110, y + 112), text("20", 280, y + 112)];
  const { book, blocks } = await read([{
    lines: [prose(60), prose(72), text("Figure 1: A chart below.", 100, 110), ...labels(130), text("Notes: the first bar is that of the year before.", 50, 265, { size: 8 }), prose(300), prose(312)],
    shapes: chart(130),
  }]);
  const caption = blocks.find((b) => b.kind === "caption")!;
  assert.deepEqual([caption.label, contents(book, caption)], ["Figure 1", [7, 2]]);
  assert.deepEqual(blocks.filter((b) => b.kind !== "caption" && !/^Words/.test(blockText(b))), []);
  const two = await read([{
    lines: [text("Figure 1: Drawn on the page before.", 100, 60), ...labels(90), text("Figure 2: A chart above.", 100, 230), prose(300), prose(312)],
    shapes: chart(90),
  }]);
  assert.deepEqual(two.blocks.filter((b) => b.kind === "caption").map((b) => [b.label, b.picture !== undefined]), [["Figure 1", false], ["Figure 2", true]]);
});

test("a figure reaches as far up as its words, and the names of drawings side by side are no text", async () => {
  const names = (y: number, ...words: string[]) => words.map((word, i) => text(word, 50 + i * 155, y));
  const { book, blocks } = await read([{
    lines: [prose(40), prose(52), ...names(145, "(a) Before all of the", "(b) After it was done"), ...names(156, "changes made", "by all of them"), ...names(260, "(c) Before all of the", "(d) After it was done"), text("Figure 1: Four.", 150, 285), prose(340), prose(352)],
    shapes: [[70, 130], [185, 245]].flatMap(([y0, y1]) => [box(50, y0!, 180, y1!), box(205, y0!, 340, y1!)]),
  }]);
  const caption = blocks.find((b) => b.kind === "caption")!;
  assert.deepEqual(blocks.filter((b) => b.kind !== "caption" && !/^Words/.test(blockText(b))), []);
  assert.equal(contents(book, caption)[1], 4);
});

test("a drawing without words can stand below its caption, and an accent in a caption is none of the drawing", async () => {
  const below = await read([{ lines: [prose(60), prose(72), text("Figure 1: A map.", 100, 110), prose(300), prose(312)], shapes: [box(100, 130, 300, 260)] }]);
  assert.ok(below.blocks.find((b) => b.kind === "caption")!.picture);
  const above = await read([{ lines: [prose(40), prose(52), text("˜", 160, 222), text("Figure 1: The mass m of all.", 100, 225), prose(300), prose(312)], shapes: [box(100, 70, 300, 180)] }]);
  const caption = above.blocks.find((b) => b.kind === "caption")!;
  assert.deepEqual(caption.picture && contents(above.book, caption), [0, 1]);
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

test("labels as large as the text belong to the drawing above a caption in small type, and the end of a paragraph does not", async () => {
  const { blocks } = await read([{
    lines: [prose(60), prose(72), text("the end of it.", PAGE.left, 84), text("Gammas", 150, 130), text("400 1.2 < p < 1.5 GeV", 52, 150), text("Betas", 200, 170), text("Figure 1. The rate.", 100, 200, { size: 8 }), prose(240), prose(252)],
    shapes: [box(120, 110, 280, 112), box(120, 110, 122, 180), box(160, 140, 240, 175)],
  }]);
  assert.deepEqual(kinds(blocks).map(([kind]) => kind), ["paragraph", "caption", "paragraph"]);
  assert.match(blockText(blocks[0]!), /the end of it\.$/);
});

test("short lines of text below a drawing whose caption is above it are no labels of it", async () => {
  const { blocks } = await read([{
    lines: [prose(40), prose(52), text("Figure 1: The old bridge.", 100, 76), text("left", 120, 212), text("right", 250, 212), text("It fell.", PAGE.left, 232), text("Nobody saw it.", 65, 250), prose(280), prose(292)],
    shapes: [box(100, 90, 300, 200)],
  }]);
  const texts = blocks.map(blockText).join("\n");
  assert.ok(/It fell\./.test(texts) && /Nobody saw it\./.test(texts) && !/left/.test(texts), texts);
  const indented = await read([{ lines: [prose(40), prose(52), text("Figure 1: The old bridge.", 100, 76), text("It fell in May.", 65, 212), prose(280), prose(292)], shapes: [box(100, 90, 300, 200)] }]);
  assert.ok(indented.blocks.some((b) => blockText(b) === "It fell in May."));
  const choices = await read([{ lines: [prose(40), prose(52), text("Figure 1: The old bridge.", 100, 76), text("a) 12 m", PAGE.left, 212), text("b) 15 m", 150, 212), text("c) 20 m", 250, 212), prose(280), prose(292)], shapes: [box(100, 90, 300, 200)] }]);
  assert.match(choices.blocks.map(blockText).join(" "), /12 m\s+b\) 15 m\s+c\) 20 m/);
});

test("small print above a caption stays where the drawing is below it", async () => {
  const lines = [prose(40), prose(52), text("The terms apply to all who live in the house.", PAGE.left, 78, { size: 7 }), text("Figure 1. A chart below.", 100, 135), text("a label", 155, 260, { size: 8 }), prose(340), prose(352)];
  const { blocks } = await read([{ lines, shapes: [box(100, 150, 300, 270)] }]);
  assert.match(blocks.map(blockText).join(" "), /The terms apply to all/);
});
