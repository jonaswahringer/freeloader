import { isTall } from "./join.ts";
import { RELATIONS } from "./names.ts";
import { coverOf, heightOf, middleY, type Face, type Item, type Line, type Node } from "./node.ts";

/** The sizes TeX sets a formula in: on its own line, in a line of text, in an index, and in an index of that. */
type Style = "display" | "text" | "script" | "smallest";
const INDEX: Record<Style, Style> = { display: "script", text: "script", script: "smallest", smallest: "smallest" };
const HALF: Record<Style, Style> = { display: "text", text: "script", script: "smallest", smallest: "smallest" };

export function writeFormula(line: Line): string {
  const only = line.items.length === 1 ? line.items[0]! : undefined;
  if (only?.node?.kind === "table" && only.node.open === undefined && !only.lower && !only.upper) return writeRows(only.node.rows.map((r) => r[0]!));
  return writeOwnLine(line);
}

/** A line of its own is set large, unless its signs say something else. */
function writeOwnLine(line: Line, mark?: Item): string {
  if (!isInText(line)) return writeLine(line, "display", mark);
  // A command for the size only holds up to the next "&".
  const text = writeLine(line, "text", mark, "& \\textstyle ");
  return mark !== undefined && mark === line.items[0] ? text : `\\textstyle ${text}`;
}

/** In a line of text, sums and integrals are about as tall as the letters around them. */
function isInText(line: Line): boolean {
  const heights = largeSigns(line).map(heightOf);
  return heights.length > 0 && Math.max(...heights) < 1.25;
}

/** The sums and integrals that are on the line itself, also those in a root. */
const largeSigns = ({ items }: Line): Node[] => items.flatMap(({ node }) => {
  if (node?.kind === "root") return largeSigns(node.body);
  return node?.kind === "operator" && !node.isWord && !node.under && !node.over ? [node] : [];
});

/** Lines of one formula, lined up at the first relation of each where they are in the print. */
function writeRows(rows: readonly Line[]): string {
  const at = rows.map((row) => row.items.find((item) => isRelation(item)));
  const places = at.flatMap((item) => (item?.node ? [item.node.box.x0] : []));
  const isAligned = places.length > 1 && Math.max(...places) - Math.min(...places) < 0.15;
  const lines = rows.map((row, i) => writeOwnLine(row, isAligned ? (at[i] ?? row.items[0]) : undefined)).map(startRow);
  const name = isAligned ? "aligned" : "gathered";
  return `\\begin{${name}} ${lines.join(" \\\\ ")} \\end{${name}}`;
}

/** After a new line, a square bracket would say how far down it is. */
const startRow = (row: string): string => (row.startsWith("[") ? `{} ${row}` : row);

const isRelation = ({ node }: Item): boolean => node?.kind === "sign" && RELATIONS.has(node.latex);

/** In front of the item `mark`, the lines of a formula are lined up. */
function writeLine({ items }: Line, style: Style, mark?: Item, start = "& "): string {
  const partners = pairBrackets(items);
  const parts: string[] = [];
  items.forEach((item, i) => {
    const space = i === 0 ? "" : item.gap < 0.9 ? (isSpaced(items[i - 1]!, item) ? "\\ " : "") : item.gap < 1.9 ? "\\quad " : "\\qquad ";
    const part = `${space}${item === mark ? start : ""}${writeItem(item, style, partners.get(i))}`;
    if (i > 0 && item !== mark && isInNumber(items, i)) parts[parts.length - 1] += part;
    else parts.push(part);
  });
  return joinWords(parts);
}

/** Whether a digit or a decimal point goes on with the number before it. */
function isInNumber(items: readonly Item[], i: number): boolean {
  const isDigit = (at: number) => isPlain(items[at], /^[0-9]$/);
  // A "1" has much space of its own beside it, but less than the narrowest space between two numbers.
  const isJoined = (at: number) => items[at - 1]?.lower === undefined && items[at - 1]?.upper === undefined && items[at]!.gap < 0.22 * (items[at]!.node?.size ?? 1);
  if (!isJoined(i)) return false;
  if (isDigit(i)) return isDigit(i - 1) || (isPlain(items[i - 1], /^\.$/) && isDigit(i - 2) && isJoined(i - 1));
  return isPlain(items[i], /^\.$/) && isDigit(i - 1) && i + 1 < items.length && isDigit(i + 1) && isJoined(i + 1);
}

