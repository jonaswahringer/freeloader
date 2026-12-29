import type { Picture } from "../../format/schema.ts";
import type { Box } from "./engine.ts";
import { parseSvg, writeSvg, type SvgNode } from "./svg.ts";

/** One thing drawn on a page: a letter, a line, a shape, an image. */
export interface Mark {
  /** The edges of the ink, not of the letter's line. */
  readonly box: Box;
  readonly kind: "glyph" | "shape" | "image";
  /** Letters only: the character, where it is known, and the point on the baseline it was set at. */
  readonly text?: string;
  readonly x?: number;
  readonly baseline?: number;
  /** Letters only. */
  readonly size?: number;
}

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const EVERYWHERE: Box = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
/** For a machine to read, or without a meaning in a picture. */
const NOT_KEPT = /^(?:data-text|xml:space|inkscape:.*|xmlns:inkscape)$/;

/**
 * What was worked out about the letters. Every page brings the outlines of its letters
 * again, so the drawings of a book share one of these.
 */
export class Outlines {
  readonly #extents = new Map<string, Box | undefined>();
  readonly #rounded = new Map<string, string>();

  extentOf(path: string): Box | undefined {
    if (!this.#extents.has(path)) this.#extents.set(path, pathExtent(path));
    return this.#extents.get(path);
  }

  round(path: string): string {
    let short = this.#rounded.get(path);
    if (short === undefined) this.#rounded.set(path, (short = rounded(path)));
    return short;
  }
}

/** A page's drawing, taken apart so that some of its marks can be drawn on their own. */
export class Drawing {
  readonly marks: readonly Mark[];
  readonly #root: SvgNode;
  readonly #named = new Map<string, SvgNode>();
  readonly #nodes = new Map<Mark, SvgNode>();
  readonly #places = new Map<Mark, Matrix>();
  readonly #groups = new Map<SvgNode, SvgNode>();
  readonly #extents = new Map<string, Box | undefined>();

  readonly #outlines: Outlines;

