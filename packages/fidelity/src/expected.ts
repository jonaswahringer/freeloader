import { readFileSync } from "node:fs";
import type { Book, Item } from "@freeloader/core";

/** A character run with its styles, in a form two books can be compared in. */
export interface PlainItem {
  marker?: string | undefined;
  /** Text with inline tags, always written the same way. */
  text: string;
}

export interface Part {
  type: "chapter" | "section" | "block";
  page: number | undefined;
  kind: string;
  label?: string | undefined;
  language?: string | undefined;
  level?: number | undefined;
  items: PlainItem[];
}

export interface Outline {
  title: string;
  author: string | undefined;
  parts: Part[];
}

interface ExpectedFile {
  source: string;
  title: string;
  author: string;
  chapters: {
    page: number; role?: string; title: string;
    sections: {
      page: number; level: number; title: string | null;
      blocks: { page: number; kind: string; label?: string; language?: string; items: (string | { marker?: string; text?: string; cells?: string[] })[] }[];
    }[];
  }[];
}

export function readExpected(path: URL): { source: string; outline: Outline } {
  const file = JSON.parse(readFileSync(path, "utf8")) as ExpectedFile;
  const parts: Part[] = [];
  for (const c of file.chapters) {
    parts.push({ type: "chapter", page: c.page, kind: c.role ?? "body", items: [{ text: escape(c.title) }] });
    for (const s of c.sections) {
      if (s.title !== null) parts.push({ type: "section", page: s.page, kind: "section", level: s.level, items: [{ text: escape(s.title) }] });
      for (const b of s.blocks) {
        const items = b.items.map((i): PlainItem => {
          if (typeof i === "string") return { text: b.kind === "code" ? escape(i) : canonical(i) };
          return { marker: i.marker, text: i.cells ? i.cells.map(canonical).join(" | ") : canonical(i.text ?? "") };
        });
        parts.push({ type: "block", page: b.page, kind: b.kind, label: b.label, language: b.language, items });
      }
    }
  }
  return { source: file.source, outline: { title: file.title, author: file.author, parts } };
}

export function outlineOf(book: Book): Outline {
  const parts: Part[] = [];
  for (const c of book.chapters) {
    parts.push({ type: "chapter", page: undefined, kind: c.role, items: [{ text: escape(c.title) }] });
    for (const s of c.sections) {
      if (s.title) parts.push({ type: "section", page: undefined, kind: "section", level: s.level, items: [{ text: escape(s.title) }] });
      for (const b of s.blocks) {
        const items = b.items.map((i): PlainItem => ({
          marker: i.marker,
          text: i.cells ? i.cells.map((c) => tagged(i, c.start, c.end)).join(" | ") : tagged(i, 0, i.text.length),
        }));
        parts.push({ type: "block", page: b.page, kind: b.kind, label: b.label, language: b.language, items });
      }
    }
  }
  return { title: book.title, author: book.author, parts };
}

const TAGS = { strong: "strong", emphasis: "em", code: "code", superscript: "sup", subscript: "sub", noteRef: "ref" } as const;
const ORDER = Object.values(TAGS);

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
}

function tagged(item: Item, start: number, end: number): string {
  const styles = Array.from({ length: end - start }, () => new Set<string>());
  for (const s of item.spans ?? []) {
    if (s.type === "link") continue;
    for (let i = Math.max(start, s.start); i < Math.min(end, s.end); i++) styles[i - start]!.add(TAGS[s.type]);
  }
  return write(item.text.slice(start, end), styles);
}

/** Reads tags and writes them back, so the order they were nested in no longer matters. */
export function canonical(source: string): string {
  let text = "";
  const styles: Set<string>[] = [];
  const open: string[] = [];
  for (const [token, close, tag] of source.matchAll(/<(\/?)(strong|em|code|sup|sub|ref)>|&lt;|&amp;|[^]/gu)) {
    if (tag) {
      if (close) open.splice(open.lastIndexOf(tag), 1);
      else open.push(tag);
      continue;
    }
    const char = token === "&lt;" ? "<" : token === "&amp;" ? "&" : token;
    text += char;
    for (let i = 0; i < char.length; i++) styles.push(new Set(open));
  }
  return write(text, styles);
}

function write(text: string, styles: readonly Set<string>[]): string {
  const at = (i: number): string[] => {
    // Whether a space is bold can't be seen: it takes what both neighbours share.
    if (!/\s/.test(text[i]!)) return ORDER.filter((t) => styles[i]!.has(t));
    let [a, b] = [i, i];
    while (a >= 0 && /\s/.test(text[a]!)) a--;
    while (b < text.length && /\s/.test(text[b]!)) b++;
    return a < 0 || b >= text.length ? [] : ORDER.filter((t) => styles[a]!.has(t) && styles[b]!.has(t));
  };
  let out = "";
  let open: string[] = [];
  const change = (next: string[]) => {
    let same = 0;
    while (same < open.length && open[same] === next[same]) same++;
    for (const t of open.slice(same).reverse()) out += `</${t}>`;
    for (const t of next.slice(same)) out += `<${t}>`;
    open = next;
  };
  for (let i = 0; i < text.length; i++) {
    change(at(i));
    out += escape(text[i]!);
  }
  change([]);
  return out;
}