/** A sign that is written as it is, without a command for its style. */
const isPlain = (item: Item | undefined, latex: RegExp): boolean => item?.node?.kind === "sign" && latex.test(item.node.latex) && dress(item.node.latex, item.node.face) === item.node.latex;

/** TeX sets no space of its own beside a word such as "where". */
const isSpaced = (before: Item, { node, gap }: Item): boolean => gap > 0.2 && before.node !== undefined && [before.node, node].some((n) => n?.kind === "word") && ![before.node, node].some((n) => n?.kind === "sign" && !/^[A-Za-z0-9]$/.test(n.latex) && (n.face === undefined || n.latex === "-"));

/** A command that ends in a letter needs a space before the next letter. Elsewhere one space keeps the parts apart. */
const joinWords = (parts: readonly string[]): string => parts.filter((p) => p !== "").join(" ");

function writeItem(item: Item, style: Style, partner: "left" | "right" | undefined): string {
  const { node, lower, upper } = item;
  const own = node ? integralStyle(node, style) : style;
  if (own !== style) return `{\\${own}style ${writeItem(item, own, partner)}}`;
  const base = node ? writeNode(node, style, partner) : "{}";
  const index = INDEX[style];
  const primes = upper ? primesOf(upper) : 0;
  const below = lower ? `_{${writeLine(lower, index)}}` : "";
  if (!upper) return base + below;
  if (primes === upper.items.length) return `${base}${"'".repeat(primes)}${below}`;
  return `${base}${below}^{${writeLine(upper, index)}}`;
}

/** An integral can be larger in a fraction or a matrix than TeX makes it there, or smaller on a line of its own. Its limits stand elsewhere then. */
function integralStyle(node: Node, style: Style): Style {
  if (node.kind !== "operator" || !/int$/.test(node.latex) || (style !== "display" && style !== "text")) return style;
  const height = heightOf(node) / node.size;
  return height > 1.8 ? "display" : height < 1.4 ? "text" : style;
}

/** How many primes a raised line starts with. */
function primesOf({ items }: Line): number {
  const other = items.findIndex(({ node, lower, upper }) => !(node?.kind === "sign" && node.latex === "\\prime") || lower || upper);
  return other < 0 ? items.length : other;
}

function writeNode(node: Node, style: Style, partner?: "left" | "right"): string {
  switch (node.kind) {
    case "sign": return dress(node.latex, node.face);
    case "word": return writeWord(node.text, node.face);
    case "piece": return "";
    case "operator": return writeOperator(node, style);
    case "bracket": {
      if (partner) return `\\${partner}${node.latex}`;
      return isTall(node) ? `${sizeCommand(heightOf(node) / node.size)}${node.latex}` : node.latex;
    }
    case "fraction": return writeFraction(node, style);
    case "root": return `\\sqrt${node.index ? `[${writeLine(node.index, "smallest")}]` : ""}{${writeLine(node.body, style)}}`;
    case "group": return `{${writeLine(node.body, style)}}`;
    case "covered": {
      if (node.command.endsWith("set")) return `${node.command}{${writeLine(node.label!, INDEX[style])}}{${writeLine(node.body, style)}}`;
      const label = node.label ? `${node.side === "over" ? "^" : "_"}{${writeLine(node.label, INDEX[style])}}` : "";
      return `${node.command}{${writeLine(node.body, style)}}${label}`;
    }
    case "table": {
      if (node.open === undefined && node.size > 0.85) return writeRows(node.rows.map((row) => row[0]!));
      if (isBinomial(node)) return writeBinomial(node, style);
      return isSmall(node) ? writeSmallRows(node) : writeTable(node);
    }
  }
}

