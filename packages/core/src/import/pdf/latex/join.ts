import type { Box } from "../engine.ts";
import { ACCENTS, FUNCTIONS } from "./names.ts";
import { byX, coverOf, hangingAt, heightOf, isPrimeSign, middleX, middleY, mostAgreed, spreadFrom, topOf, without, type Line, type Node } from "./node.ts";

export type ReadLine = (nodes: readonly Node[]) => Line;

/** Puts together what is drawn as several signs but is one: arrows, strokes, dots, words, accents. */
export function joinSigns(nodes: readonly Node[], readLine: ReadLine): Node[] {
  return joinAccents(joinArrowsOver(joinWords(joinDots(joinArrows(nodes))), readLine), readLine);
}

const isPiece = (node: Node, piece: string): boolean => node.kind === "piece" && node.piece === piece;
const isSign = (node: Node, latex: string): boolean => node.kind === "sign" && node.latex === latex;

// MARK: Brackets in an index

/** Brackets that grow come in the sizes of the text, also in an index. What they hold says which line they are on. */
export function fitBrackets(nodes: readonly Node[]): Node[] {
  const list = [...nodes];
  for (const open of nodes) {
    if (open.kind !== "bracket" || open.side === "close") continue;
    const at = list.indexOf(open);
    const close = byX(list.filter((n) => n.kind === "bracket" && n.box.x0 > open.box.x1 && (open.side === "open" ? n.side === "close" : n.latex === open.latex) && Math.abs(middleY(n) - middleY(open)) < 0.02 && Math.abs(heightOf(n) - heightOf(open)) < 0.05))[0];
    if (!close || at < 0) continue;
    const inside = list.filter((n) => middleX(n) > open.box.x0 && middleX(n) < close.box.x1 && n !== open && n !== close && middleY(n) > open.box.y0 && middleY(n) < open.box.y1);
    if (inside.length === 0) continue;
    const main = inside.reduce((a, b) => (b.size > a.size ? b : a));
    if (main.size > 0.85 * open.size) continue;
    const y = mostAgreed(inside.filter((n) => n.size > main.size * 0.85).map((n) => n.y), 0.02);
    const isOnLine = Math.abs(y - 0.25 * main.size - middleY(open)) < 0.2 * open.size;
    // An index beside a bracket is above or below its middle. A fraction is both, and its halves are smaller than its line.
    const isFraction = main.size < 0.6 && inside.every((n) => n.size < 0.6) && Math.abs(middleY({ ...main, box: coverOf(inside) }) - middleY(open)) < 0.1 * open.size;
    if (!isOnLine && !isFraction) continue;
    const line = isOnLine ? { y, size: main.size } : { y: middleY(open) + 0.175, size: 0.7 };
    list[at] = { ...open, ...line };
    list[list.indexOf(close)] = { ...close, ...line };
  }
  return list;
}

// MARK: Arrows and strokes

/** What a sign becomes together with the one that touches it at its right. In this order: a long arrow is itself put together first. */
const TOGETHER: readonly { left: string; right: string; latex: string }[] = [
  { left: "-", right: "\\to", latex: "\\longrightarrow" }, { left: "\\leftarrow", right: "-", latex: "\\longleftarrow" },
  { left: "\ue010", right: "\\longrightarrow", latex: "\\longmapsto" }, { left: "\ue010", right: "\\to", latex: "\\mapsto" }, { left: "\ue011", right: "\\to", latex: "\\hookrightarrow" }, { left: "\\leftarrow", right: "\ue012", latex: "\\hookleftarrow" },
  { left: "=", right: "\\Rightarrow", latex: "\\Longrightarrow" }, { left: "\\Leftarrow", right: "=", latex: "\\Longleftarrow" }, { left: "\\Leftarrow", right: "\\Rightarrow", latex: "\\Longleftrightarrow" },
  { left: "\\leftarrow", right: "\\to", latex: "\\longleftrightarrow" },
  // An arrow that grows has as many lines in it as it needs.
  { left: "-", right: "\\longrightarrow", latex: "\\longrightarrow" }, { left: "\\longleftarrow", right: "-", latex: "\\longleftarrow" },
];

/** Signs that have a command of their own when a stroke goes through them. */
const STRUCK: Record<string, string> = { "=": "\\neq", "\\in": "\\notin", "|": "\\nmid", "\\|": "\\nparallel" };

