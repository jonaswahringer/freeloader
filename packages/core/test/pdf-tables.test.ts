import assert from "node:assert/strict";
import { test } from "node:test";
import { importPdf, type Block, type PdfEngine, type PdfGraphic, type PdfLine } from "../src/index.ts";
import { blocksOf, line, PAGE, valid } from "./helpers.ts";

const PROSE = "These words are the running text of the page around it.";

/** A ruled line, drawn as a stroke or as a stretched picture of one dot. */
const rule = (y: number, kind: PdfGraphic["kind"] = "stroke", x0 = 60, x1 = 340): PdfGraphic => ({ kind, box: { x0, x1, y0: y, y1: y + 0.5 } });

/** Cells as [text, x] on one line of the page. */
const row = (y: number, ...cells: [string, number][]): PdfLine[] => cells.map(([text, x]) => line(text, y, { x }));

async function read(lines: PdfLine[], graphics: PdfGraphic[]): Promise<Block[]> {
  const text = Array.from({ length: 14 }, (_, i) => line(PROSE, 300 + i * 13));
  const engine: PdfEngine = {
    open: async () => ({
      pageCount: 1,
      page: async () => ({ width: PAGE.width, height: PAGE.height, lines: [...lines, ...text], graphics }),
      drawing: async () => "",
      close: () => {},
    }),
  };
  return blocksOf(valid(await importPdf(new Uint8Array([1]), engine)));
}

async function tablesIn(lines: PdfLine[], graphics: PdfGraphic[]): Promise<string[][]> {
  return (await read(lines, graphics)).filter((b) => b.kind === "table").map((b) => b.items.map((i) => i.cells!.map((c) => i.text.slice(c.start, c.end)).join("|")));
}

test("tables: rows between two lines stay rows, also below a heading for several columns", async () => {
  const lines = [
    ...row(100, ["Together", 200]),
    ...row(115, ["Name", 70], ["First", 180], ["Second", 260]),
    ...row(135, ["alpha", 70], ["1.5", 180], ["2.5", 260]),
    ...row(148, ["beta", 70], ["3.5", 180], ["4.5", 260]),
    ...row(161, ["gamma", 70], ["5.5", 180], ["6.5", 260]),
  ];
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(120), rule(166)]), [["|Together|", "Name|First|Second", "alpha|1.5|2.5", "beta|3.5|4.5", "gamma|5.5|6.5"]]);
});

test("tables: a double line is one line, whatever it is drawn with", async () => {
  const lines = [...row(100, ["Name", 70], ["Value", 260]), ...row(120, ["alpha", 70], ["1.5", 260]), ...row(133, ["beta", 70], ["2.5", 260])];
  assert.deepEqual(await tablesIn(lines, [rule(88, "image"), rule(105, "image"), rule(107.5, "image"), rule(138, "image")]), [["Name|Value", "alpha|1.5", "beta|2.5"]]);
});

test("tables: a cell that is too long for its column goes on in the same row", async () => {
  const lines = [
    ...row(100, ["Term", 70], ["Meaning", 130]),
    ...row(120, ["alpha", 70], ["the first letter of the alphabet that", 130]),
    ...row(132, ["was used in Greece", 130]),
    ...row(145, ["beta", 70], ["the second one", 130]),
  ];
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(105), rule(150)]), [["Term|Meaning", "alpha|the first letter of the alphabet that was used in Greece", "beta|the second one"]]);
});

test("tables: running text between two lines is none", async () => {
  const lines = [100, 113, 126].map((y) => line("Between two lines there can be running text as well.", y, { x: 65 }));
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(131)]), []);
});

test("tables: one line below the header is enough, where the rows have cells and fit the line", async () => {
  const lines = [...row(100, ["Assets", 120], ["Debts", 200]), ...row(118, ["bonds", 120], ["deposits", 200]), ...row(131, ["cash", 120], ["equity", 200])];
  assert.deepEqual(await tablesIn(lines, [rule(105, "stroke", 115, 245)]), [["Assets|Debts", "bonds|deposits", "cash|equity"]]);
  assert.deepEqual(await tablesIn([...row(100, ["a + b", 150]), ...row(118, ["c", 160])], [rule(105, "stroke", 148, 180)]), []);
});

test("tables: three short lines are a narrow table, unless signs stand as close to them as in a fraction", async () => {
  const lines = (step: number) => [...row(100, ["L", 120], ["R", 150]), ...row(100 + step, ["3", 120], ["1", 150]), ...row(100 + step * 2, ["4", 120], ["2", 150])];
  const rules = (step: number) => [88, 88 + step, 88 + step * 2, 88 + step * 3].map((y) => rule(y, "stroke", 110, 165));
  assert.deepEqual(await tablesIn(lines(15), rules(15)), [["L|R", "3|1", "4|2"]]);
  assert.deepEqual(await tablesIn(lines(7), rules(7)), []);
});

test("tables: dashes between the rows are lines and no drawing", async () => {
  const lines = [...row(100, ["Name", 70], ["Value", 260]), ...row(120, ["alpha", 70], ["1.5", 260]), ...row(138, ["beta", 70], ["2.5", 260])];
  const dashes = Array.from({ length: 35 }, (_, i) => rule(126, "stroke", 60 + i * 8, 65 + i * 8));
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(105), ...dashes, rule(145)]), [["Name|Value", "alpha|1.5", "beta|2.5"]]);
});

test("tables: a cell in the middle of two lines makes a row with both of them", async () => {
  const pair = (y: number, name: string) => [line("first step", y, { x: 180 }), line(name, y + 6, { x: 70 }), line("second step", y + 12, { x: 180 })];
  const lines = [...row(100, ["Name", 70], ["Steps", 180]), ...pair(120, "alpha"), ...pair(146, "beta")];
  const [table] = await tablesIn(lines, [rule(88), rule(105), rule(163)]);
  assert.equal(table?.[0], "Name|Steps");
  assert.match(table!.join(" "), /alpha\|first step.*beta\|first step/);
});

test("tables: the labels around a chart between ruled lines are none", async () => {
  const labels = [0, 1, 2, 3, 4, 5].flatMap((i) => [line(`0.${i}`, 100 + i * 20, { x: 70 + i * 50 }), line(`1.${i}`, 106 + i * 20, { x: 90 + i * 40 })]);
  assert.deepEqual(await tablesIn(labels, [88, 110, 150, 215].map((y) => rule(y))), []);
});