/** Brackets that are taller than the text and have a partner grow with what is between them. */
function pairBrackets(items: readonly Item[]): Map<number, "left" | "right"> {
  const partners = new Map<number, "left" | "right">();
  const open: number[] = [];
  items.forEach(({ node, lower, upper }, i) => {
    if (node?.kind !== "bracket" || !isTall(node)) return;
    // A bar stands between two brackets as often as it opens something, so a bracket looks for its own kind first.
    const mirrored = open.map((at) => isMirrored(items[at]!.node!, node)).lastIndexOf(true);
    if (mirrored >= 0) open.length = mirrored + 1;
    const last = open.at(-1);
    const other = last === undefined ? undefined : items[last]!.node!;
    const closes = other?.kind === "bracket" && Math.abs(heightOf(other) - heightOf(node)) < 0.3 && (node.side === "close" || (node.side === "either" && other.latex === node.latex));
    if (closes) {
      const at = open.pop()!;
      if (isGrown(node, items.slice(at + 1, i))) partners.set(at, "left").set(i, "right");
      // A bar with an index stands behind something, as in "the derivative at x = 0", and opens nothing.
    } else if (node.side === "open" || (node.side === "either" && !lower && !upper)) open.push(i);
  });
  return partners;
}

const MIRRORED: Record<string, string> = { "(": ")", "[": "]", "\\{": "\\}", "\\langle": "\\rangle", "\\lfloor": "\\rfloor", "\\lceil": "\\rceil" };

const isMirrored = (a: Node, b: Node): boolean => a.kind === "bracket" && b.kind === "bracket" && MIRRORED[a.latex] === b.latex && Math.abs(heightOf(a) - heightOf(b)) < 0.3;

/** Whether a bracket is as tall as TeX makes it for what it holds. A taller or a lower one was asked for by its size. */
function isGrown(bracket: Node, items: readonly Item[]): boolean {
  const height = heightOf(bracket) / bracket.size;
  // A bar grows in finer steps in some fonts than in others, so a bar of the first size says its size.
  if (bracket.kind === "bracket" && bracket.side === "either" && height < 1.5) return false;
  const axis = middleY(bracket);
  const nodes = items.flatMap(nodesOf);
  if (nodes.length === 0) return height > LARGEST;
  const box = coverOf(nodes);
  const needed = (2 * Math.max(axis - box.y0, box.y1 - axis)) / bracket.size;
  return height > 0.7 * needed && (height > LARGEST || height < needed + 0.75);
}

/** No command for the size gives a bracket as tall as this. */
const LARGEST = 3.2;

const nodesOf = ({ node, lower, upper }: Item): Node[] => [...(node ? [node] : []), ...[lower, upper].flatMap((line) => line?.items.flatMap(nodesOf) ?? [])];

function sizeCommand(height: number): string {
  if (height < 1.5) return "\\big";
  if (height < 2.1) return "\\Big";
  return height < 2.7 ? "\\bigg" : "\\Bigg";
}

function writeOperator({ latex, under, over }: Node & { kind: "operator" }, style: Style): string {
  const isStacked = under !== undefined || over !== undefined;
  // Words and sums have it below by themselves on a line of their own, integrals never do.
  const isUsual = style === "display" && !/int$/.test(latex);
  const limits = isStacked && !isUsual ? "\\limits" : "";
  const index = INDEX[style];
  return `${latex}${limits}${under ? `_{${writeLine(under, index)}}` : ""}${over ? `^{${writeLine(over, index)}}` : ""}`;
}

function writeFraction({ top, bottom }: Node & { kind: "fraction" }, style: Style): string {
  const half = Math.max(top.size, bottom.size);
  // Halves as large as an index make it a fraction of a line of text, also when it stands in one.
  const own = half > 0.85 ? "display" : half > 0.6 || style === "display" ? "text" : style;
  const command = own === style ? "\\frac" : own === "display" ? "\\dfrac" : "\\tfrac";
  return `${command}{${writeLine(top, HALF[own])}}{${writeLine(bottom, HALF[own])}}`;
}