type Strikable = Extract<Node, { kind: "sign" | "bracket" }>;

/** The sign that a stroke goes through. */
function struckBy(stroke: Node, nodes: readonly Node[]): Strikable | undefined {
  const off = (n: Node) => Math.abs(middleX(n) - middleX(stroke));
  return nodes
    .filter((n): n is Strikable => n.kind === "sign" || (n.kind === "bracket" && n.side === "either"))
    .filter((n) => Math.abs(n.y - stroke.y) < 0.05 && n.box.x0 < stroke.box.x1 + 0.05 && n.box.x1 > stroke.box.x0 - 0.05)
    .sort((a, b) => off(a) - off(b))[0];
}

function joinArrows(nodes: readonly Node[]): Node[] {
  let list = [...nodes];
  for (const stroke of nodes.filter((n) => isPiece(n, "\u0338"))) {
    const struck = struckBy(stroke, list);
    if (!struck) continue;
    const latex = STRUCK[struck.latex] ?? `\\not${/^\\/.test(struck.latex) ? "" : " "}${struck.latex}`;
    list = [...without(list, [stroke, struck]), { ...struck, kind: "sign", latex, box: coverOf([struck, stroke]) }];
  }
  for (const { left, right, latex } of TOGETHER) {
    const isLeft = (n: Node) => isPiece(n, left) || isSign(n, left);
    for (const first of byX(list.filter(isLeft)).reverse()) {
      for (let a: Node | undefined = first; a && isLeft(a) && list.includes(a); ) {
        const { box, y }: Node = a;
        const b: Node | undefined = list.find((n) => n !== a && isSign(n, right) && Math.abs(n.y - y) < 0.02 && n.box.x0 < box.x1 + 0.02 && middleX(n) > (box.x0 + box.x1) / 2);
        const both: Node | undefined = b && { ...b, kind: "sign", latex, box: coverOf([a, b]) };
        if (b && both) list = [...without(list, [a, b]), both];
        a = both;
      }
    }
  }
  // "≳" is often set by hand: a sign over a tilde.
  for (const tilde of list.filter((n) => isSign(n, "\\sim"))) {
    const upper = list.find((n) => (isSign(n, ">") || isSign(n, "<")) && Math.abs(middleX(n) - middleX(tilde)) < 0.08 && n.box.y1 > tilde.box.y0 - 0.25 && middleY(n) < tilde.box.y0);
    if (upper) list = [...without(list, [tilde, upper]), { ...tilde, kind: "sign", latex: isSign(upper, ">") ? "\\gtrsim" : "\\lesssim", box: coverOf([tilde, upper]), y: middleY({ ...tilde, box: coverOf([tilde, upper]) }) + 0.25 * tilde.size }];
  }
  // "ℏ" is an h with a line through it.
  for (const line of list.filter((n) => isPiece(n, "¯"))) {
    const h = list.find((n) => isSign(n, "h") && Math.abs(middleX(n) - middleX(line)) < 0.15 * n.size && line.box.y0 > n.box.y0 && line.box.y1 < middleY(n));
    if (h) list = [...without(list, [line, h]), { ...h, kind: "sign", latex: "\\hbar" }];
  }
  // "≅" is a tilde over an equals sign.
  for (const tilde of list.filter((n) => isSign(n, "\\sim"))) {
    const equal = list.find((n) => isSign(n, "=") && Math.abs(middleX(n) - middleX(tilde)) < 0.08 && n.box.y0 > tilde.box.y0 && n.box.y0 - tilde.box.y1 < 0.2);
    if (equal) list = [...without(list, [tilde, equal]), { ...equal, kind: "sign", latex: "\\cong", box: coverOf([tilde, equal]) }];
  }
  return list;
}

const ARROWS_OVER: Record<string, string> = { "\\to": "\\overrightarrow", "\\longrightarrow": "\\overrightarrow", "\\leftarrow": "\\overleftarrow", "\\longleftarrow": "\\overleftarrow", "\\leftrightarrow": "\\overleftrightarrow", "\\longleftrightarrow": "\\overleftrightarrow" };