test("tables: a thick line between two rows is no panel, and cuts no table in two", async () => {
  const lines = [...row(100, ["Name", 70], ["Value", 260]), ...row(120, ["alpha", 70], ["1.5", 260]), ...row(138, ["beta", 70], ["2.5", 260])];
  const thick: PdfGraphic = { kind: "fill", box: { x0: 60, x1: 340, y0: 115, y1: 118 } };
  assert.deepEqual(await tablesIn(lines, [rule(88), thick, rule(145)]), [["Name|Value", "alpha|1.5", "beta|2.5"]]);
});

test("tables: a label in the middle of its rows stands in a column of its own", async () => {
  const pair = (y: number, name: string, [a, b]: [string, string]) => [
    ...row(y, ["left", 140], [a, 260]), line(name, y + 6, { x: 70 }), ...row(y + 12, ["right", 140], [b, 260]),
  ];
  const lines = [...row(100, ["Side", 140], ["Value", 260]), ...pair(120, "alpha", ["1.5", "2.5"]), ...pair(150, "beta", ["3.5", "4.5"])];
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(105), rule(137), rule(167)]), [["|Side|Value", "alpha|left|1.5", "|right|2.5", "beta|left|3.5", "|right|4.5"]]);
});

test("tables: a header with a cell across two columns has two rows, in a ruled table as well", async () => {
  const body = (y: number, name: string) => row(y, [name, 70], ["1.5", 180], ["2.5", 260]);
  const lines = [...row(100, ["Name", 70], ["Precision of it", 184]), ...row(112, ["First", 180], ["Second", 260]), ...body(132, "alpha"), ...body(150, "beta"), ...body(168, "gamma")];
  const [table] = await tablesIn(lines, [88, 117, 137, 155, 173].map((y) => rule(y)));
  assert.deepEqual(table!.slice(1), ["|First|Second", "alpha|1.5|2.5", "beta|1.5|2.5", "gamma|1.5|2.5"]);
});

test("tables: cells with as many lines each are one row where a word is cut at the end of a line", async () => {
  const lines = [
    ...row(100, ["Name", 70], ["Meaning", 200]),
    ...row(120, ["the first let-", 70], ["what stands at", 200]), ...row(132, ["ter of all", 70], ["the beginning", 200]),
    ...row(150, ["second", 70], ["the next one", 200]),
  ];
  assert.deepEqual((await tablesIn(lines, [rule(88), rule(105), rule(155)]))[0]!.length, 3);
});

test("tables: a header above the first line needs no bold type, and none over the first column", async () => {
  const header = row(100, ["one", 130], ["two", 190], ["six", 250]);
  const body = [120, 133, 146].flatMap((y, i) => row(y, [["low", "mid", "high"][i]!, 70], [`${i}.1`, 130], [`${i}.2`, 190], [`${i}.3`, 250]));
  const found = await tablesIn([...header, ...body], [rule(108), rule(124.5), rule(151)]);
  assert.deepEqual(found, [["|one|two|six", "low|0.1|0.2|0.3", "mid|1.1|1.2|1.3", "high|2.1|2.2|2.3"]]);
});

test("tables: signs printed beside each other at slightly different heights are one row", async () => {
  const lines = [
    ...row(100, ["Part", 70], ["Share", 260]),
    ...row(118, ["(", 70]), ...row(125.5, ["sum", 82], ["1.5", 260]),
    ...row(143, ["(", 70]), ...row(150.5, ["rest", 82], ["2.5", 260]),
  ];
  assert.deepEqual((await tablesIn(lines, [rule(88), rule(105), rule(156)]))[0]!.length, 3);
});

/** An upright line beside each row of a table. */
const upright = (x: number, ...rows: number[]): PdfGraphic[] => rows.map((y) => ({ kind: "stroke", box: { x0: x, x1: x + 0.4, y0: y - 9, y1: y + 4 } }));

test("tables: drawn lines part cells that nearly touch, and a header in words with such lines makes a table", async () => {
  const lines = [
    ...row(100, ["Meaning", 70], ["One", 262]),
    ...row(118, ["This is a claim with many words and", 70]), ...row(130, ["another line of them, all in the same", 70]), ...row(136, ["0", 275]), ...row(142, ["cell of this", 70]), ...row(154, ["table.", 70]),
    ...row(172, ["Here is one more claim of this table,", 70], ["1", 258.5]), ...row(190, ["And the last one.", 70], ["0", 275]),
  ];
  const found = await tablesIn(lines, [rule(88), rule(105), rule(159), rule(177), rule(195), ...upright(256.5, 100, 118, 130, 142, 154, 172, 190)]);
  assert.deepEqual(found.map((t) => t.map((r) => r.split("|").length)), [[2, 2, 2, 2]]);
  assert.equal(found[0]![2], "Here is one more claim of this table,|1");
});

test("tables: figures with the same small white between them in every row stand in two columns, groups of three in one", async () => {
  const body = (right: string[]) => [118, 131, 144].flatMap((y, i) => row(y, [["first", "second", "third"][i]!, 70], ["0.25", 160], [right[i]!, 183.5]));
  const rules = [rule(88), rule(105), rule(149)];
  const header = row(100, ["Name", 70], ["Share", 165]);
  assert.equal((await tablesIn([...header, ...body(["0.50", "0.75", "0.15"])], rules))[0]![1], "first|0.25|0.50");
  const grouped = [118, 131, 144].flatMap((y) => row(y, ["name", 70], ["18", 160], ["960", 173.5]));
  assert.equal((await tablesIn([...header, ...grouped], rules))[0]![1], "name|18 960");
});

test("tables: the words of a tight header stand over the columns they start with", async () => {
  const header = row(100, ["Group", 70], ["Big bias", 150], ["Change", 193], ["Mean", 226]);
  const body = [118, 131, 144].flatMap((y) => row(y, ["a", 70], ["1.5", 150], ["2.5", 193], ["3.5", 226]));
  assert.equal((await tablesIn([...header, ...body], [rule(88), rule(105), rule(149)]))[0]![0], "Group|Big bias|Change|Mean");
});

test("tables: below the only line, a cell can go on in the rows after it", async () => {
  const lines = [
    ...row(100, ["Project", 70], ["Guideline", 130]),
    ...row(118, ["Calcite", 70], ["Run the scan and when it is done", 130]), ...row(129, ["look at it.", 130]),
    ...row(140, ["Drill", 70], ["Format the code.", 130]),
  ];
  assert.equal((await tablesIn(lines, [rule(105)]))[0]!.at(-1), "Drill|Format the code.");
});

test("tables: a cell in the middle of two columns makes no column between them", async () => {
  const lines = [
    ...row(100, ["Model", 70], ["first", 150], ["second", 250]),
    ...row(118, ["depth", 70], ["15", 212]),
    ...[131, 144, 157].flatMap((y) => row(y, ["width", 70], ["0.5", 155], ["0.7", 255])),
  ];
  assert.deepEqual((await tablesIn(lines, [rule(88), rule(105), rule(162)]))[0]!.map((r) => r.split("|").length), [3, 3, 3, 3, 3]);
});

