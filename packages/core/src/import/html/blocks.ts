import { parseFragment, parse, type DefaultTreeAdapterTypes as T } from "parse5";
import { anchorTarget, type DraftBlock, type DraftItem } from "../../format/draft.ts";
import { collapseWhitespace, concat, EMPTY, mark, plain, slice, type RichText } from "../../format/rich-text.ts";
import type { Picture } from "../../format/schema.ts";
import { splitCaptionLabel } from "../caption.ts";
import { isIcon, type FindImage } from "../image/find-image.ts";
import { anchorKey, isExternal, resolveReference } from "../text/source.ts";
import type { Token } from "../text/outline.ts";

type Node = T.Node;
type Element = T.Element;

const IGNORED = new Set(["script", "style", "nav", "footer", "template", "noscript", "form", "button", "select", "svg", "iframe", "head"]);
const IGNORED_CLASS = /(^|[\s_-])(banner|promo|cross-promotion|advertisement|navbar|breadcrumbs?)([\s_-]|$)/i;
const ADMONITION = /(^|[\s_-])(note|tip|warning|caution|important|admonition|sidebar|callout)([\s_-]|$)/i;
const BLOCKS = new Set([
  "address", "article", "aside", "blockquote", "body", "center", "dd", "details", "div", "dl", "dt", "fieldset", "figcaption",
  "figure", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "html", "li", "main", "ol", "p", "pre", "section",
  "summary", "table", "ul",
]);
/** Inside a line of text these begin a new word. */
const SEPARATE = new Set([...BLOCKS, "tr", "td", "th"]);
const STYLES: Record<string, "strong" | "emphasis" | "code" | "superscript" | "subscript"> = {
  b: "strong", strong: "strong", em: "emphasis", i: "emphasis", cite: "emphasis", dfn: "emphasis", var: "emphasis",
  code: "code", kbd: "code", samp: "code", tt: "code", sup: "superscript", sub: "subscript",
};

export function parseDocument(html: string): T.Document {
  return parse(html);
}

/** Reads a piece of HTML, such as one found inside Markdown. */
export function fragmentTokens(html: string, base: string, findImage: FindImage): Token[] {
  return readTokens(parseFragment(html), base, findImage);
}

export function isElement(node: Node): node is Element {
  return "tagName" in node;
}
export function childrenOf(node: Node): readonly Node[] {
  return "childNodes" in node ? node.childNodes : [];
}
export function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((a) => a.name === name)?.value;
}
export function find(node: Node, test: (e: Element) => boolean): Element | undefined {
  for (const child of childrenOf(node)) {
    if (isElement(child) && test(child)) return child;
    const inner = find(child, test);
    if (inner) return inner;
  }
  return undefined;
}
export function rawText(node: Node): string {
  if (node.nodeName === "#text") return (node as T.TextNode).value;
  if (isElement(node) && node.tagName === "br") return "\n";
  return childrenOf(node).map(rawText).join("");
}

export function isIgnored(e: Element): boolean {
  if (IGNORED.has(e.tagName) || attribute(e, "hidden") !== undefined) return true;
  // Sites put the article title in <header> as often as they put a menu there.
  if (e.tagName === "header" && !find(e, (x) => x.tagName === "h1")) return true;
  return IGNORED_CLASS.test(attribute(e, "class") ?? "");
}

/** An image is a caption with a picture; its alt text is the caption until there is a better one. */
export function imageBlock(picture: Picture, alt: string): DraftBlock {
  const { label, content } = splitCaptionLabel(collapseWhitespace(plain(alt)));
  return { kind: "caption", label, items: [{ content }], picture };
}

export function readTokens(root: Node, base: string, findImage: FindImage): Token[] {
  const reader = new Reader(base, findImage);
  reader.children(root);
  reader.flush();
  return reader.tokens;
}

class Reader {
  readonly tokens: Token[] = [];
  readonly #base: string;
  /** Inline content waiting for the block boundary that ends its paragraph. */
  #run: RichText[] = [];
  /** Ids seen since the last block: they name whatever comes next. */
  #anchors: string[] = [];
  /** Images found inside a paragraph, list or table. They follow it. */
  #images: DraftBlock[] = [];
  /** Set inside a figure with a caption, which then speaks for its images. */
  #captioned: { picture: Picture | undefined } | undefined;
  readonly #findImage: FindImage;