  constructor(svg: string, outlines = new Outlines()) {
    this.#outlines = outlines;
    this.#root = parseSvg(svg);
    this.#collectNames(this.#root);
    const marks: Mark[] = [];
    for (const child of this.#root.children) this.#collect(child, IDENTITY, EVERYWHERE, marks);
    this.marks = marks;
  }

  /** The marks as a picture, all other ink left out. `unit` is the size of the text around it. */
  cut(marks: Iterable<Mark>, unit: number): Picture {
    const kept = new Set<SvgNode>();
    let area: Box | undefined;
    for (const mark of marks) {
      // With the groups it is in.
      for (let node = this.#nodes.get(mark); node && !kept.has(node); node = this.#groups.get(node)) kept.add(node);
      area = area ? union(area, mark.box) : mark.box;
    }
    const { x0, y0, x1, y1 } = grow(area ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, 1);
    const [width, height] = [x1 - x0, y1 - y0];
    const content = this.#root.children.flatMap((child) => this.#keep(child, kept));
    const used = this.#definitions(content);
    const all = [...used, ...content];
    const root: SvgNode = {
      tag: "svg",
      attributes: new Map([
        ["xmlns", "http://www.w3.org/2000/svg"], ["xmlns:xlink", "http://www.w3.org/1999/xlink"],
        ["width", short(width)], ["height", short(height)], ["viewBox", [x0, y0, width, height].map(short).join(" ")],
      ]),
      children: used.length > 0 ? [{ tag: "defs", attributes: new Map(), children: used }, ...content] : content,
    };
    return {
      type: "image/svg+xml",
      data: writeSvg(root),
      width: round(width / unit), height: round(height / unit),
      ...(all.every(isInk) ? { ink: true as const } : {}),
    };
  }

  /**
   * The lines and areas of a shape one by one, as a file can draw all lines of a formula in one go.
   * A white area is paper, such as the one Word lays under each formula. A white line may stand on something dark.
   */
  partsOf(mark: Mark): readonly Box[] {
    const [node, matrix] = [this.#nodes.get(mark), this.#places.get(mark)];
    if (node?.tag !== "path" || !matrix) return [mark.box];
    const reach = node.attributes.has("stroke") ? Number(node.attributes.get("stroke-width") ?? 0) / 2 : 0;
    const parts = (node.attributes.get("d") ?? "").split(/(?=M)/).flatMap((path) => {
      const extent = pathExtent(path);
      const box = extent && intersection(transform(grow(extent, reach), matrix), mark.box);
      return box ? [box] : [];
    });
    return isWhite(node) ? parts.filter((box) => Math.min(box.x1 - box.x0, box.y1 - box.y0) < THICKEST_LINE) : parts;
  }

  #collectNames(node: SvgNode): void {
    const id = node.attributes.get("id");
    if (id !== undefined) this.#named.set(id, node);
    for (const child of node.children) this.#collectNames(child);
  }

  #collect(node: SvgNode, outer: Matrix, clip: Box, out: Mark[]): void {
    if (isDefinition(node)) return;
    const matrix = concat(matrixOf(node), outer);
    if (node.tag === "g") {
      const inside = this.#clipOf(node, matrix, clip);
      for (const child of node.children) {
        this.#groups.set(child, node);
        this.#collect(child, matrix, inside, out);
      }
      return;
    }
    const target = this.#target(node);
    const extent = this.#extentOf(node, target);
    const box = extent && intersection(transform(extent, matrix), clip);
    if (!box) return;
    const isGlyph = node.tag === "use" && !!target && isLetter(target);
    const mark: Mark = isGlyph
      ? { box, kind: "glyph", text: textOf(node), x: matrix[4], baseline: matrix[5], size: Math.hypot(matrix[2], matrix[3]) }
      : { box, kind: (target ?? node).tag === "image" ? "image" : "shape" };
    this.#nodes.set(mark, node);
    if (mark.kind === "shape") this.#places.set(mark, matrix);
    out.push(mark);
  }

  #clipOf(group: SvgNode, matrix: Matrix, outer: Box): Box {
    const clip = this.#reference(group.attributes.get("clip-path"));
    if (clip?.tag !== "clipPath") return outer;
    // The outline's own transform comes on top of the group's.
    const boxes = clip.children.flatMap((c) => this.#extentOf(c) ? [transform(this.#extentOf(c)!, concat(matrixOf(c), matrix))] : []);
    return (boxes.length > 0 && intersection(boxes.reduce(union), outer)) || { x0: 0, y0: 0, x1: 0, y1: 0 };
  }

  /** What an element covers before its own transform. */
  #extentOf(node: SvgNode, target = this.#target(node)): Box | undefined {
    const number = (name: string) => Number(node.attributes.get(name) ?? 0);
    switch (node.tag) {
      case "path": {
        const path = node.attributes.get("d") ?? "";
        const box = isLetter(node) ? this.#outlines.extentOf(path) : pathExtent(path);
        return box && node.attributes.has("stroke") ? grow(box, number("stroke-width") / 2) : box;
      }
      case "image": case "rect": {
        const [x, y] = [number("x"), number("y")];
        return { x0: x, y0: y, x1: x + number("width"), y1: y + number("height") };
      }
      case "use": {
        const id = target?.attributes.get("id");
        if (!target || id === undefined) return undefined;
        // The same few letters come again and again.
        if (!this.#extents.has(id)) this.#extents.set(id, this.#extentOf(target));
        return this.#extents.get(id);
      }
      case "g": {
        const boxes = node.children.flatMap((c) => {
          const box = isDefinition(c) ? undefined : this.#extentOf(c);
          return box ? [transform(box, matrixOf(c))] : [];
        });
        return boxes.length > 0 ? boxes.reduce(union) : undefined;
      }
      default: return undefined;
    }
  }

  #target(node: SvgNode): SvgNode | undefined {
    return this.#reference(node.attributes.get("xlink:href"));
  }