test("tables: a line under some columns of the header parts its rows", async () => {
  const lines = [
    ...row(100, ["Series", 70], ["Steps", 130], ["Error", 200], ["Count", 280]), ...row(113, ["h", 138], ["old", 180], ["new", 225], ["all", 285]),
    ...[135, 153, 171].flatMap((y, i) => row(y, [`gas ${i}`, 70], ["1", 138], ["3.7", 180], ["2.7", 225], ["0.5", 285])),
  ];
  const rules = [rule(88), rule(103, "stroke", 175, 245), rule(120), rule(140), rule(158), rule(176)];
  assert.equal((await tablesIn(lines, rules))[0]![1], "|h|old|new|all");
});

test("tables: two lines with a little white between them part no table, and an algorithm is none", async () => {
  const half = (y: number) => [...row(y, ["size", 70], [`${y}.5`, 260]), ...row(y + 13, ["mass", 70], [`${y}.7`, 260])];
  assert.equal((await tablesIn([...row(100, ["Name", 70], ["Value", 260]), ...half(118), ...half(148)], [rule(88), rule(105), rule(135.5), rule(138.9 + 1), rule(166)])).length, 1);
  const program = [...row(100, ["Algorithm", 70]), ...row(118, ["Input:", 70], ["numbers", 130]), ...row(131, ["Output:", 70], ["a sum", 130]), ...row(144, ["1:", 70], ["add them", 130])];
  assert.deepEqual(await tablesIn(program, [rule(88), rule(105), rule(150)]), []);
});

test("tables: two tables next to each other are two, and lines under groups of columns part none", async () => {
  const half = (x: number, name: string) => [[name, "Error"], ["small", "1.5"], ["large", "2.5"]].flatMap(([a, b], i) => row(100 + i * 16, [a!, x], [b!, x + 80]));
  const lines = [...half(65, "Steps"), ...half(210, "Width")];
  const ends: [number, number][] = [[60, 190], [205, 335]];
  const sides = ends.flatMap(([x0, x1]) => [88, 104, 138].map((y) => rule(y, "stroke", x0, x1)));
  assert.deepEqual(await tablesIn(lines, sides), [["Steps|Error", "small|1.5", "large|2.5"], ["Width|Error", "small|1.5", "large|2.5"]]);
  assert.equal((await tablesIn(lines, [rule(86), ...sides, rule(140)])).length, 1);
});

test("tables: values with their errors stand in columns of their own, however close", async () => {
  const lines = [...row(100, ["Method", 70], ["first", 150], ["second", 205]), ...[118, 131, 144].flatMap((y, i) => row(y, [`model ${i}`, 70], [`2.6${i}±0.1`, 150], [`3.1${i}±0.02`, 199]))];
  assert.equal((await tablesIn(lines, [rule(88), rule(105), rule(150)]))[0]![1], "model 0|2.60±0.1|3.10±0.02");
});

test("tables: a header cell in the middle of two lines makes one row of them", async () => {
  const lines = [...row(100, ["Power", 150], ["Power", 250]), ...row(106, ["Part", 70]), ...row(112, ["(sent)", 150], ["(asleep)", 250]), ...[130, 143].flatMap((y) => row(y, ["radio", 70], ["12.5", 150], ["0.5", 250]))];
  assert.equal((await tablesIn(lines, [rule(88), rule(118), rule(150)]))[0]![0], "Part|Power (sent)|Power (asleep)");
});

test("tables: a list or a sentence in a cell goes on below, in one or in all columns", async () => {
  const list = [...row(100, ["Sector", 70], ["Names", 150]), ...row(118, ["Food", 70], ["Miller and Sons, Baker,", 150]), ...row(130, ["Cook and Partners", 150]), ...row(142, ["Energy", 70], ["Collier and Daughters, Wood", 150])];
  assert.deepEqual((await tablesIn(list, [rule(88), rule(105), rule(150)]))[0]!.slice(1), ["Food|Miller and Sons, Baker, Cook and Partners", "Energy|Collier and Daughters, Wood"]);
  const pairs = [...row(100, ["First", 70], ["Second", 200], ["Label", 310]), ...row(118, ["A dog runs on a", 70], ["A cat sits on a", 200], ["no", 310]), ...row(130, ["beach.", 70], ["roof.", 200]), ...row(142, ["It rains.", 70], ["It is wet.", 200], ["yes", 310])];
  assert.deepEqual((await tablesIn(pairs, [rule(88), rule(105), rule(150)]))[0]!.slice(1), ["A dog runs on a beach.|A cat sits on a roof.|no", "It rains.|It is wet.|yes"]);
});

test("tables: the numbers along the axes of a chart are too small for a table", async () => {
  const axis = [100, 110, 120, 130].flatMap((y) => row(y, [`${y}`, 70], [`${y}`, 300]).map((l) => ({ ...l, runs: l.runs.map((r) => ({ ...r, size: 4 })) })));
  assert.deepEqual(await tablesIn(axis, [rule(92), rule(114), rule(134)]), []);
});

test("tables: a header above a title for some rows, and rows below the last line", async () => {
  const lines = [
    ...row(80, ["Name", 70], ["First", 180], ["Second", 260]),
    ...row(100, ["Small ones", 185]),
    ...row(113, ["alpha", 70], ["1.5", 180], ["2.500", 260]),
    ...row(126, ["beta", 70], ["3.5", 180], ["4.5", 260]),
    ...row(146, ["Large ones", 185]),
    ...row(163, ["gamma", 70], ["5.5", 180], ["6.5", 260]),
    ...row(176, ["delta", 70], ["7.5", 180], ["8.5", 260]),
  ];
  const [table, ...others] = await tablesIn(lines, [rule(85), rule(131), rule(151)]);
  assert.deepEqual(others, []);
  assert.equal(table![0], "Name|First|Second");
  assert.deepEqual(table!.slice(-2), ["gamma|5.5|6.5", "delta|7.5|8.5"]);
});

test("tables: where the header is printed again, another table begins", async () => {
  const half = (y: number, name: string) => [...row(y, [name, 70], ["First", 180], ["Second", 260]), ...row(y + 17, ["alpha", 70], ["1.5", 180], ["2.5", 260]), ...row(y + 34, ["beta", 70], ["3.5", 180], ["4.5", 260])];
  const tables = await tablesIn([...half(100, "Small"), ...half(151, "Large")], [88, 105, 122, 139, 156, 173, 190].map((y) => rule(y)));
  assert.deepEqual(tables, ["Small", "Large"].map((name) => [`${name}|First|Second`, "alpha|1.5|2.5", "beta|3.5|4.5"]));
});