const MATRICES: Record<string, string> = { "( )": "pmatrix", "[ ]": "bmatrix", "\\{ \\}": "Bmatrix", "| |": "vmatrix", "\\| \\|": "Vmatrix", "\\{ ": "cases" };

type Table = Node & { kind: "table" };

function writeTable({ rows, open, close, bars, rules }: Table): string {
  const lines = rows.map((row, i) => `${rules.includes(i) ? "\\hline " : ""}${startRow(row.map((cell) => writeLine(cell, "text")).join(" & "))}`).join(" \\\\ ") + (rules.includes(rows.length) ? " \\\\ \\hline" : "");
  if (open === undefined) return `\\substack{${lines}}`;
  const matrix = MATRICES[`${open} ${close ?? ""}`];
  if (matrix && bars.length === 0 && rules.length === 0 && (matrix !== "cases" || rows[0]!.length < 3)) return `\\begin{${matrix}} ${lines} \\end{${matrix}}`;
  const bar = (at: number) => (bars.includes(at) ? "|" : "");
  const columns = `${rows[0]!.map((_, i) => `${bar(i)}c`).join("")}${bar(rows[0]!.length)}`;
  return `\\left${open} \\begin{array}{${columns}} ${lines} \\end{array} \\right${close ?? "."}`;
}

/** Two rows in small type between brackets of the line's own size. */
const isSmall = ({ rows, open, size, bars, rules }: Table): boolean => open !== undefined && bars.length + rules.length === 0 && rows.length === 2 && rows.every((row) => row.length === 1 && row[0]!.size < 0.85 * size);

function writeSmallRows({ rows, open, close }: Table): string {
  return `\\left${open} \\substack{${rows.map((row) => startRow(writeLine(row[0]!, "script"))).join(" \\\\ ")}} \\right${close}`;
}

/** The halves of a large binomial are as far apart as those of a fraction. The rows of a matrix are closer, or as far as they were told to be. */
function isBinomial(table: Table): boolean {
  if (table.open !== "(" || table.close !== ")") return false;
  if (isSmall(table)) return true;
  const { rows, bars, rules } = table;
  if (rows.length !== 2 || rows.some((row) => row.length !== 1) || bars.length + rules.length > 0) return false;
  const [top, bottom] = rows.map((row) => row[0]!.items.find((item) => item.node)?.node?.y);
  return top !== undefined && bottom !== undefined && Math.abs(bottom - top - 1.363) < 0.03;
}

function writeBinomial(table: Table, style: Style): string {
  const own = !isSmall(table) ? "display" : style === "display" ? "text" : style;
  const binomial = `\\binom${table.rows.map((row) => `{${writeLine(row[0]!, HALF[own])}}`).join("")}`;
  return own === style ? binomial : `{\\${own}style ${binomial}}`;
}

// MARK: Letters

const FACES: Record<Face, string> = {
  italic: "", "text italic": "\\mathit", upright: "\\mathrm", bold: "\\mathbf", "bold italic": "\\boldsymbol", calligraphic: "\\mathcal", script: "\\mathscr", fraktur: "\\mathfrak", blackboard: "\\mathbb", sans: "\\mathsf", mono: "\\mathtt",
};

function dress(latex: string, face: Face | undefined): string {
  if (face === undefined || latex === "-") return latex;
  if (/^[0-9]$/.test(latex)) return face === "bold" || face === "bold italic" ? `\\mathbf{${latex}}` : face === "blackboard" ? `\\mathbb{${latex}}` : latex;
  // Greek letters have their own slant.
  if (latex.length > 1) return face.startsWith("bold") ? `\\boldsymbol{${latex}}` : latex;
  return FACES[face] ? `${FACES[face]}{${latex}}` : latex;
}

function writeWord(text: string, face: Face): string {
  if (!/[ -]/.test(text)) return `${FACES[face]}{${text}}`;
  if (face === "text italic") return `\\textit{${text}}`;
  return face === "upright" ? `\\text{${text}}` : `${FACES[face]}{${text.replaceAll(" ", "\\ ")}}`;
}