/** An arrow right on top of some letters, as wide as they are, belongs to them. In a row of its own it has neighbours, other than such arrows. */
function joinArrowsOver(nodes: readonly Node[], readLine: ReadLine): Node[] {
  let list = [...nodes];
  const isOnLetters = ({ box }: Node) => nodes.some((n) => n.kind === "sign" && middleX(n) > box.x0 && middleX(n) < box.x1 && n.box.y0 - box.y1 > -0.05 && n.box.y0 - box.y1 < 0.3);
  const isInRow = (n: Node) => n.kind !== "piece" && !(n.kind === "sign" && ARROWS_OVER[n.latex] && isOnLetters(n));
  for (const arrow of nodes) {
    const command = arrow.kind === "sign" ? ARROWS_OVER[arrow.latex] : undefined;
    if (!command) continue;
    const { x0, x1, y1 } = arrow.box;
    const body = list.filter((n) => n !== arrow && middleX(n) > x0 && middleX(n) < x1 && middleY(n) > y1 && n.box.y0 < y1 + 0.9);
    const isAlone = !list.some((n) => n !== arrow && !body.includes(n) && isInRow(n) && Math.abs(n.y - arrow.y) < 0.3 && Math.max(n.box.x0 - x1, x0 - n.box.x1) < 1);
    if (body.length === 0 || !isAlone) continue;
    const letters = coverOf(body);
    const main = body.reduce((a, b) => (b.size > a.size ? b : a));
    const isAsWide = Math.abs(letters.x0 - x0) < 0.25 && Math.abs(letters.x1 - x1) < 0.25;
    // A small arrow is a label, and one over small letters has them as its label.
    const isOfSameSize = arrow.size > 0.85 * main.size && main.size > 0.85 * Math.min(1, arrow.size);
    if (!isAsWide || Math.abs(letters.y0 - y1) > 0.3 || !isOfSameSize) continue;
    list = [...without(list, [arrow, ...body]), { kind: "covered", command, side: "over", body: readLine(body), box: { ...letters, y0: arrow.box.y0 }, y: main.y, size: main.size }];
  }
  return list;
}

// MARK: Dots

/** Three dots in a row, on top of each other or falling. */
function joinDots(nodes: readonly Node[]): Node[] {
  let list = [...nodes];
  for (const latex of [".", "\\cdot"]) {
    for (const first of byX(list.filter((n) => isSign(n, latex)))) {
      if (!list.includes(first)) continue;
      const dots = list.filter((n) => isSign(n, latex) && n !== first && Math.abs(n.size - first.size) < 0.05);
      for (const [dx, dy, name] of [[0.45, 0, latex === "." ? "\\ldots" : "\\cdots"], [0, 0.4, "\\vdots"], [0.4, 0.3, "\\ddots"]] as const) {
        const next = (from: Node) => dots.find((n) => Math.abs(n.box.x0 - from.box.x0 - dx * first.size) < 0.12 && Math.abs(n.y - from.y - dy * first.size) < (dy === 0 ? 0.02 : 0.15));
        const [second] = [next(first)];
        const third = second && next(second);
        if (!second || !third) continue;
        const own = [first, second, third];
        list = [...without(list, own), { kind: "sign", latex: name, box: coverOf(own), y: dy === 0 ? first.y : middleY(second) + 0.25, size: first.size }];
        break;
      }
    }
  }
  return joinColons(list);
}

/** Two small full stops on top of each other are the colon of a ":=" that is set by hand. It stands at the middle of its line. */
function joinColons(nodes: readonly Node[]): Node[] {
  let list = [...nodes];
  for (const lower of nodes.filter((n) => isSign(n, ".") && n.size < 0.85)) {
    const upper = list.find((n) => isSign(n, ".") && Math.abs(n.box.x0 - lower.box.x0) < 0.02 && Math.abs(n.size - lower.size) < 0.02 && lower.y - n.y > 0.15 * lower.size && lower.y - n.y < 0.5 * lower.size);
    if (!upper) continue;
    const box = coverOf([upper, lower]);
    const size = Math.min(1, lower.size / 0.7);
    list = [...without(list, [upper, lower]), { kind: "sign", latex: ":", box, y: (box.y0 + box.y1) / 2 + 0.25 * size, size }];
  }
  return list;
}

// MARK: Words