test("tables: pairs of tables below each other all stay", async () => {
  const half = (x: number, y: number, name: string) => [[name, "Yes", "No"], ["small", "1.5", "0.5"], ["large", "2.5", "3.5"]].flatMap(([a, b, c], i) => row(y + i * 17, [a!, x], [b!, x + 50], [c!, x + 90]));
  const lines = [...half(65, 100, "A"), ...half(210, 100, "B"), ...half(65, 151, "C"), ...half(210, 151, "D")];
  const ends: [number, number][] = [[60, 190], [205, 335]];
  const tables = await tablesIn(lines, ends.flatMap(([x0, x1]) => [88, 105, 122, 139, 156, 173, 190].map((y) => rule(y, "stroke", x0, x1))));
  assert.deepEqual(tables.map((t) => t[0]), ["A|Yes|No", "B|Yes|No", "C|Yes|No", "D|Yes|No"]);
  assert.deepEqual(tables.map((t) => t.length), [3, 3, 3, 3]);
});

test("tables: two columns go on below the last line, and a header above the first line can have two rows", async () => {
  const pairs = [...row(100, ["Name", 70], ["Value", 200]), ...row(118, ["alpha", 70], ["1.5", 200]), ...row(133, ["beta", 70], ["2.5", 200]), ...row(146, ["gamma", 70], ["3.5", 200])];
  assert.deepEqual(await tablesIn(pairs, [rule(88), rule(105), rule(123)]), [["Name|Value", "alpha|1.5", "beta|2.5", "gamma|3.5"]]);
  const header = [...row(68, ["First", 180], ["Second", 260]), ...row(80, ["Name", 70], ["(kg)", 180], ["(cm)", 260]), ...[100, 113, 126].flatMap((y) => row(y, [`part ${y}`, 70], ["1.5", 180], ["2.5", 260]))];
  const [table] = await tablesIn(header, [rule(85), rule(131)]);
  assert.match(table![0]!, /First.*\|Second/);
  assert.equal(table!.at(-1), "part 126|1.5|2.5");
});

test("tables: a title above two columns with a line below it joins them not", async () => {
  const lines = [...row(100, ["Results of the two runs", 165]), ...row(116, ["Name", 70], ["First", 160], ["Second", 240]), ...[134, 147].flatMap((y) => row(y, ["alpha", 70], ["1.5", 160], ["2.5", 240]))];
  const [table] = await tablesIn(lines, [rule(88), rule(104, "stroke", 158, 290), rule(121), rule(152)]);
  assert.deepEqual(table!.slice(1), ["Name|First|Second", "alpha|1.5|2.5", "alpha|1.5|2.5"]);
});

test("tables: columns begin where their widest cells do, also where most rows have a dash, and a label above indented ones is a title", async () => {
  const lines = [
    ...row(100, ["Counted", 150], ["Merged", 190], ["Quick", 260]),
    ...row(118, ["Best", 70], ["0.9991", 150], ["0.9992313", 190], ["0.9993", 260]),
    ...row(130, ["Random", 70]),
    ...[142, 154, 166, 178, 190, 202, 214].flatMap((y, i) => row(y, [`run ${i}`, 76], ["0.9991", 150], ["-", 212], ["0.9993", 260])),
  ];
  const [table] = await tablesIn(lines, [rule(88), rule(105), rule(219)]);
  assert.deepEqual(table!.slice(0, 4), ["|Counted|Merged|Quick", "Best|0.9991|0.9992313|0.9993", "Random|||", "run 0|0.9991|-|0.9993"]);
});

test("tables: a line drawn between two columns says where they end, however wide the header above is", async () => {
  const lines = [...row(100, ["Sort", 70], ["A = b", 136], ["A = c", 206]), ...[118, 131, 144].flatMap((y) => row(y, ["one", 70], ["x", 150], ["y", 220]))];
  const [table] = await tablesIn(lines, [rule(88), rule(105), rule(150), ...upright(128, 100, 118, 131, 144), ...upright(198, 100, 118, 131, 144)]);
  assert.deepEqual(table!.slice(0, 2), ["Sort|A = b|A = c", "one|x|y"]);
});

test("tables: two tables with the same header under other titles are two, and none of their rows is lost", async () => {
  const part = (y: number, ...titles: string[]) => [
    ...row(y, [titles[0]!, 172], [titles[1]!, 272]),
    ...row(y + 14, ...["Mean", "Part", "Time", "Mean", "Part", "Time"].map((name, i): [string, number] => [name, 130 + i * 35])),
    ...[30, 44, 58].flatMap((step, i) => row(y + step, [`model ${i}`, 70], ...[1, 2, 3, 4, 5, 6].map((n): [string, number] => [`${n}.5`, 95 + n * 35]))),
  ];
  const rules = (y: number) => [rule(y - 11, "stroke", 125), rule(y + 3, "stroke", 125), ...[18, 33, 47, 62].map((step) => rule(y + step))];
  const tables = await tablesIn([...part(100, "Cats", "Dogs"), ...part(184, "Birds", "Fish")], [...rules(100), ...rules(184)]);
  assert.deepEqual(tables.map((t) => t.length), [5, 5]);
  assert.match(tables[1]![0]!, /Birds.*Fish/);
  assert.equal(tables[1]!.at(-1), "model 2|1.5|2.5|3.5|4.5|5.5|6.5");
});

test("tables: small print right below one belongs to it, and text in the usual size does not", async () => {
  const lines = [...row(100, ["Name", 70], ["Value", 260]), ...row(120, ["alpha", 70], ["1.5", 260]), ...row(133, ["beta", 70], ["2.5", 260])];
  const below = (size: number) => [line("Notes: the values are those of the first year, and", 155, { size }), line("none of them is exact.", 166, { size })];
  const kinds = async (size: number) => (await read([...lines, ...below(size)], [rule(88), rule(105), rule(138)])).slice(0, 2).map((b) => `${b.kind}: ${b.items[0]!.text}`);
  assert.match((await kinds(8))[1]!, /^caption: Notes: .* none of them is exact\.$/);
  assert.match((await kinds(10))[1]!, /^paragraph: Notes/);
});