  /** What `#name` or `url(#name)` stands for. */
  #reference(value: string | undefined): SvgNode | undefined {
    if (value?.startsWith("#")) return this.#named.get(value.slice(1));
    return value?.startsWith("url(#") ? this.#named.get(value.slice(5, -1)) : undefined;
  }

  #keep(node: SvgNode, kept: ReadonlySet<SvgNode>): SvgNode[] {
    if (!kept.has(node)) return [];
    if (node.tag !== "g") return [this.#clean(this.#isDot(node) ? { ...node, attributes: new Map([...node.attributes].filter(([name]) => name !== "mask")) } : node)];
    const children = node.children.flatMap((child) => this.#keep(child, kept));
    return [{ ...this.#clean({ ...node, children: [] }), children }];
  }

  /**
   * Every definition the content uses, and those that these use, each once and
   * none inside another: not every reader finds an image inside a mask.
   */
  #definitions(content: readonly SvgNode[]): SvgNode[] {
    const found = new Set<SvgNode>();
    const search = (node: SvgNode): void => {
      for (const value of node.attributes.values()) {
        const target = value.startsWith("#") || value.startsWith("url(") ? this.#reference(value) : undefined;
        if (!target || found.has(target)) continue;
        found.add(target);
        search(target);
      }
      for (const child of node.children) search(child);
    };
    content.forEach(search);
    const separate = (node: SvgNode): SvgNode => ({
      ...node,
      children: node.children.map((c) => (found.has(c) ? { tag: "use", attributes: new Map([["xlink:href", `#${c.attributes.get("id")}`]]), children: [] } : separate(c))),
    });
    // What is used comes first, for readers that go through the file once.
    return [...found].reverse().map((node) => this.#clean(separate(node)));
  }

  #clean(node: SvgNode): SvgNode {
    const short = (path: string) => (isLetter(node) ? this.#outlines.round(path) : rounded(path));
    return {
      tag: node.tag,
      attributes: new Map([...node.attributes].filter(([name]) => !NOT_KEPT.test(name)).map(([name, value]) => [name, name === "d" ? short(value) : value])),
      children: node.children.map((child) => this.#clean(child)),
    };
  }

  /** Old PDFs draw a fraction line as an image of one dot, stretched. It is a shape like any other. */
  #isDot(node: SvgNode): boolean {
    const mask = node.tag === "rect" ? this.#reference(node.attributes.get("mask")) : undefined;
    const image = mask?.children[0];
    return image?.tag === "image" && image.attributes.get("width") === "1" && image.attributes.get("height") === "1";
  }
}

/** The outline of a letter, defined once and used wherever it is printed. */
function isLetter(node: SvgNode): boolean {
  return node.attributes.get("id")?.startsWith("font_") ?? false;
}

/** An engine writes six digits. Letters are drawn on a grid of one, so four are plenty for them. */
function rounded(path: string): string {
  return path.replace(/-?\d*\.\d{5,}/g, (n) => String(Math.round(Number(n) * 1e4) / 1e4)).replace(/(\d) -/g, "$1-");
}

function isDefinition(node: SvgNode): boolean {
  return node.tag === "defs" || node.tag === "clipPath" || node.tag === "mask" || node.tag === "pattern" || node.tag === "filter";
}

/** In points. */
const THICKEST_LINE = 1.3;

function isWhite(node: SvgNode): boolean {
  const [fill, stroke] = [node.attributes.get("fill"), node.attributes.get("stroke") ?? "none"];
  return fill === "#ffffff" && (stroke === "none" || stroke === "#ffffff");
}

function isInk(node: SvgNode): boolean {
  if (node.tag === "image" || node.tag === "pattern") return false;
  // The white inside a mask is what shows, not a colour.
  if (node.tag === "mask" || node.tag === "clipPath") return true;
  const isBlack = (color: string | undefined) => color === undefined || color === "none" || color === "#000000";
  return isBlack(node.attributes.get("fill")) && isBlack(node.attributes.get("stroke")) && node.children.every(isInk);
}

function textOf(node: SvgNode): string {
  const text = node.attributes.get("data-text") ?? "";
  return !text.includes("&") ? text : text.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16))).replace("&quot;", '"').replace("&amp;", "&");
}