/** Letters of a text font that touch are a word, but not one with an accent of its own. So are two words with the space of a sentence between. */
function joinWords(nodes: readonly Node[]): Node[] {
  type Letter = Node & { kind: "sign" };
  const isLetter = (n: Node): n is Letter => n.kind === "sign" && n.face !== undefined && n.face !== "italic" && n.face !== "bold italic" && /^[A-Za-z-]$/.test(n.latex);
  const letters = byX(nodes.filter(isLetter));
  const runs: Letter[][] = [];
  for (const letter of letters) {
    const word = runs.find((w) => { const last = w.at(-1)!; return last.face === letter.face && isBeside(last, letter, -0.1, 0.16); });
    if (word) word.push(letter);
    else runs.push([letter]);
  }
  const accents = nodes.filter((n) => n.kind === "piece" && ACCENTS[n.piece]);
  const words = runs.flatMap((run) => splitAtAccents(run, accents));
  // A hyphen at the end of a word is a minus.
  for (const word of words) if (word.length > 1 && word.at(-1)!.latex === "-") words.push([word.pop()!]);
  const single = new Set(words.filter((w) => w.length === 1).flat());
  const joined = words.filter((w) => w.length > 1).map((w): Node & { kind: "word" } => ({ kind: "word", text: w.map((l) => l.latex).join(""), face: w[0]!.face!, box: coverOf(w), y: w[0]!.y, size: w[0]!.size }));
  const phrases: (Node & { kind: "word" })[] = [];
  for (const word of byX(joined)) {
    const isNextTo = (p: Node) => isBeside(p, word, 0.16, 0.65) && !nodes.some((n) => middleX(n) > p.box.x1 && middleX(n) < word.box.x0 && n.box.y0 < word.y && n.box.y1 > word.box.y0);
    const i = phrases.findIndex((p) => p.face === word.face && isNextTo(p) && !FUNCTIONS[word.text] && !FUNCTIONS[p.text]);
    if (i < 0) phrases.push(word);
    else phrases[i] = { ...phrases[i]!, text: `${phrases[i]!.text} ${word.text}`, box: coverOf([phrases[i]!, word]) };
  }
  const named = phrases.map((p): Node => (p.face === "upright" && FUNCTIONS[p.text] ? { kind: "operator", latex: `\\${p.text}`, isWord: true, ...(FUNCTIONS[p.text] === "plain" ? { isPlain: true } : {}), box: p.box, y: p.y, size: p.size } : p));
  // One slanted letter is a variable, whatever font it is from.
  const letter = (n: Node): Node => (n.kind === "sign" && n.face === "text italic" ? { ...n, face: "italic" } : n);
  return [...nodes.filter((n) => !isLetter(n) || single.has(n)).map(letter), ...named];
}

/** A letter with an accent stands alone. One accent over the middle of all letters is that of the word. */
function splitAtAccents<Letter extends Node>(word: readonly Letter[], accents: readonly Node[]): Letter[][] {
  const isOver = (a: Node, box: Box) => a.box.x1 - a.box.x0 < box.x1 - box.x0 && Math.abs(middleX(a) - (box.x0 + box.x1) / 2) < 0.15 * a.size && Math.abs(box.y0 - a.box.y1) < 0.3 * a.size;
  const own = accents.filter((a) => word.some((n) => isOver(a, n.box)));
  if (own.length === 0 || (own.length === 1 && isOver(own[0]!, coverOf(word)))) return [[...word]];
  const parts: Letter[][] = [];
  let isOpen = false;
  for (const letter of word) {
    const isAccented = own.some((a) => isOver(a, letter.box));
    if (isOpen && !isAccented) parts.at(-1)!.push(letter);
    else parts.push([letter]);
    isOpen = !isAccented;
  }
  return parts;
}

function isBeside(a: Node, b: Node, from: number, to: number): boolean {
  const gap = (b.box.x0 - a.box.x1) / a.size;
  return Math.abs(a.y - b.y) < 0.02 && Math.abs(a.size - b.size) < 0.03 && gap > from && gap < to;
}

// MARK: Accents