test("tables: the caption between two tables as wide as each other belongs to the second", async () => {
  const table = (y: number, names: [string, string]) => [...row(y, ["Name", 70], [names[0], 180], [names[1], 260]), ...row(y + 15, ["alpha", 70], ["1.5", 180], ["2.5", 260]), ...row(y + 28, ["beta", 70], ["3.5", 180], ["4.5", 260])];
  const lines = [...table(50, ["First", "Second"]), line("Table 2: What the others have seen", 101), ...table(125, ["Third", "Fourth"])];
  const blocks = await read(lines, [rule(38), rule(54), rule(82), rule(113), rule(129), rule(157)]);
  assert.deepEqual(blocks.slice(0, 3).map((b) => [b.kind, b.items.length]), [["table", 3], ["caption", 1], ["table", 3]]);
});

test("tables: a double line drawn in short pieces is one line as well", async () => {
  const lines = [...row(100, ["Name", 70], ["Value", 260]), ...row(120, ["alpha", 70], ["1.5", 260]), ...row(133, ["beta", 70], ["2.5", 260])];
  const inPieces = (y: number) => Array.from({ length: 70 }, (_, i) => rule(y, "stroke", 60 + i * 4, 64 + i * 4));
  // A short line beside a row, as in a box, keeps the pieces from being dashes alone.
  const side = { kind: "stroke", box: { x0: 60, x1: 60.5, y0: 110, y1: 114 } } as const;
  assert.deepEqual(await tablesIn(lines, [rule(88), ...inPieces(105), ...inPieces(107.5), rule(138), side]), [["Name|Value", "alpha|1.5", "beta|2.5"]]);
});

test("tables: numbers with their errors have a column each, however close they stand", async () => {
  const close = (y: number, n: string, a: string, b: string, c: string) => row(y, [n, 70], [a, 84], [b, 133], [c, 182]);
  const lines = [...row(100, ["L", 70], ["ab", 95], ["cd", 145], ["ef", 195]), ...close(120, "24", "0.9705(6)", "0.9471(1)", "1.0131(5)"), ...close(133, "32", "0.9737(5)", "0.9536(1)", "1.0201(6)"), ...close(146, "48", "0.9774(8)", "0.9597(2)", "1.0301(7)")];
  assert.deepEqual(await tablesIn(lines, [rule(88, "stroke", 60, 240), rule(105, "stroke", 60, 240), rule(151, "stroke", 60, 240)]), [["L|ab|cd|ef", "24|0.9705(6)|0.9471(1)|1.0131(5)", "32|0.9737(5)|0.9536(1)|1.0201(6)", "48|0.9774(8)|0.9597(2)|1.0301(7)"]]);
});

test("tables: a range of years is one cell", async () => {
  const years = (y: number, name: string, from: string, to: string) => row(y, [name, 70], [from, 180], ["-", 203], [to, 211], ["12", 300]);
  const lines = [...row(100, ["Town", 70], ["Named between", 170], ["Streets", 290]), ...years(120, "Paris", "1202", "2011"), ...years(133, "Vienna", "1778", "2018"), ...years(146, "London", "1030", "2013")];
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(105), rule(151)]), [["Town|Named between|Streets", "Paris|1202 - 2011|12", "Vienna|1778 - 2018|12", "London|1030 - 2013|12"]]);
});

test("tables: a line under some columns keeps rows apart, and a label in the middle of them stands beside the first", async () => {
  const lines = [
    ...row(99, ["add", 190], ["a + b", 250]), ...row(104.5, ["Sums", 70]), ...row(110, ["take", 190], ["a - b", 250]),
    ...row(127, ["times", 190], ["a * b", 250]), ...row(132.5, ["Products", 70]), ...row(138, ["over", 190], ["a / b", 250]),
    ...row(155, ["none", 190], ["a", 250]), ...row(171, ["Else", 70], ["zero", 190], ["0", 250]),
  ];
  const graphics = [rule(88), rule(101.5, "stroke", 180, 340), rule(115), rule(129.5, "stroke", 180, 340), rule(143), rule(160), rule(176), ...upright(180, 99, 110, 127, 138, 155, 171), ...upright(240, 99, 110, 127, 138, 155, 171)];
  assert.deepEqual(await tablesIn(lines, graphics), [["Sums|add|a + b", "|take|a - b", "Products|times|a * b", "|over|a / b", "|none|a", "Else|zero|0"]]);
});

test("tables: what stands here and there between two drawn lines is one column", async () => {
  const lines = [["Event", "Time", "Place in time"], ["A", "8", "one"], ["B", "18", "two"], ["C", "24", "six"], ["D", "25", "ten"]].flatMap(([event, time, place], i) =>
    row(100 + i * 16, [event!, 70], [time!, 130], [place!, i === 0 ? 220 : 170 + i * 30]));
  const graphics = [rule(88), ...Array.from({ length: 5 }, (_, i) => rule(105 + i * 16)), ...upright(120, 100, 116, 132, 148, 164), ...upright(160, 100, 116, 132, 148, 164)];
  assert.deepEqual(await tablesIn(lines, graphics), [["Event|Time|Place in time", "A|8|one", "B|18|two", "C|24|six", "D|25|ten"]]);
});

test("tables: names of two lines in a header are one row beside a name of one line", async () => {
  const body = [...row(135, ["alpha", 70], ["1.5", 180], ["2.5", 260]), ...row(148, ["beta", 70], ["3.5", 180], ["4.5", 260])];
  const rules = [rule(88), rule(118), rule(153)];
  const wrapped = [...row(100, ["Name", 70], ["Starting", 180], ["Finishing", 260]), ...row(112, ["time", 180], ["time", 260])];
  assert.deepEqual(await tablesIn([...wrapped, ...body], rules), [["Name|Starting time|Finishing time", "alpha|1.5|2.5", "beta|3.5|4.5"]]);
  const units = [...row(100, ["Name", 70], ["Starting", 180], ["Finishing", 260]), ...row(112, ["s", 180], ["ms", 260])];
  assert.deepEqual((await tablesIn([...units, ...body], rules))[0]!.slice(0, 2), ["Name|Starting|Finishing", "|s|ms"]);
});

test("tables: words set far apart in a cell of several lines stay in it, however many there are", async () => {
  const lines = [
    ...row(100, ["No", 70], ["What it finds", 110], ["Time", 240], ["Rows", 300]),
    ...row(120, ["1", 70], ["Find all the records", 110], ["25.35", 240], ["3600", 300]), ...row(132, ["on", 110], ["the", 130], ["30th", 155], ["of", 190]), ...row(144, ["June there.", 110]),
    ...row(164, ["2", 70], ["Find some of records", 110], ["28.01", 240], ["1200", 300]),
  ];
  const rules = [88, 106, 150, 170].map((y) => rule(y));
  assert.deepEqual(await tablesIn(lines, rules), [["No|What it finds|Time|Rows", "1|Find all the records on the 30th of June there.|25.35|3600", "2|Find some of records|28.01|1200"]]);
});

