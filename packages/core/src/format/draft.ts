import { sha256Hex } from "./hash.ts";
import { IdMaker } from "./ids.ts";
import type { RichText } from "./rich-text.ts";
import { FORMAT_VERSION, type Block, type BlockKind, type Book, type BookSource, type Chapter, type Diagnostic, type Item, type Picture, type Section, type Span } from "./schema.ts";

/** What an importer produces: a book without ids, whose inner links are still names. */
export interface DraftItem {
  content: RichText;
  marker?: string | undefined;
  depth?: number | undefined;
  /** Table rows: the cells. `content` is then ignored. */
  cells?: readonly RichText[] | undefined;
}
export interface DraftBlock {
  kind: BlockKind;
  items: DraftItem[];
  label?: string | undefined;
  language?: string | undefined;
  headerRows?: number | undefined;
  page?: number | undefined;
  picture?: Picture | undefined;
  /** Names links can use to reach this block, chapter or section. */
  anchors?: string[] | undefined;
}
export interface DraftSection {
  title?: string | undefined;
  level: number;
  blocks: DraftBlock[];
  anchors?: string[] | undefined;
}
export interface DraftChapter {
  title: string;
  role?: Chapter["role"] | undefined;
  sections: DraftSection[];
  anchors?: string[] | undefined;
}
export interface BookDraft {
  title: string;
  author?: string | undefined;
  source: { format: BookSource["format"]; name?: string | undefined; contentHash: string };
  importer: Book["importer"];
  chapters: DraftChapter[];
  diagnostics: Diagnostic[];
}

/**
 * Prefix of a link `target` that names an anchor and still has to be resolved.
 * Until then a link may also hold an `href`, used when the name is not in the book.
 */
const PENDING = "anchor:";
export const anchorTarget = (name: string): string => PENDING + name;

/** The text an id and an anchor are measured in: items on lines, table cells split by tabs. */
export function blockText(block: Pick<Block, "items">): string {
  return block.items.map((i) => i.text).join("\n");
}

/** Turns a draft into a finished book: ids, content hash, resolved links, no empty parts. */
export function finishBook(draft: BookDraft): Book {
  const ids = new IdMaker();
  const hash = draft.source.contentHash;
  const anchors = new Map<string, string>();
  const name = (names: readonly string[] | undefined, id: string) => {
    for (const n of names ?? []) if (!anchors.has(n)) anchors.set(n, id);
  };

  const pictures = new Map<string, Picture>();
  const chapters: Chapter[] = [];
  for (const chapter of draft.chapters) {
    const kept = chapter.sections.filter((s) => s.title || s.blocks.length > 0);
    const title = chapter.title.trim() || "Untitled";
    const id = ids.make("c", title);
    name(chapter.anchors, id);
    const sections = (kept.length > 0 ? kept : [{ level: 0, blocks: [] } as DraftSection]).map((section): Section => {
      const sectionId = ids.make("s", `${title}|${section.title ?? ""}`);
      name(section.anchors, sectionId);
      const blocks = section.blocks.map((b): Block => {
        const block = finishBlock(b);
        if (b.picture) {
          block.picture = pictureId(b.picture, pictures);
          pictures.set(block.picture, b.picture);
        }
        // A picture without a caption has only itself to be known by.
        block.id = ids.make("b", blockText(block) || (block.picture ?? ""));
        name(b.anchors, block.id);
        return block;
      });
      return { id: sectionId, ...(section.title ? { title: section.title } : {}), level: section.title ? Math.max(1, section.level) : 0, blocks };
    });
    chapters.push({ id, title, role: chapter.role ?? "body", sections });
  }

  const diagnostics = [...draft.diagnostics];
  const dropped = resolveLinks(chapters, anchors);
  if (dropped > 0) {
    diagnostics.push({ code: "links.unresolved", severity: "warning", message: "Links to parts that are not in the book were turned into plain text", count: dropped });
  }
  return {
    formatVersion: FORMAT_VERSION,
    id: `book_${hash.slice("sha256:".length, "sha256:".length + 16)}`,
    title: draft.title.trim() || "Untitled",
    ...(draft.author?.trim() ? { author: draft.author.trim() } : {}),
    source: { format: draft.source.format, contentHash: hash, ...(draft.source.name ? { name: draft.source.name } : {}) },
    importer: draft.importer,
    chapters,
    ...(pictures.size > 0 ? { pictures: Object.fromEntries(pictures) } : {}),
    diagnostics,
  };
}

/** A picture up to this size is hashed whole, and of a larger one evenly spread parts of it. */
const HASHED = 8192;
const PARTS = 64;

/**
 * By content, so a picture that is shown twice in one size is stored once. Hashing the
 * tens of megabytes of a textbook would take longer than the rest of its import.
 */
function pictureId(picture: Picture, known: ReadonlyMap<string, Picture>): string {
  const { data, width, height } = picture;
  const length = HASHED / PARTS;
  const step = (data.length - length) / (PARTS - 1);
  const sample = data.length <= HASHED ? data : Array.from({ length: PARTS }, (_, i) => data.slice(Math.round(i * step), Math.round(i * step) + length)).join("");
  const id = `p_${sha256Hex(`${width}x${height} ${data.length} ${sample}`).slice(0, 16)}`;
  // Two pictures can differ only between those parts.
  for (let n = 1; ; n++) {
    const name = n === 1 ? id : `${id}_${n}`;
    const other = known.get(name);
    if (!other || (other.data === data && other.width === width && other.height === height)) return name;
  }
}

function finishBlock(b: DraftBlock): Block {
  return {
    id: "",
    kind: b.kind,
    ...(b.label ? { label: b.label } : {}),
    ...(b.language ? { language: b.language } : {}),
    ...(b.headerRows !== undefined ? { headerRows: b.headerRows } : {}),
    ...(b.page !== undefined ? { page: b.page } : {}),
    items: b.items.map(finishItem),
  };
}

function finishItem(item: DraftItem): Item {
  let { text } = item.content;
  let spans: Span[] = [...item.content.spans];
  const cells: { start: number; end: number }[] = [];
  if (item.cells) {
    text = "";
    spans = [];
    item.cells.forEach((cell, i) => {
      if (i > 0) text += "\t";
      const start = text.length;
      for (const s of cell.spans) spans.push({ ...s, start: s.start + start, end: s.end + start });
      text += cell.text;
      cells.push({ start, end: text.length });
    });
  }
  return {
    text,
    ...(item.marker ? { marker: item.marker } : {}),
    ...(item.depth ? { depth: item.depth } : {}),
    ...(spans.length > 0 ? { spans } : {}),
    ...(item.cells ? { cells } : {}),
  };
}

function resolveLinks(chapters: Chapter[], anchors: ReadonlyMap<string, string>): number {
  let dropped = 0;
  for (const chapter of chapters) for (const section of chapter.sections) for (const block of section.blocks) for (const item of block.items) {
    if (!item.spans) continue;
    const spans = item.spans.flatMap((span): Span[] => {
      if (span.type !== "link" || !span.target?.startsWith(PENDING)) return [span];
      const target = anchors.get(span.target.slice(PENDING.length));
      const { target: _pending, href, ...rest } = span;
      if (target) return [{ ...rest, target }];
      if (href) return [{ ...rest, href }];
      dropped++;
      return [];
    });
    if (spans.length > 0) item.spans = spans;
    else delete item.spans;
  }
  return dropped;
}