function joinAccents(nodes: readonly Node[], readLine: ReadLine): Node[] {
  let list = [...nodes];
  const accents = nodes.filter((n) => n.kind === "piece" && ACCENTS[n.piece]);
  // The lowest first, as an accent can stand on another.
  for (const accent of [...accents].sort((a, b) => b.box.y1 - a.box.y1)) {
    if (accent.kind !== "piece") continue;
    const { latex, wide } = ACCENTS[accent.piece]!;
    const [x0, x1] = [accent.box.x0 - 0.12, accent.box.x1 + 0.12];
    // The narrowest wide tilde of TeX has 0.55, and its plain one at most 0.42 in the smallest type.
    const isWide = wide !== undefined && accent.box.x1 - accent.box.x0 > 0.5 * accent.size;
    // A wide one is above the indices of what it covers.
    const reach = isWide ? 0.45 : 0.35;
    const under = list.filter((n) => n !== accent && n.kind !== "bracket" && n.box.y1 > accent.box.y1 && n.box.y0 > accent.box.y0 - 0.05 && topOf(n) - accent.box.y1 < reach && n.size > accent.size * 0.6);
    // Of accents side by side, each has the letters it is closest to.
    const beside = accents.filter((a) => a !== accent && Math.abs(a.box.y0 - accent.box.y0) < 0.1);
    const isOwn = (n: Node) => middleX(n) > x0 && middleX(n) < x1 && !beside.some((a) => Math.abs(middleX(n) - middleX(a)) < Math.abs(middleX(n) - middleX(accent)));
    const covered = isWide ? withoutMarksAround(under.filter(isOwn)) : [];
    // An index that goes on past the accent is not under it.
    const inside = covered.filter((n) => !covered.some((m) => m.size > n.size * 1.2) || !list.some((o) => !covered.includes(o) && isBeside(n, o, -0.1, 0.3)));
    // A slanted letter leans out from under its accent.
    const closest = under.filter((n) => n.box.x0 < middleX(accent) + 0.1 && n.box.x1 > middleX(accent) - 0.3).sort((a, b) => Math.abs(middleX(a) + 0.05 - middleX(accent)) - Math.abs(middleX(b) + 0.05 - middleX(accent)))[0];
    // Over a single letter a wide accent can reach out a little.
    const isOfMore = inside.length > 1 || (inside.length === 1 && accent.box.x1 - accent.box.x0 > inside[0]!.box.x1 - inside[0]!.box.x0 + 0.5);
    const body = isOfMore ? centredUnder(accent, inside, list) : closest ? [closest] : [];
    if (body.length === 0) continue;
    const main = body.reduce((a, b) => (b.size > a.size ? b : a));
    // An accent can reach out over its neighbours, but takes no place in the line.
    const letters = coverOf(body);
    list = [...without(list, [accent, ...body]), { kind: "covered", command: isWide ? wide : latex, side: "over", body: readLine(body), box: { ...coverOf([accent, ...body]), x0: letters.x0, x1: letters.x1 }, y: main.y, size: main.size }];
  }
  return list;
}

/** An accent is no wider than what it covers and stands over the middle of it. Where that isn't so with the letters under it, their neighbours are covered too. */
function centredUnder(accent: Node, letters: readonly Node[], nodes: readonly Node[]): readonly Node[] {
  const off = (own: readonly Node[]) => Math.abs(middleX({ ...accent, box: coverOf(own) }) - middleX(accent));
  const isWideEnough = (own: readonly Node[]) => coverOf(own).x0 < accent.box.x0 + 0.15 && coverOf(own).x1 > accent.box.x1 - 0.15;
  const { y, size } = letters.reduce((a, b) => (b.size > a.size ? b : a));
  const isSmall = (n: Node | undefined) => n !== undefined && n.size < 0.85 * size;
  const row = byX(nodes.filter((n) => n.kind !== "piece" && n.box.y0 > accent.box.y0 && topOf(n) < y + 0.2 && n.box.y1 < y + 0.6));
  const [first, last] = [row.indexOf(byX(letters)[0]!), row.indexOf(byX(letters).at(-1)!)];
  if (first < 0 || last < 0) return letters;
  // Something low between two letters is covered as well.
  const whole = row.slice(first, last + 1);
  if (off(whole) < 0.15 && isWideEnough(whole)) return whole;
  // A longer run can happen to be centred too, so what sticks out counts against it.
  const cost = (own: readonly Node[]) => off(own) + 0.05 * (coverOf(own).x1 - coverOf(own).x0);
  let best: readonly Node[] | undefined;
  for (let from = first; from >= 0 && row[from]!.kind !== "bracket"; from--) for (let to = last; to < row.length && row[to]!.kind !== "bracket"; to++) {
    const run = row.slice(from, to + 1);
    // All indices of a letter are covered, or none of them.
    const isWhole = !isSmall(run[0]) && !(isSmall(run.at(-1)) && isSmall(row[to + 1]));
    if (isWhole && isWideEnough(run) && off(run) < 0.08 && (!best || cost(run) < cost(best))) best = run;
  }
  return best ?? whole;
}