// MARK: Geometry

function matrixOf(node: SvgNode): Matrix {
  const transform = node.attributes.get("transform");
  const open = transform?.indexOf("(") ?? -1;
  if (transform === undefined || open < 0) return IDENTITY;
  const name = transform.slice(0, open);
  const list = transform.slice(open + 1, transform.indexOf(")"));
  const n = (list.includes(" ") ? list.split(" ") : list.split(",")).map(Number.parseFloat);
  if (name === "translate") return [1, 0, 0, 1, n[0]!, n[1] ?? 0];
  if (name === "scale") return [n[0]!, 0, 0, n[1] ?? n[0]!, 0, 0];
  return [n[0]!, n[1]!, n[2]!, n[3]!, n[4]!, n[5]!];
}

/** First `a`, then `b`. */
function concat(a: Matrix, b: Matrix): Matrix {
  if (a === IDENTITY) return b;
  if (b === IDENTITY) return a;
  return [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

function transform(box: Box, m: Matrix): Box {
  if (m[1] === 0 && m[2] === 0) {
    const [xa, xb, ya, yb] = [box.x0 * m[0] + m[4], box.x1 * m[0] + m[4], box.y0 * m[3] + m[5], box.y1 * m[3] + m[5]];
    return { x0: Math.min(xa, xb), y0: Math.min(ya, yb), x1: Math.max(xa, xb), y1: Math.max(ya, yb) };
  }
  const xs = [box.x0 * m[0] + box.y0 * m[2], box.x1 * m[0] + box.y0 * m[2], box.x0 * m[0] + box.y1 * m[2], box.x1 * m[0] + box.y1 * m[2]];
  const ys = [box.x0 * m[1] + box.y0 * m[3], box.x1 * m[1] + box.y0 * m[3], box.x0 * m[1] + box.y1 * m[3], box.x1 * m[1] + box.y1 * m[3]];
  return { x0: Math.min(...xs) + m[4], y0: Math.min(...ys) + m[5], x1: Math.max(...xs) + m[4], y1: Math.max(...ys) + m[5] };
}

export function union(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

function intersection(a: Box, b: Box): Box | undefined {
  const box = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
  return box.x0 <= box.x1 && box.y0 <= box.y1 ? box : undefined;
}

function grow(box: Box, by: number): Box {
  return { x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by };
}

/** A curve lies within its control points, so they are enough. All coordinates are absolute. */
function pathExtent(d: string): Box | undefined {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const seeX = (x: number) => { if (x < x0) x0 = x; if (x > x1) x1 = x; };
  const seeY = (y: number) => { if (y < y0) y0 = y; if (y > y1) y1 = y; };
  // A chart can have thousands of these, and splitting is much quicker than matching each number.
  for (const part of d.split(/(?=[MLCHVZ])/)) {
    const command = part.charAt(0);
    // A minus also ends the number before it, except in "1e-5".
    const numbers = part.slice(1);
    const values = (numbers.includes("e") ? numbers.replace(/([^e])-/g, "$1 -") : numbers.split("-").join(" -")).split(" ");
    let isX = true;
    for (const value of values) {
      if (value === "") continue;
      if (command === "H" || (command !== "V" && isX)) seeX(Number(value));
      else seeY(Number(value));
      isX = !isX;
    }
  }
  return x0 <= x1 && y0 <= y1 ? { x0, y0, x1, y1 } : undefined;
}

const round = (value: number): number => Math.max(0.01, Math.round(value * 100) / 100);
const short = (value: number): string => String(Math.round(value * 100) / 100);
