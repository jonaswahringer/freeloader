import type { Box } from "@freeloader/core";
import { liteAdaptor, type LiteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import type { LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/AllPackages.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { ACCENT, assemble, cover, plainStyle, spell, styleOfCode, withRaisedPrime, type Sign, type Style } from "./sign.ts";

/** A sign and the rows of tables it stands in, from the outermost one in. */
export interface TypesetSign extends Sign {
  readonly rows: readonly TableRow[];
  /** Which index or limit it is a part of, the innermost one, when its size may differ. Each has its own number. */
  readonly index?: number | undefined;
}

export interface TableRow {
  readonly table: number;
  readonly row: number;
}

export interface Typeset {
  readonly signs: readonly TypesetSign[];
  /** Fraction lines, lines over letters and lines between rows. */
  readonly rules: readonly (Box & { readonly rows: readonly TableRow[] })[];
  /** Lines between the columns of a table. */
  readonly bars: readonly Box[];
  /** What only looks like a formula: an index of nothing, a table for a fraction. */
  readonly fake?: string;
}

const adaptor: LiteAdaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const document = mathjax.document("", {
  InputJax: new TeX({ packages: ["base", "ams", "boldsymbol"], maxMacros: 200 }),
  OutputJax: new SVG({ fontCache: "none" }),
});

/** Typesets LaTeX with MathJax and gives each sign's place, or undefined when it isn't valid LaTeX. */
export function typeset(latex: string): Typeset | undefined {
  let root: LiteElement;
  try {
    root = svgOf(latex);
    // A character no font has becomes plain text.
    if (/data-mjx-error|"merror"|<text/.test(adaptor.outerHTML(root))) return undefined;
  } catch {
    return undefined;
  }
  const page = new Page();
  page.visit(root, [0.001, 0, 0, 0.001, 0, 0], { rows: [] });
  return page.done();
}

const drawing = new Map<string, boolean>();

/** Whether a command is a sign by itself, such as `\\alpha`. */
export function drawsSign(command: string): boolean {
  let draws = drawing.get(command);
  if (draws === undefined) drawing.set(command, (draws = (typeset(command)?.signs.length ?? 0) > 0));
  return draws;
}

function svgOf(latex: string): LiteElement {
  return adaptor.firstChild(document.convert(latex, { display: true }) as LiteElement) as LiteElement;
}

/** MathJax doesn't say that a letter is a script or an italic one of a word, but its outline does. */
let outlined: ReadonlyMap<string, Style> | undefined;
function styleOfOutline(path: string): Style | undefined {
  if (!outlined) {
    const styles = new Map<string, Style>();
    const search = (node: LiteElement, style: Style): void => {
      const d = node.kind === "path" ? adaptor.getAttribute(node, "d") : undefined;
      if (d) styles.set(d, style);
      for (const child of childrenOf(node)) search(child, style);
    };
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    search(svgOf(`\\mathcal{${letters}}`), "script");
    search(svgOf(`\\boldsymbol{\\mathcal{${letters}}}`), "script");
    search(svgOf(`\\mathit{${letters}${letters.toLowerCase()}}`), "italic");
    outlined = styles;
  }
  return outlined.get(path);
}

function childrenOf(node: LiteElement): LiteElement[] {
  return adaptor.childNodes(node).filter((n): n is LiteElement => n.kind !== "#text" && n.kind !== "#comment");
}

type Matrix = readonly [number, number, number, number, number, number];

/** First `b`, then `a`. */
function times(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** Codes of the tips of braces that lie over or under something, and of the lines between them. */
const TIPS: Record<string, "down left" | "down right" | "up left" | "up right"> = { E150: "down left", E151: "down right", E152: "up left", E153: "up right" };
const BRACE_LINE = "E154";
/** A letter this wide is a line: an overline is a stretched dash. */
const DASHES = new Set(["2013", "2014", "2015", "AF", "332", "2C9", "305"]);

/** Type doesn't get smaller than this, so an index of an index of an index is as large as what it stands at. */
const SMALLEST = 0.5;
const WITH_SCRIPTS = /^(?:msub|msup|msubsup|mover|munder|munderover)$/;
const kindOf = (node: LiteElement): string => String(adaptor.getAttribute(node, "data-mml-node"));
const hasInk = (node: LiteElement): boolean => /<(?:path|rect|line)/.test(adaptor.outerHTML(node));

/** What an element stands in. */
interface Place {
  readonly rows: readonly TableRow[];
  readonly index?: number | undefined;
  /** The part of a stretched letter that shows. */
  readonly window?: Box;
}

interface Drawn {
  readonly child: LiteElement;
  readonly signs: readonly Sign[];
  readonly isEmpty: boolean;
}

class Page {
  readonly #signs: TypesetSign[] = [];
  readonly #tips: { box: Box; tip: string; rows: readonly TableRow[] }[] = [];
  readonly #rules: Typeset["rules"][number][] = [];
  readonly #bars: Box[] = [];
  #tables = 0;
  #indices = 0;
  /** The indices whose size has to be right. */
  readonly #sized = new Set<number>();
  #fake: string | undefined;

  visit(node: LiteElement, outer: Matrix, outerPlace: Place): void {
    const get = (name: string): string | undefined => adaptor.getAttribute(node, name) as string | undefined;
    const number = (name: string) => Number(get(name) ?? 0);
    let [matrix, place] = [outer, outerPlace];
    const { rows } = place;
    for (const [, name, list] of (get("transform") ?? "").matchAll(/(translate|scale)\(([^)]+)\)/g)) {
      const [a = 0, b] = list!.split(/[\s,]+/).map(Number);
      matrix = times(matrix, name === "scale" ? [a, 0, 0, b ?? a, 0, 0] : [1, 0, 0, 1, a, b ?? 0]);
    }
    switch (node.kind) {
      case "path": this.#letter(get("data-c") ?? "", get("d") ?? "", matrix, node, place); return;
      case "rect": {
        const box = boxOf([[number("x"), number("y")], [number("x") + number("width"), number("y") + number("height")]], matrix);
        if (get("data-frame")) for (const side of [{ y1: box.y0 }, { y0: box.y1 }, { x1: box.x0 }, { x0: box.x1 }]) this.#line({ ...box, ...side }, rows);
        else if (!get("data-background")) this.#line(box, rows);
        return;
      }
      case "line": this.#line(boxOf([[number("x1"), number("y1")], [number("x2"), number("y2")]], matrix), rows); return;
      case "svg": {
        // Only the root has no place of its own. The others are windows that show a part of a stretched letter.
        const view = (get("viewBox") ?? "0 0 0 0").split(" ").map(Number);
        if (get("x") === undefined) break;
        matrix = times(matrix, [1, 0, 0, 1, number("x") - view[0]!, number("y") - view[1]!]);
        place = { ...place, window: boxOf([[view[0]!, view[1]!], [view[0]! + view[2]!, view[1]! + view[3]!]], matrix) };
        break;
      }
    }
    const kind = get("data-mml-node");
    const table = kind === "mtable" ? this.#tables++ : 0;
    let row = 0;
    const children = childrenOf(node);
    if (kind === "mtable" && children.some((c) => c.kind === "line") && children.every((c) => childrenOf(c).length < 2)) this.#fake ??= "a fraction written as a table";
    const hasScripts = WITH_SCRIPTS.test(kind ?? "");
    const [first, size] = [this.#signs.length, Math.abs(outer[0]) * 1000];
    let neighbours: readonly (number | undefined)[] = [];
    const drawn = children.map((child, i) => {
      const isRow = kind === "mtable" && /^(?:mtr|mlabeledtr)$/.test(kindOf(child));
      const [signs, marks] = [this.#signs.length, this.#marks];
      const index = hasScripts && i > 0 ? this.#indices++ : undefined;
      if (i === 1 && hasScripts) neighbours = this.#smallBefore(first, size).map((s) => s.index);
      this.visit(child, matrix, {
        ...place,
        ...(isRow ? { rows: [...rows, { table, row: row++ }] } : {}),
        ...(index === undefined ? {} : { index }),
      });
      // Only their sizes tell x_{a_b}, x_{{}_a b} and {x_a}_b apart, so where an index has another one in it or before it, each has to have its own.
      if (index !== undefined && this.#signs.slice(signs).some((s) => !ACCENT.test(s.char))) {
        if (place.index !== undefined) this.#sized.add(place.index);
        if (neighbours.length > 0) for (const n of [index, ...neighbours]) if (n !== undefined) this.#sized.add(n);
      }
      return { child, signs: this.#signs.slice(signs), isEmpty: this.#marks === marks };
    });
    if (hasScripts) this.#checkScripts(node, drawn, size);
  }

  /** What an index right behind another one stands behind: the small signs at the end of its base, or before an empty one. */
  #smallBefore(first: number, size: number): readonly TypesetSign[] {
    const isSmall = (s: Sign) => s.size < 0.95 * size;
    let from = first;
    if (this.#signs.length === first) while (from > 0 && isSmall(this.#signs[from - 1]!)) from--;
    const before = this.#signs.slice(from);
    const end = Math.max(...before.map((s) => s.box.x1));
    return before.some((s) => isSmall(s) && s.box.x1 > end - 0.2) ? before.filter(isSmall) : [];
  }

  /** How much is drawn so far. */
  get #marks(): number {
    return this.#signs.length + this.#tips.length + this.#rules.length;
  }

  /** Raised and lowered things need something they stand at, and their size says that they do. */
  #checkScripts(node: LiteElement, [base, ...scripts]: readonly Drawn[], size: number): void {
    const signs = scripts.flatMap((s) => s.signs);
    const isSmallest = size < 1.1 * SMALLEST;
    if (!isSmallest && scripts.some((s) => kindOf(s.child) !== "mo" && s.signs.some((sign) => sign.size > 0.95 * size))) this.#fake ??= "a script in full size";
    if (scripts.some((s) => s.signs.length > 0 && s.signs.every((sign) => /^[()[\]{}⌊⌋⌈⌉⟨⟩]$/u.test(sign.char)))) this.#fake ??= "an index of brackets only";
    if (!base?.isEmpty || (signs.length > 0 && signs.every((s) => s.char === "'"))) return;
    if (/^(?:mover|munder|munderover)$/.test(kindOf(node))) { this.#fake ??= "an accent of nothing"; return; }
    // Something can also stand at the left of a letter, where nothing else could have it.
    const siblings = childrenOf(adaptor.parent(node) as LiteElement);
    const at = siblings.indexOf(node);
    const before = this.#signs.at(-1 - signs.length);
    const isFree = !siblings.slice(0, at).some(hasInk) || (before !== undefined && /^[^\p{L}\p{N})\]}⟩|‖'!]$/u.test(before.char));
    if (!isFree || !siblings.slice(at + 1).some(hasInk)) this.#fake ??= "an index of nothing";
  }

  #letter(code: string, path: string, matrix: Matrix, node: LiteElement, { rows, index, window }: Place): void {
    if (!code || !path) return;
    const box = within(boxOf(pointsOf(path), matrix), window);
    if (TIPS[code]) { this.#tips.push({ box, tip: TIPS[code], rows }); return; }
    if (code === BRACE_LINE) return;
    if (DASHES.has(code) && isLine(code, node)) { this.#rules.push({ ...box, rows }); return; }
    const point = Number.parseInt(code, 16);
    const chars = spell(String.fromCodePoint(point));
    chars.forEach((char, i) => {
      const style = plainStyle(char, styleOfOutline(path) ?? styleOfCode(point) ?? "");
      const width = (box.x1 - box.x0) / chars.length;
      const own = chars.length > 1 ? { ...box, x0: box.x0 + width * i, x1: box.x0 + width * (i + 1) } : box;
      this.#signs.push({ char, style, x: matrix[4] + (own.x0 - box.x0), y: matrix[5], size: Math.abs(matrix[0]) * 1000, box: own, rows, index, ...(chars.length > 1 ? { isPart: true } : {}) });
    });
  }

  #line(box: Box, rows: readonly TableRow[]): void {
    if (box.x1 - box.x0 > box.y1 - box.y0) this.#rules.push({ ...box, rows });
    else this.#bars.push(box);
  }

  done(): Typeset {
    const signs = (assemble(this.#signs) as TypesetSign[]).map(withRaisedPrime).map((s) => (s.index !== undefined && this.#sized.has(s.index) ? { ...s, index: undefined } : s));
    const left = [...this.#tips].sort((a, b) => a.box.x0 - b.box.x0);
    while (left.length > 0) {
      const own = left.filter((t) => Math.abs((t.box.y0 + t.box.y1) / 2 - (left[0]!.box.y0 + left[0]!.box.y1) / 2) < 0.5).slice(0, 4);
      for (const tip of own) left.splice(left.indexOf(tip), 1);
      const box = own.map((t) => t.box).reduce(cover);
      signs.push({ char: own[0]!.tip === "down left" ? "⏞" : "⏟", style: "", x: box.x0, y: box.y1, size: 1, box, rows: own[0]!.rows });
    }
    return { signs, rules: this.#rules, bars: this.#bars, ...(this.#fake === undefined ? {} : { fake: this.#fake }) };
  }
}

/** A dash that is stretched, or that stands over or under something. A macron of its usual width is an accent. */
function isLine(code: string, node: LiteElement): boolean {
  const parent = adaptor.parent(node) as LiteElement;
  if (parent.kind === "svg") return true;
  const place = String(adaptor.getAttribute(adaptor.parent(parent) as LiteElement, "data-mml-node"));
  return code !== "AF" && /^(?:mover|munder|munderover)$/.test(place);
}

function boxOf(points: readonly (readonly [number, number])[], m: Matrix): Box {
  const xs = points.map(([x, y]) => m[0] * x + m[2] * y + m[4]);
  const ys = points.map(([x, y]) => m[1] * x + m[3] * y + m[5]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** The part of a stretched letter that its window shows. */
function within(box: Box, window: Box | undefined): Box {
  if (!window) return box;
  const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);
  return { x0: clamp(box.x0, window.x0, window.x1), x1: clamp(box.x1, window.x0, window.x1), y0: clamp(box.y0, window.y0, window.y1), y1: clamp(box.y1, window.y0, window.y1) };
}

const outlines = new Map<string, readonly (readonly [number, number])[]>();

/** The corners of what an outline covers. All its coordinates are absolute, and its curves stay close to their points. */
function pointsOf(path: string): readonly (readonly [number, number])[] {
  let corners = outlines.get(path);
  if (corners) return corners;
  let [x, y] = [0, 0];
  const xs: number[] = [], ys: number[] = [];
  for (const [, command, list] of path.matchAll(/([MLHVQTCSZ])([^MLHVQTCSZ]*)/g)) {
    const n = (list!.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (command === "H") for (const v of n) { x = v; xs.push(x); ys.push(y); }
    else if (command === "V") for (const v of n) { y = v; xs.push(x); ys.push(y); }
    // The first point of a curve only pulls it.
    else for (let i = 0; i + 1 < n.length; i += 2) if (command !== "Q" || i % 4 === 2) { [x, y] = [n[i]!, n[i + 1]!]; xs.push(x); ys.push(y); }
  }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  outlines.set(path, (corners = [[x0, y0], [x1, y1]]));
  return corners;
}
