import type { Blockquote, Definition, FootnoteDefinition, List, Nodes, Paragraph, PhrasingContent, Root, RootContent, Table } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import type { DraftBlock, DraftItem } from "../../format/draft.ts";
import { collapseWhitespace, concat, EMPTY, mark, plain, slice, type RichText } from "../../format/rich-text.ts";
import { splitCaptionLabel } from "../caption.ts";
import { fragmentTokens, imageBlock, linkMark, markInside } from "../html/blocks.ts";
import { isIcon, type FindImage } from "../image/find-image.ts";
import type { Token } from "../text/outline.ts";
import { anchorKey } from "../text/source.ts";

/** Reads one Markdown file into headings and blocks. `path` is what its links are relative to. */
export function markdownTokens(text: string, path: string, findImage: FindImage): Token[] {
  const root = fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  return new Reader(root, path, findImage).read(root);
}

const CALLOUT = /^\[!(\w+)\]\s*/;

class Reader {
  readonly #path: string;
  readonly #findImage: FindImage;
  readonly #definitions = new Map<string, Definition>();
  readonly #footnotes = new Map<string, FootnoteDefinition>();
  /** Footnotes in the order they are cited, which is how they are numbered. */
  readonly #cited: string[] = [];
  readonly #slugs = new Map<string, number>();
  /** Images found in the text just read. They follow the block they were in. */
  readonly #images: DraftBlock[] = [];