test("tables: between lines under some columns, lines that would not fit into one are one row", async () => {
  const entry = (y: number, name: string, from: [string, string], to: [string, string]) => [
    ...row(y, [from[0], 180], [to[0], 270]), ...row(y + 5, [name, 70], ["weekly", 130]), ...row(y + 10, [from[1], 180], [to[1], 270]),
  ];
  const lines = [
    ...row(100, ["Samples", 70], ["Step", 130], ["Training set", 180], ["Testing set", 270]),
    ...entry(120, "No. 1", ["First", "40 weeks (83%)"], ["Last 8", "weeks (17%)"]), ...entry(144, "No. 2", ["First", "44 weeks (92%)"], ["Last 4", "weeks (8%)"]),
  ];
  const upright = [120, 170, 260].map((x): PdfGraphic => ({ kind: "stroke", box: { x0: x, x1: x + 0.5, y0: 88, y1: 160 } }));
  const below = rule(133.5, "stroke", 170, 340);
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(106), below, rule(160), ...upright]), [["Samples|Step|Training set|Testing set", "No. 1|weekly|First 40 weeks (83%)|Last 8 weeks (17%)", "No. 2|weekly|First 44 weeks (92%)|Last 4 weeks (8%)"]]);
});

test("tables: one right above a picture is no part of it, however small its type is", async () => {
  const small = (y: number, ...cells: [string, number][]) => cells.map(([text, x]) => line(text, y, { x, size: 7.5 }));
  const lines = [
    ...small(70, ["Event", 70], ["First", 180], ["Second", 260]), ...small(84, ["Rain", 70], ["0.15", 180], ["0.20", 260]), ...small(98, ["Snow", 70], ["0.28", 180], ["0.44", 260]),
    line("Figure 1. What was seen in the sky.", 215, { size: 9 }),
  ];
  const picture: PdfGraphic = { kind: "image", box: { x0: 65, x1: 335, y0: 105, y1: 200 } };
  assert.deepEqual(await tablesIn(lines, [rule(60), rule(74), rule(88), rule(102), picture]), [["Event|First|Second", "Rain|0.15|0.20", "Snow|0.28|0.44"]]);
});

test("tables: a header between two lines is one right below a caption as small, and with no line at the foot", async () => {
  const small = (y: number, ...cells: [string, number][]) => cells.map(([text, x]) => line(text, y, { x, size: 9 }));
  const lines = [
    line("Table 1. How much there is of each.", 78, { size: 9 }), ...small(91, ["amount of each sign", 120]),
    ...small(104, ["0.50", 120], ["I-X-Y", 200]), ...small(115, ["0.25", 120], ["I-X-Z", 200]), ...small(126, ["0.75", 120], ["I-Y-Z", 200]),
  ];
  assert.equal((await tablesIn(lines, [rule(82), rule(94)]))[0]?.length, 4);
});

test("tables: two short double lines are a narrow table, with rows set apart and its header above them", async () => {
  const double = (y: number) => [rule(y, "stroke", 100, 205), rule(y + 2, "stroke", 100, 205)];
  const lines = [...row(80, ["No", 105], ["Size", 140], ["Left", 180]), ...row(108, ["1", 105], ["999", 140], ["7", 180]), ...row(130, ["2", 105], ["886", 140], ["8", 180]), ...row(152, ["3", 105], ["8864", 150]), ...row(174, ["4", 105], ["885", 140], ["9", 180])];
  const [table] = await tablesIn(lines, [...double(92), ...double(182)]);
  assert.deepEqual(table?.map((r) => r.split("|")[0]), ["No", "1", "2", "3", "4"]);
  const single = [rule(92, "stroke", 100, 205), rule(182, "stroke", 100, 205)];
  assert.ok(!(await tablesIn(lines, single)).some((t) => t.length === 5));
});

test("tables: a header above the first line can stand right below a caption in the size of the text", async () => {
  const lines = [
    line("Table 1: The sizes of all that were found in the", 76, { x: 60 }), line("two years.", 88, { x: 60 }),
    ...row(100, ["Name", 70], ["(1,0)", 180], ["(0,1)", 260]),
    ...row(118, ["alpha", 70], ["1.5", 180], ["2.5", 260]), ...row(130, ["beta", 70], ["3.5", 180], ["4.5", 260]),
  ];
  const kinds = await tablesIn(lines, [rule(105), rule(135)]);
  assert.deepEqual(kinds, [["Name|(1,0)|(0,1)", "alpha|1.5|2.5", "beta|3.5|4.5"]]);
});

test("tables: rows in small type stand no further apart than those around them", async () => {
  const small = (y: number, ...cells: [string, number][]) => cells.map(([text, x]) => line(text, y, { x, size: 7 }));
  const lines = [...row(100, ["Name", 70], ["Left", 180], ["Right", 260]), ...small(128, ["a + b", 70], ["c", 180], ["d", 260]), ...small(156, ["a - b", 70], ["e", 180], ["f", 260]), ...row(180, ["alpha", 70], ["1.5", 180], ["2.5", 260])];
  assert.deepEqual(await tablesIn(lines, [rule(88), rule(190)]), [["Name|Left|Right", "a + b|c|d", "a - b|e|f", "alpha|1.5|2.5"]]);
});

test("tables: below a header in words with one line, names in the middle of their two lines go on", async () => {
  const lines = [
    ...row(100, ["nothing", 130], ["length", 200], ["weight", 270]),
    ...row(118, ["impossible", 130], ["slow", 200], ["slow", 270]), ...row(124, ["Ones", 70]), ...row(130, ["now", 130], ["(1)", 200], ["(2)", 270]),
    ...row(148, ["impossible", 130], ["fast", 200], ["slow", 270]), ...row(154, ["Twos", 70]), ...row(160, ["now", 130], ["(3)", 200], ["(4)", 270]),
  ];
  const [table] = await tablesIn(lines, [rule(105)]);
  assert.deepEqual(table?.map((r) => r.split("|")[0]).filter(Boolean), ["Ones", "Twos"]);
});

test("tables: one below a caption whose last line opens with the name of another figure is no drawing", async () => {
  const caption = ["Figure 6. The same for all of the other ones that we have seen, in two colours,", "with a line for each of them that goes from the left to the right, and with the", "values of the years before and after it, where there are any, all drawn as in", "Figure 5. See the text."];
  const drawing: PdfGraphic = { kind: "fill", box: { x0: 100, x1: 300, y0: 5, y1: 25 } };
  const lines = [...caption.map((text, i) => line(text, 50 + i * 9, { size: 8 })), ...row(112, ["Name", 70], ["Value", 260]), ...row(130, ["alpha", 70], ["1.5", 260]), ...row(143, ["beta", 70], ["2.5", 260])];
  assert.deepEqual(await tablesIn(lines, [drawing, rule(100), rule(117), rule(148)]), [["Name|Value", "alpha|1.5", "beta|2.5"]]);
});