/** A comma or a colon stands beside what an accent covers. Over a narrow letter the accent only reaches out to it. A prime does too when it is raised as far as it is without an accent. */
function withoutMarksAround(nodes: readonly Node[]): Node[] {
  const list = byX(nodes);
  const isMark = (n: Node) => n.kind === "sign" && (/^[,:;.]$/.test(n.latex) || (isPrimeSign(n) && list[0]!.y - n.y > 0.32 * list[0]!.size));
  const letters = list.filter((n) => !isMark(n));
  return letters.length === 0 ? [] : list.slice(list.indexOf(letters[0]!), list.indexOf(letters.at(-1)!) + 1);
}

interface Brace { readonly side: "over" | "under"; readonly pieces: readonly Node[]; readonly box: Box }

/** The braces that lie, the narrowest first. TeX draws one as four tips, and other fonts have it as a single sign. */
function bracesIn(nodes: readonly Node[]): Brace[] {
  const braces: Brace[] = [];
  let tips = byX(nodes.filter((n) => isPiece(n, "⏞") || isPiece(n, "⏟")));
  for (let first = tips[0]; first; first = tips[0]) {
    const isWhole = first.box.x1 - first.box.x0 > first.size;
    const pieces = isWhole ? [first] : tips.filter((t) => Math.abs(middleY(t) - middleY(first!)) < 0.5).slice(0, 4);
    // The left end says which way a brace opens.
    braces.push({ side: isPiece(first, "⏞") ? "over" : "under", pieces, box: coverOf(pieces) });
    tips = without(tips, pieces);
  }
  const width = ({ box }: Brace) => box.x1 - box.x0;
  return braces.sort((a, b) => width(a) - width(b));
}

/** Braces that lie, with what they span and the small label at their tip. */
export function joinBraces(nodes: readonly Node[], readLine: ReadLine): Node[] {
  let list = [...nodes];
  for (;;) {
    const [brace, ...others] = bracesIn(list);
    if (!brace) return list;
    const { side, pieces: own, box } = brace;
    const rest = without(list, [brace, ...others].flatMap((b) => b.pieces)).filter((n) => middleX(n) > box.x0 && middleX(n) < box.x1);
    const inside = rest.filter((n) => (side === "over" ? n.box.y0 > box.y0 : n.box.y1 < box.y1));
    // Beside a sum with limits, the letters of its line and its other limit are further away from the brace.
    const body = spreadFrom(inside.filter((n) => (side === "over" ? n.box.y0 < box.y1 + 1.2 : n.box.y1 > box.y0 - 1.2)), inside, 0.28);
    const beyond = rest.filter((n) => n.size < 0.85 && (side === "over" ? n.box.y1 < box.y0 + 0.2 : n.box.y0 > box.y1 - 0.2));
    const near = beyond.filter((n) => (side === "over" ? n.box.y1 > box.y0 - 0.7 : n.box.y0 < box.y1 + 0.7));
    // With a sign on top of another, the rest of the label is further away.
    const label = [...new Set(near.flatMap((n) => hangingAt(n, beyond, 0)))];
    const main = body.filter((n) => !label.includes(n));
    if (main.length === 0) return without(list, own);
    const line = main.reduce((a, b) => (b.size > a.size ? b : a));
    list = [...without(list, [...own, ...main, ...label]), {
      kind: "covered", command: side === "over" ? "\\overbrace" : "\\underbrace", side, body: readLine(main), ...(label.length > 0 ? { label: readLine(label) } : {}),
      box: coverOf([...own, ...main, ...label]), y: line.y, size: line.size,
    }];
  }
}

export const isTall = (node: Node): boolean => heightOf(node) > 1.15 * node.size;