  constructor(root: Root, path: string, findImage: FindImage) {
    this.#path = path;
    this.#findImage = findImage;
    const visit = (node: Nodes) => {
      if (node.type === "definition" && !this.#definitions.has(node.identifier)) this.#definitions.set(node.identifier, node);
      if (node.type === "footnoteDefinition" && !this.#footnotes.has(node.identifier)) this.#footnotes.set(node.identifier, node);
      if ("children" in node) node.children.forEach(visit);
    };
    visit(root);
  }

  read(root: Root): Token[] {
    const tokens: Token[] = [];
    for (const node of root.children) {
      const before = this.#cited.length;
      if (node.type === "heading") {
        const title = collapseWhitespace(this.#phrasing(node.children)).text;
        if (title) tokens.push({ type: "heading", level: node.depth, title, anchors: [this.#slug(title)] });
      } else if (node.type === "html") {
        tokens.push(...fragmentTokens(node.value, this.#path, this.#findImage));
      } else {
        for (const block of this.#block(node)) tokens.push({ type: "block", block });
      }
      for (const block of this.#takeImages()) tokens.push({ type: "block", block });
      for (const block of this.#notesFrom(before)) tokens.push({ type: "block", block });
    }
    return tokens;
  }

  /** The notes cited since `before`, as one block that follows their citation, and then the images in them. */
  #notesFrom(before: number): DraftBlock[] {
    const items: DraftItem[] = [];
    const images: DraftBlock[] = [];
    // Reading a note can cite another one, so the list may grow while it is read.
    for (let i = before; i < this.#cited.length; i++) {
      const definition = this.#footnotes.get(this.#cited[i]!)!;
      const blocks = definition.children.flatMap((child) => this.#block(child));
      images.push(...blocks.filter((b) => b.picture));
      const lines = blocks.filter((b) => !b.picture).flatMap((b) => b.items);
      lines.forEach((line, n) => items.push({ content: line.content, ...(n === 0 ? { marker: String(i + 1) } : {}) }));
    }
    return [...(items.length > 0 ? [{ kind: "footnote" as const, items }] : []), ...images];
  }

  #block(node: RootContent): DraftBlock[] {
    switch (node.type) {
      case "paragraph": return this.#paragraph(node);
      case "heading": return [{ kind: "paragraph", items: [{ content: mark(collapseWhitespace(this.#phrasing(node.children)), { type: "strong" }) }] }];
      case "blockquote": return this.#quote(node);
      case "list": return this.#list(node);
      case "table": return [this.#table(node)];
      case "code": {
        const language = node.lang?.toLowerCase() || undefined;
        return node.value.trim() ? [{ kind: "code", language, items: node.value.split("\n").map((l) => ({ content: plain(l) })) }] : [];
      }
      case "html": return fragmentTokens(node.value, this.#path, this.#findImage).flatMap((t) => (t.type === "block" ? [t.block] : []));
      default: return [];
    }
  }

  #paragraph(node: Paragraph): DraftBlock[] {
    const content = collapseWhitespace(this.#phrasing(node.children));
    const images = this.#takeImages();
    if (!content.text) return images;
    const visible = node.children.filter((c) => !(c.type === "text" && !c.value.trim()));
    if (visible.length > 0 && visible.every((c) => c.type === "image" || c.type === "imageReference")) {
      const caption = splitCaptionLabel(content);
      return [{ kind: "caption", label: caption.label, items: [{ content: caption.content }] }, ...images];
    }
    return [{ kind: "paragraph", items: [{ content }] }, ...images];
  }

  #takeImages(): DraftBlock[] {
    return this.#images.splice(0);
  }

  #quote(node: Blockquote): DraftBlock[] {
    const out: DraftBlock[] = [];
    let kind: "quote" | "box" = "quote";
    let label: string | undefined;
    let items: DraftItem[] = [];
    const close = () => {
      if (items.length > 0) out.push({ kind, label, items });
      if (items.length > 0) label = undefined;
      items = [];
    };
    node.children.forEach((child, index) => {
      for (const block of this.#block(child)) {
        if (block.kind !== "paragraph") { close(); out.push(block); continue; }
        let { content } = block.items[0]!;
        const callout = index === 0 ? CALLOUT.exec(content.text) : null;
        if (callout) {
          kind = "box";
          label = callout[1]!.toUpperCase();
          content = slice(content, callout[0].length);
        }
        if (content.text) items.push({ content });
      }
    });
    close();
    return out;
  }

  #list(root: List): DraftBlock[] {
    const kind = root.ordered ? "numberedList" : "bulletList";
    const out: DraftBlock[] = [];
    let items: DraftItem[] = [];
    const close = () => {
      if (items.length > 0) out.push({ kind, items });
      items = [];
    };
    const walk = (list: List, depth: number) => {
      const place = depth > 0 ? { depth } : {};
      list.children.forEach((entry, index) => {
        let marker: string | undefined = list.ordered ? `${(list.start ?? 1) + index}.` : "•";
        if (typeof entry.checked === "boolean") marker = entry.checked ? "☑" : "☐";
        for (const child of entry.children) {
          if (child.type === "list") { walk(child, depth + 1); continue; }
          for (const block of this.#block(child)) {
            if (block.kind !== "paragraph") { close(); out.push(block); continue; }
            items.push({ content: block.items[0]!.content, marker, ...place });
            marker = undefined;
          }
        }
      });
    };
    walk(root, 0);
    close();
    return out;
  }

  #table(node: Table): DraftBlock {
    const width = node.children[0]?.children.length ?? 0;
    return {
      kind: "table",
      headerRows: 1,
      items: node.children.map((row) => ({
        content: EMPTY,
        // A short row is padded, so column n is the same column in every row.
        cells: Array.from({ length: Math.max(width, row.children.length) }, (_, i) => {
          const cell = row.children[i];
          return cell ? collapseWhitespace(this.#phrasing(cell.children)) : EMPTY;
        }),
      })),
    };
  }

  #phrasing(nodes: readonly PhrasingContent[]): RichText {
    return concat(...nodes.map((n) => this.#inline(n)));
  }

  #inline(node: PhrasingContent): RichText {
    switch (node.type) {
      case "text": return plain(node.value);
      case "strong": return markInside(this.#phrasing(node.children), { type: "strong" });
      case "emphasis": return markInside(this.#phrasing(node.children), { type: "emphasis" });
      case "delete": return this.#phrasing(node.children);
      case "inlineCode": return mark(plain(node.value), { type: "code" });
      case "break": return plain("\n");
      case "link": return this.#link(node.url, this.#phrasing(node.children));
      case "linkReference": {
        const url = this.#definitions.get(node.identifier)?.url;
        const content = this.#phrasing(node.children);
        return url ? this.#link(url, content) : content;
      }
      case "image": return this.#image(node.url, node.alt ?? "");
      case "imageReference": return this.#image(this.#definitions.get(node.identifier)?.url, node.alt ?? "");
      case "footnoteReference": {
        if (!this.#footnotes.has(node.identifier)) return EMPTY;
        if (!this.#cited.includes(node.identifier)) this.#cited.push(node.identifier);
        const label = String(this.#cited.indexOf(node.identifier) + 1);
        return mark(plain(label), { type: "noteRef", label });
      }
      // Only the tags are HTML here; the text between them comes as text.
      case "html": return /^<br\b/i.test(node.value) ? plain("\n") : EMPTY;
      default: return EMPTY;
    }
  }

  /** An icon is read as its text, and so is an image that isn't there. */
  #image(url: string | undefined, alt: string): RichText {
    const picture = url === undefined ? undefined : this.#findImage(this.#path, url);
    if (!picture || isIcon(picture)) return plain(alt);
    this.#images.push(imageBlock(picture, alt));
    return EMPTY;
  }

  #link(url: string, content: RichText): RichText {
    return markInside(content, linkMark(this.#path, url));
  }

  /** The name GitHub gives a heading: `## First principle` is `#first-principle`. */
  #slug(title: string): string {
    const base = title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
    const seen = this.#slugs.get(base) ?? 0;
    this.#slugs.set(base, seen + 1);
    return anchorKey(`${this.#path}#${seen === 0 ? base : `${base}-${seen}`}`);
  }
}