test("tables: between lines, numbers with an E or from one to another keep their rows apart", async () => {
  const part = (y: number, n: number) => [...row(y, [`e = ${n}`, 70]), ...row(y + 12, ["Errors of it", 70], [`1.${n}E-07`, 180], [`2.${n}E+03`, 260]), ...row(y + 24, ["Time of it", 70], [`3.${n}E-07`, 180], [`5% to ${n}%`, 260])];
  const lines = [...row(100, ["Size", 70], ["One", 180], ["Two", 260]), ...[6, 7, 8].flatMap((n) => part(118 + (n - 6) * 42, n))];
  const [table] = await tablesIn(lines, [88, 105, 147, 189, 231].map((y) => rule(y)));
  assert.deepEqual(table?.slice(1, 4), ["e = 6||", "Errors of it|1.6E-07|2.6E+03", "Time of it|3.6E-07|5% to 6%"]);
});

test("tables: a number, its sign and its error are one cell, and so are a number and a power of ten", async () => {
  const error = (y: number, ...values: string[]) => row(y, ["alpha", 70], [values[0]!, 150], ["±", 182], [values[1]!, 200], [values[2]!, 260], ["109", 283]);
  const lines = [...row(100, ["Name", 70], ["Size", 165], ["Speed", 270]), ...error(118, "18.36", "14.33", "88.1"), ...error(130, "10.83", "17.01", "79.2"), ...error(142, "26.39", "25.22", "40.6"), ...error(154, "12.76", "11.84", "22.7")];
  const [table] = await tablesIn(lines, [rule(88), rule(105), rule(160)]);
  assert.deepEqual(table?.slice(0, 2), ["Name|Size|Speed", "alpha|18.36 ± 14.33|88.1 109"]);
});

test("tables: where rows begin with a cell in each column, a line with most of them can go on with these", async () => {
  const entry = (y: number, n: number) => [
    ...row(y, ["Finding the stars", 60], [`[${n}]`, 155], ["All of them in one", 180], ["A telescope and", 280]),
    ...row(y + 12, ["by their light", 60], ["long list", 180], ["a computer", 280]),
  ];
  const lines = [...row(100, ["Use", 60], ["Ref", 155], ["Data", 180], ["Means", 280]), ...[1, 2, 3].flatMap((n) => entry(90 + n * 28, n))];
  const [table] = await tablesIn(lines, [rule(88, "stroke", 55, 360), rule(105, "stroke", 55, 360), rule(192, "stroke", 55, 360)]);
  assert.deepEqual(table?.slice(1), [1, 2, 3].map((n) => `Finding the stars by their light|[${n}]|All of them in one long list|A telescope and a computer`));
});

test("tables: the sign between a number and its error begins no column in the header", async () => {
  const entry = (y: number, name: string, [a, b, error]: [string, string, string]) => row(y, [name, 70], [a, 140], [b, 190], ["18.36", 240], ["±", 272], [error, 284]);
  const lines = [...row(100, ["one", 142], ["two", 192], ["m", 262], ["±", 270], ["s", 290]), ...entry(118, "alpha", ["33.8", "15.6", "14.33"]), ...entry(130, "beta", ["17.6", "13.6", "17.01"]), ...entry(142, "gamma", ["14.6", "10.9", "11.84"])];
  const [table] = await tablesIn(lines, [rule(88), rule(105), rule(148)]);
  assert.deepEqual(table?.slice(0, 2), ["|one|two|m ± s", "alpha|33.8|15.6|18.36 ± 14.33"]);
});

test("tables: names with a share in brackets make one row with a name in the middle of their two lines", async () => {
  const entry = (y: number, name: string) => row(y, [name, 70], ["-5.0%", 170], ["-8.6%", 270]);
  const header = [...row(100, ["Process heat", 160], ["Process heat", 260]), ...row(106, ["Potential", 70]), ...row(112, ["low (9.7%)", 165], ["mid (47.8%)", 262])];
  const [table] = await tablesIn([...header, ...entry(132, "alpha"), ...entry(144, "beta")], [rule(88), rule(118), rule(150)]);
  assert.deepEqual(table?.slice(0, 2), ["Potential|Process heat low (9.7%)|Process heat mid (47.8%)", "alpha|-5.0%|-8.6%"]);
});

test("tables: the words of a header can stand wide apart where each column begins with one of them", async () => {
  const entry = (y: number, name: string) => row(y, [name, 60], ["218", 150], ["84.2", 250]);
  const lines = [...row(100, ["Name", 60], ["Invested", 150], ["costs", 215], ["Invested", 250], ["costs", 315]), ...entry(118, "alpha"), ...entry(130, "beta"), ...entry(142, "gamma")];
  const [table] = await tablesIn(lines, [rule(88, "stroke", 55, 360), rule(105, "stroke", 55, 360), rule(148, "stroke", 55, 360)]);
  assert.equal(table?.[0], "Name|Invested costs|Invested costs");
});

test("tables: rows of cells with no line around them are a table right below their caption", async () => {
  const cells = (y: number) => [...row(y, ["a", 120], ["0.01", 180], ["1.0", 240]), ...row(y + 12, ["b", 120], ["0.36", 180], ["0.5", 240]), ...row(y + 24, ["c", 120], ["0.25", 180], ["0.7", 240])];
  const rows = ["a|0.01|1.0", "b|0.36|0.5", "c|0.25|0.7"];
  assert.deepEqual(await tablesIn([line(PROSE, 100), line("Table 1: Shares of each", 140, { x: 120 }), ...cells(160), line(PROSE, 220)], []), [rows]);
  assert.deepEqual(await tablesIn([line(PROSE, 100), ...cells(140), line("Table 1: Shares of each", 190, { x: 120 }), line(PROSE, 220)], []), [rows]);
  // Without a caption it can be anything, and as close to other lines it is a piece of something larger.
  assert.deepEqual(await tablesIn([line(PROSE, 100), ...cells(140), line(PROSE, 220)], []), []);
  assert.deepEqual(await tablesIn([line(PROSE, 100), line("Table 1: Shares of each", 140, { x: 120 }), ...cells(160), line(PROSE, 196), line(PROSE, 208)], []), []);
});

