import type { Box } from "../engine.ts";

/** How a letter is drawn, where that is a part of what it means. Only the italic of a text font makes words: in that of a math font, each letter is a variable. */
export type Face = "italic" | "text italic" | "upright" | "bold" | "bold italic" | "calligraphic" | "script" | "fraktur" | "blackboard" | "sans" | "mono";

/**
 * A part of a formula and its place. Lengths are in em of the formula, and y goes down.
 * What was read as one thing, such as a fraction, takes the place of the signs it was read from.
 */
export type Node = Placed & Content;

export interface Placed {
  readonly box: Box;
  /** The baseline of the line it stands on. */
  readonly y: number;
  /** The size of type of that line: 1, about 0.7 in an index, and about 0.5 in an index of that. */
  readonly size: number;
}

export type Content =
  | { readonly kind: "sign"; readonly latex: string; readonly face?: Face | undefined }
  | { readonly kind: "word"; readonly text: string; readonly face: Face }
  /** A sum, an integral or a word such as "lim", with what stands under and over it. A plain word, such as "sin", has nothing there. */
  | { readonly kind: "operator"; readonly latex: string; readonly under?: Line; readonly over?: Line; readonly isWord?: true; readonly isPlain?: true }
  | { readonly kind: "bracket"; readonly latex: string; readonly side: "open" | "close" | "either" }
  | { readonly kind: "fraction"; readonly top: Line; readonly bottom: Line }
  | { readonly kind: "root"; readonly body: Line; readonly index?: Line }
  /** An accent, a line or a brace over or under something. */
  | { readonly kind: "covered"; readonly command: string; readonly body: Line; readonly label?: Line; readonly side: "over" | "under" }
  | { readonly kind: "table"; readonly rows: readonly (readonly Line[])[]; readonly open?: string; readonly close?: string; readonly bars: readonly number[]; readonly rules: readonly number[] }
  /** Several things that are raised or lowered at as one. */
  | { readonly kind: "group"; readonly body: Line }
  /** A sign that is drawn over the next one, or pieces of an arrow. They are gone once the signs are joined. */
  | { readonly kind: "piece"; readonly piece: string };

/** Things side by side, each with what is lowered and raised at its right. */
export interface Line {
  readonly items: readonly Item[];
  readonly size: number;
}

export interface Item {
  /** Without one, the raised and lowered signs stand in front of the next item. */
  readonly node?: Node;
  readonly lower?: Line;
  readonly upper?: Line;
  /** The space in front of it. */
  readonly gap: number;
}

/** Whether the line makes no sense as mathematics: then something was read wrong, or a part of the formula is missing. */
export function isSenseless({ items }: Line): boolean {
  return items.some((item, i) => {
    const { node, lower, upper } = item;
    // A piece found no place, a sum has two lower ends, or an index stands at nothing.
    if (node?.kind === "piece" || (node?.kind === "operator" && ((node.under && lower) || (node.over && upper)))) return true;
    if (!node && !isPrime(upper) && (i === items.length - 1 || item.gap === 0 && i > 0)) return true;
    return [lower, upper, ...(node ? linesIn(node) : [])].some((line) => line !== undefined && isSenseless(line));
  });
}

export const isPrimeSign = (node: Node | undefined): boolean => node?.kind === "sign" && node.latex === "\\prime";

/** A prime of the smallest type is written as an index of an index. */
export const isPrime = (line: Line | undefined): boolean => line?.items.length === 1 && isPrimeSign(line.items[0]!.node);

function linesIn(node: Node): (Line | undefined)[] {
  switch (node.kind) {
    case "operator": return [node.under, node.over];
    case "fraction": return [node.top, node.bottom];
    case "root": return [node.body, node.index];
    case "covered": return [node.body, node.label];
    case "group": return [node.body];
    case "table": return node.rows.flat();
    case "sign": case "word": case "bracket": case "piece": return [];
  }
}

export const middleX = ({ box }: Placed): number => (box.x0 + box.x1) / 2;
export const middleY = ({ box }: Placed): number => (box.y0 + box.y1) / 2;
export const heightOf = ({ box }: Placed): number => box.y1 - box.y0;
/** Where a letter would start at its place. Dots and commas are low in their row, and it starts further up. */
export const topOf = ({ box, y, size }: Placed): number => Math.min(box.y0, y - 0.43 * size);

export function cover(boxes: readonly Box[]): Box {
  return {
    x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)),
  };
}

export const coverOf = (nodes: readonly Placed[]): Box => cover(nodes.map((n) => n.box));
export const byX = <P extends Placed>(nodes: readonly P[]): P[] => [...nodes].sort((a, b) => a.box.x0 - b.box.x0);

/** The size most of the line is set in: that of its largest signs. */
export const largest = (nodes: readonly Placed[]): number => Math.max(...nodes.map((n) => n.size));

export function without<T>(list: readonly T[], taken: Iterable<T>): T[] {
  const gone = new Set(taken);
  return list.filter((item) => !gone.has(item));
}

/** The value most of the others agree with, give or take. */
export function mostAgreed(values: readonly number[], reach: number): number {
  const votes = (v: number) => values.filter((other) => Math.abs(other - v) <= reach).length;
  return values.reduce((best, v) => (votes(v) > votes(best) ? v : best), values[0]!);
}

/** All that is about as high as this sign, or as what is as high as it. Small signs can be `slack` further up or down. */
export const hangingAt = (first: Node, nodes: readonly Node[], slack: number): Node[] => spreadFrom([first], nodes, slack);

/** Some signs and all that hangs at them without a gap, one after the other. */
export function spreadFrom(seeds: readonly Node[], nodes: readonly Node[], slack: number): Node[] {
  const own = [...seeds];
  if (own.length === 0) return own;
  for (let before = 0; before !== own.length; ) {
    before = own.length;
    const area = coverOf(own);
    for (const n of nodes) {
      const more = n.size < 0.85 ? slack : -0.05;
      if (!own.includes(n) && n.box.y0 < area.y1 + more && n.box.y1 > area.y0 - more) own.push(n);
    }
  }
  return own;
}

export const width = (box: Box): number => box.x1 - box.x0;

export const centreOf = (nodes: readonly Node[]): number => middleX({ box: coverOf(nodes), y: 0, size: 0 });

export type Bracket = Extract<Node, { readonly kind: "bracket" }>;

export const isBracket = (n: Node): n is Bracket => n.kind === "bracket";