  constructor(base: string, findImage: FindImage) {
    this.#base = base;
    this.#findImage = findImage;
  }

  children(node: Node): void {
    for (const child of childrenOf(node)) this.node(child);
  }

  node(node: Node): void {
    if (node.nodeName === "#text") {
      this.#run.push(plain((node as T.TextNode).value));
    } else if (isElement(node) && !isIgnored(node)) {
      if (BLOCKS.has(node.tagName) || find(node, (e) => BLOCKS.has(e.tagName))) {
        this.flush();
        this.#name(node);
        this.#block(node);
        this.flush();
      } else if (node.tagName === "img") {
        this.#image(node);
      } else {
        this.#run.push(this.#inline(node));
      }
    }
  }

  flush(): void {
    const content = collapseWhitespace(concat(...this.#run.splice(0)));
    if (content.text) this.#push({ kind: "paragraph", items: [{ content }] });
    for (const image of this.#images.splice(0)) this.#push(image);
  }

  #push(block: DraftBlock): void {
    this.tokens.push({ type: "block", block: { ...block, anchors: [...(block.anchors ?? []), ...this.#takeAnchors()] } });
  }

  #name(e: Element): void {
    const id = attribute(e, "id") ?? (e.tagName === "a" ? attribute(e, "name") : undefined);
    if (id) this.#anchors.push(anchorKey(`${this.#base}#${id}`));
  }
  #takeAnchors(): string[] {
    return this.#anchors.splice(0);
  }

  #block(e: Element): void {
    switch (e.tagName) {
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
        for (const inner of childrenOf(e)) if (isElement(inner)) this.#name(inner);
        // A forced break in a title separates a series name from the title.
        const lines = rawText(e).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
        const own = lines.length > 1 && /\bvolume\b/i.test(lines[0]!) ? lines.slice(1) : lines;
        const title = own.join(" ").replace(/\s*[¶#]$/, "");
        if (title) this.tokens.push({ type: "heading", level: Number(e.tagName[1]), title, anchors: this.#takeAnchors() });
        return;
      }
      case "ul": case "ol": return this.#list(e);
      case "dl": return this.#definitions(e);
      case "pre": return this.#code(e);
      case "table": return this.#table(e);
      case "blockquote": return this.#wrap(e, "quote");
      case "figcaption": {
        const { label, content } = splitCaptionLabel(this.#text(e));
        const picture = this.#captioned?.picture;
        if (content.text || picture) this.#push({ kind: "caption", label, items: [{ content }], picture });
        return;
      }
      case "figure": {
        // The caption says what the picture shows; its alt text is the fallback.
        return find(e, (x) => x.tagName === "figcaption") ? this.#figure(e) : this.children(e);
      }
      case "hr": return;
      case "aside": return this.#wrap(e, "box");
      default:
        if (e.tagName === "div" && ADMONITION.test(attribute(e, "class") ?? "")) return this.#wrap(e, "box");
        this.children(e);
    }
  }

  /** The caption goes with the last image; the ones before it have none of their own. */
  #figure(e: Element): void {
    const pictures: Picture[] = [];
    find(e, (x) => {
      const picture = x.tagName === "img" ? this.#picture(x) : undefined;
      if (picture) pictures.push(picture);
      return false;
    });
    const last = pictures.pop();
    for (const picture of pictures) this.#push(imageBlock(picture, ""));
    const outer = this.#captioned;
    this.#captioned = { picture: last };
    this.children(e);
    this.#captioned = outer;
  }

  /** A quote or box: its paragraphs become one block; anything else inside stays its own block. */
  #wrap(e: Element, kind: "quote" | "box"): void {
    const inner = new Reader(this.#base, this.#findImage);
    inner.children(e);
    inner.flush();
    let items: DraftItem[] = [];
    let label: string | undefined;
    const close = () => {
      if (items.length > 0) this.#push({ kind, label, items });
      else if (label) this.#push({ kind, items: [{ content: plain(label) }] });
      items = [];
      label = undefined;
    };
    for (const token of inner.tokens) {
      if (token.type === "heading") {
        close();
        label = token.title;
      } else if (token.block.kind === "paragraph") {
        this.#anchors.push(...(token.block.anchors ?? []));
        items.push(...token.block.items);
      } else {
        close();
        this.#push(token.block);
      }
    }
    close();
  }

  #list(root: Element): void {
    const kind = root.tagName === "ol" ? "numberedList" : "bulletList";
    let items: DraftItem[] = [];
    const close = () => {
      if (items.length > 0) this.#push({ kind, items });
      items = [];
    };
    const walk = (list: Element, depth: number) => {
      let number = wholeNumber(attribute(list, "start")) ?? 1;
      const entry = (nodes: readonly Node[], printed: string | undefined) => {
        let marker = printed;
        const place = depth > 0 ? { depth } : {};
        const add = (content: RichText) => {
          items.push({ content, marker, ...place });
          marker = undefined;
        };
        let line = EMPTY;
        const endLine = () => {
          const content = collapseWhitespace(line);
          line = EMPTY;
          if (content.text) add(content);
        };
        const read = (node: Node): void => {
          if (!isElement(node)) { line = concat(line, this.#inline(node)); return; }
          if (isIgnored(node)) return;
          if (node.tagName === "ul" || node.tagName === "ol") { endLine(); walk(node, depth + 1); }
          else if (node.tagName === "pre" || node.tagName === "table") { endLine(); close(); this.#name(node); this.#block(node); }
          else if (BLOCKS.has(node.tagName) || find(node, (e) => BLOCKS.has(e.tagName))) { endLine(); this.#name(node); childrenOf(node).forEach(read); endLine(); }
          else line = concat(line, this.#inline(node));
        };
        nodes.forEach(read);
        endLine();
      };
      const visit = (nodes: readonly Node[]) => {
        // What stands between the entries, against the rules. It goes on from the entry before.
        let loose: Node[] = [];
        const endLoose = () => entry(loose.splice(0), undefined);
        for (const child of nodes) {
          const tag = isElement(child) ? child.tagName : undefined;
          if (!isElement(child) || (tag !== "li" && tag !== "ul" && tag !== "ol" && !find(child, (e) => e.tagName === "li"))) {
            loose.push(child);
            continue;
          }
          endLoose();
          if (isIgnored(child)) continue;
          // Old pages nest a list directly in the list instead of in an item.
          if (tag === "ul" || tag === "ol") { walk(child, depth + 1); continue; }
          this.#name(child);
          if (tag !== "li") { visit(childrenOf(child)); continue; }
          number = wholeNumber(attribute(child, "value")) ?? number;
          entry(childrenOf(child), list.tagName === "ol" ? `${number++}.` : "•");
        }
        endLoose();
      };
      visit(childrenOf(list));
    };
    walk(root, 0);
    close();
  }

  /** A definition reads as a paragraph that opens with its term in bold. */
  #definitions(e: Element): void {
    let term = EMPTY;
    const endTerm = () => {
      if (term.text) this.#push({ kind: "paragraph", items: [{ content: term }] });
      term = EMPTY;
    };
    const visit = (node: Node) => {
      for (const child of childrenOf(node)) {
        const tag = isElement(child) ? child.tagName : undefined;
        if (!isElement(child) || (tag !== "div" && tag !== "dt" && tag !== "dd")) {
          if (rawText(child).trim()) endTerm();
          this.node(child);
          continue;
        }
        this.flush();
        if (tag === "div") visit(child);
        else if (tag === "dt") {
          this.#name(child);
          const next = mark(collapseWhitespace(this.#inlineChildren(child)), { type: "strong" });
          term = term.text ? concat(term, plain(", "), next) : next;
        } else {
          const before = this.tokens.length;
          this.#name(child);
          this.children(child);
          this.flush();
          const first = this.tokens[before];
          if (term.text && first?.type === "block" && first.block.kind === "paragraph") {
            first.block.items[0]!.content = concat(term, plain(" "), first.block.items[0]!.content);
          } else if (term.text) {
            this.tokens.splice(before, 0, { type: "block", block: { kind: "paragraph", items: [{ content: term }] } });
          }
          term = EMPTY;
        }
      }
    };
    visit(e);
    this.flush();
    endTerm();
  }

  #code(e: Element): void {
    const lines = rawText(e).replace(/^\n/, "").replace(/\s+$/, "").split("\n");
    const code = find(e, (x) => x.tagName === "code");
    const classes = `${attribute(e, "class") ?? ""} ${code ? attribute(code, "class") ?? "" : ""}`;
    const language = /\b(?:language|lang|highlight-source)-([\w+#-]+)/.exec(classes)?.[1];
    if (lines.some((l) => l.trim())) this.#push({ kind: "code", language, items: lines.map((l) => ({ content: plain(l) })) });
  }

  #table(e: Element): void {
    const found: { cells: Element[]; header: boolean }[] = [];
    const visit = (node: Node, inHead: boolean) => {
      for (const child of childrenOf(node)) {
        if (!isElement(child)) continue;
        if (child.tagName === "caption") {
          const { label, content } = splitCaptionLabel(this.#text(child));
          if (content.text) this.#push({ kind: "caption", label, items: [{ content }] });
        } else if (child.tagName === "tr") {
          const cells = childrenOf(child).filter((c): c is Element => isElement(c) && (c.tagName === "td" || c.tagName === "th"));
          if (cells.length > 0) found.push({ cells, header: inHead || cells.every((c) => c.tagName === "th") });
        } else visit(child, inHead || child.tagName === "thead");
      }
    };
    visit(e, false);
    // A table with one column holds layout, not data.
    if (found.every((r) => r.cells.length === 1)) {
      for (const r of found) {
        this.children(r.cells[0]!);
        this.flush();
      }
      return;
    }
    const rows = found.map((r) => ({ cells: r.cells.map((c) => this.#text(c)), header: r.header }));
    const kept = rows.filter((r) => r.cells.some((c) => c.text));
    if (kept.length === 0) return;
    const firstBody = kept.findIndex((r) => !r.header);
    this.#push({
      kind: "table",
      headerRows: firstBody < 0 ? kept.length : firstBody,
      items: kept.map((r) => ({ content: EMPTY, cells: r.cells })),
    });
  }

  #image(e: Element): void {
    if (this.#captioned || this.#showImage(e)) return;
    const alt = (attribute(e, "alt") ?? "").trim();
    if (!alt || this.#run.some(({ text }) => text.trim())) return;
    const { label, content } = splitCaptionLabel(plain(alt));
    this.#push({ kind: "caption", label, items: [{ content: collapseWhitespace(content) }] });
  }

  /** Puts the image after the text it is in. False when there is none to show, or only an icon. */
  #showImage(e: Element): boolean {
    const picture = this.#picture(e);
    if (picture) this.#images.push(imageBlock(picture, attribute(e, "alt") ?? ""));
    return picture !== undefined;
  }

  #picture(e: Element): Picture | undefined {
    const address = attribute(e, "src")?.trim();
    const picture = address ? this.#findImage(this.#base, address, Number(attribute(e, "width")) || undefined) : undefined;
    return picture && !isIcon(picture) ? picture : undefined;
  }

  #text(e: Element): RichText {
    return collapseWhitespace(this.#inlineChildren(e));
  }

  #inlineChildren(e: Node): RichText {
    return concat(...childrenOf(e).map((c) => {
      const inner = this.#inline(c);
      return isElement(c) && SEPARATE.has(c.tagName) ? concat(plain(" "), inner, plain(" ")) : inner;
    }));
  }

  #inline(node: Node): RichText {
    if (node.nodeName === "#text") return plain((node as T.TextNode).value);
    if (!isElement(node) || isIgnored(node)) return EMPTY;
    this.#name(node);
    if (node.tagName === "br") return plain("\n");
    if (node.tagName === "img" && !this.#captioned) this.#showImage(node);
    const inner = this.#inlineChildren(node);
    const style = STYLES[node.tagName];
    if (style) return markInside(inner, { type: style });
    const href = node.tagName === "a" ? attribute(node, "href")?.trim() : undefined;
    return href ? markInside(inner, linkMark(this.#base, href)) : inner;
  }
}

function wholeNumber(text: string | undefined): number | undefined {
  return text !== undefined && /^\s*-?\d{1,9}\s*$/.test(text) ? Number(text) : undefined;
}

/** Marks the text but not the spaces around it. */
export function markInside(rich: RichText, m: Parameters<typeof mark>[1]): RichText {
  const start = rich.text.length - rich.text.trimStart().length;
  const end = rich.text.trimEnd().length;
  if (end <= start) return rich;
  return concat(slice(rich, 0, start), mark(slice(rich, start, end), m), slice(rich, end));
}

/**
 * Links are looked up in the book first. One that leaves the book keeps its
 * address if that means anything outside the folder it came from.
 */
export function linkMark(base: string, reference: string): Parameters<typeof mark>[1] {
  const address = resolveReference(base, reference);
  return { type: "link", ...(isExternal(address) ? { href: address } : {}), target: anchorTarget(anchorKey(address)) };
}