test("tables: a caption in small capitals goes on in a line with few large ones", async () => {
  const cells = [...row(160, ["alpha", 120], ["0.01", 200]), ...row(172, ["beta", 120], ["0.36", 200]), ...row(184, ["gamma", 120], ["0.25", 200])];
  const blocks = await read([line("TABLE I", 110, { x: 180, size: 8 }), line("RESULTS FOR THE SEQUENCES OF A", 120, { x: 120, size: 8 }), line("CYCLIC CODE IN THE INTERVAL", 130, { x: 125, size: 6.4 }), line("[0, 12].", 140, { x: 180, size: 8 }), ...cells], []);
  assert.equal(blocks.find((b) => b.kind === "caption")?.items[0]!.text, "RESULTS FOR THE SEQUENCES OF A CYCLIC CODE IN THE INTERVAL [0, 12].");
  assert.equal(blocks.filter((b) => b.kind === "table").length, 1);
});

test("tables: two rows between the same lines stay two where the words of the second had room in the first, or a label has ended", async () => {
  const wide = "the words of a line that is as wide as its column";
  const lines = [
    ...row(100, ["Kind", 60], ["Sentence", 120]),
    ...row(120, ["Input", 60], ["a short one", 120]), ...row(132, ["Output", 60], [wide, 120]),
    ...row(150, ["Input", 60], [wide, 120]), ...row(162, ["of this table", 120]), ...row(174, ["Output", 60], ["a short one", 120]),
  ];
  const [table] = await tablesIn(lines, [rule(88, "stroke", 55, 370), rule(105, "stroke", 55, 370), rule(137, "stroke", 55, 370), rule(180, "stroke", 55, 370)]);
  assert.deepEqual(table, ["Kind|Sentence", "Input|a short one", `Output|${wide}`, `Input|${wide} of this table`, "Output|a short one"]);
});

test("tables: a header above the first line can name only the columns it stands over, beside two without a name", async () => {
  const entry = (y: number, group: string, name: string) => row(y, [group, 60], [name, 120], ["1.39", 180], ["2.54", 240], ["2.87", 300]);
  const lines = [...row(100, ["Tree", 180], ["Forest", 240], ["Graph", 300]), ...entry(120, "all", "flat"), ...entry(132, "some", "round"), ...entry(144, "none", "open")];
  const [table] = await tablesIn(lines, [rule(108), rule(150)]);
  assert.equal(table?.[0], "||Tree|Forest|Graph");
});

test("tables: a caption goes on where its lines stand far apart, and over a line with wide spaces", async () => {
  const small = (text: string, y: number, x = PAGE.left): PdfLine => line(text, y, { x, size: 9 });
  const cells = [...row(200, ["alpha", 120], ["0.01", 200]), ...row(222, ["beta", 120], ["0.36", 200]), ...row(244, ["gamma", 120], ["0.25", 200])];
  const far = Array.from({ length: 12 }, (_, i) => line(PROSE, 300 + i * 20));
  const page = [small("Table 1: The values that were measured in each of the first", 110), small("years, of which", 128), small("the last one was the best of all those", 128, 140), ...cells, ...far];
  const engine: PdfEngine = { open: async () => ({ pageCount: 1, page: async () => ({ width: PAGE.width, height: PAGE.height, lines: page, graphics: [] }), drawing: async () => "", close: () => {} }) };
  const blocks = blocksOf(valid(await importPdf(new Uint8Array([1]), engine)));
  assert.equal(blocks[0]!.kind, "caption");
  assert.equal(blocks[0]!.items[0]!.text, "The values that were measured in each of the first years, of which the last one was the best of all those");
});

test("tables: text below the shorter one of two tables that stand side by side stays", async () => {
  const cells = (n: number, x: number): [string, number][] => [[`name ${n}`, x], [`${n}.5`, x + 90]];
  const lines = [0, 1, 2, 3, 4, 5].flatMap((n) => row(100 + n * 13, ...cells(n, 65), ...(n < 4 ? cells(n + 20, 215) : [])));
  const text = [line("Both were made in the same", 152, { x: 210 }), line("year by the same people.", 165, { x: 210 })];
  const rules = [88, 104, 170].map((y) => rule(y, "stroke", 60, 195)).concat([88, 104, 143].map((y) => rule(y, "stroke", 205, 340)));
  const blocks = await read([...lines, ...text], rules);
  assert.deepEqual(blocks.filter((b) => b.kind === "table").map((b) => b.items.length), [6, 4]);
  assert.ok(blocks.some((b) => b.items[0]!.text === "Both were made in the same year by the same people."), JSON.stringify(blocks.map((b) => b.items[0]!.text)));
});

test("tables: text beside a narrow one is none of its cells", async () => {
  const lines = [98, 115, 145].map((y) => rule(y, "stroke", 50, 175));
  const cells = [...row(110, ["Name", 55], ["Value", 135], ["Notes about the whole house", 210]), ...row(125, ["alpha", 55], ["10", 135], ["are set to the right of it", 210]), ...row(140, ["beta", 55], ["20", 135], ["and go on for a third line", 210])];
  assert.deepEqual(await tablesIn(cells, lines), [["Name|Value", "alpha|10", "beta|20"]]);
  assert.match((await read(cells, lines)).filter((b) => b.kind === "paragraph").map((b) => b.items[0]!.text).join(" "), /Notes about the whole house are set to the right of it and go on/);
});

test("tables: one without lines can stand as close to its caption as its rows do to each other", async () => {
  const cells = [["Name", "Count", "Class"], ["Alpha", "10", "Low"], ["Bravo", "20", "Mid"], ["Gamma", "30", "High"]].flatMap(([a, b, c], i) => row(89 + i * 13, [a!, 65], [b!, 160], [c!, 250]));
  assert.equal((await tablesIn([line("Table 1. Results by name.", 76, { x: 65, size: 8 }), ...cells], [])).length, 1);
});

test("tables: what says how to use the next one, between the lines of two in smaller type, is in neither", async () => {
  const small = (y: number, ...cells: [string, number][]) => cells.map(([text, x]) => line(text, y, { x, size: 7 }));
  const part = (y: number, names: [string, string], value: string) => [...small(y, [names[0], 64], [names[1], 200]), ...small(y + 15, ["one of them", 64], [value, 200]), ...small(y + 30, ["two of them", 64], [`${value}5`, 200])];
  const lines = [...part(60, ["Income", "Tax to pay"], "11"), line("Use this one if you are married or live with others.", 116, { x: 60 }), ...part(140, ["Income", "Tax for both"], "22")];
  const tables = await tablesIn(lines, [rule(48), rule(65), rule(98), rule(124), rule(145), rule(178)]);
  assert.deepEqual(tables, [["Income|Tax to pay", "one of them|11", "two of them|115"], ["Income|Tax for both", "one of them|22", "two of them|225"]]);
});
