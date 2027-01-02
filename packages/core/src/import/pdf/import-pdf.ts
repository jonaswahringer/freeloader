import { finishBook, type BookDraft, type DraftBlock, type DraftItem } from "../../format/draft.ts";
import { contentHash } from "../../format/hash.ts";
import { EMPTY, type RichText } from "../../format/rich-text.ts";
import type { BlockKind, Book, Diagnostic } from "../../format/schema.ts";
import { splitCaptionLabel } from "../caption.ts";
import { ImportError } from "../errors.ts";
import { IMPORTER_VERSION } from "../version.ts";
import { buildChapters, tierOf, type Flow } from "./chapters.ts";
import { codeLines } from "./code.ts";
import type { Element, TextLine } from "./elements.ts";
import type { PdfDocument, PdfEngine, PdfPage } from "./engine.ts";
import { layOut, type Layout, type Row } from "./layout.ts";
import { markHeadings } from "./headings.ts";
import { linkNotes, takeCited } from "./notes.ts";
import { cutPictures } from "./pictures.ts";
import { readColumn } from "./read-column.ts";
import { stitch } from "./stitch.ts";
import { Hyphenation, joinLines, toRichText, type RichOptions } from "./text.ts";
import { findZones } from "./zones.ts";

export interface PdfOptions {
  /** File name, kept in the book as its source and used as the title of last resort. */
  name?: string;
  /** Called after each step, for a progress bar. A page is read first, and later its pictures. */
  onProgress?: (done: number, total: number) => void;
}

export async function importPdf(bytes: Uint8Array, engine: PdfEngine, options: PdfOptions = {}): Promise<Book> {
  // An engine may take over the memory it is given, so the hash comes first.
  const hash = (await engine.contentHash?.(bytes)) ?? contentHash(bytes);
  return importPdfDocument(await engine.open(bytes), hash, options);
}

/**
 * For an engine that opens files itself, so that a large PDF never has to be in
 * memory here. `hash` is what `contentHash` gives for the file: `sha256:` and the
 * SHA-256 in lower-case hex. Closes the document.
 */
export async function importPdfDocument(document: PdfDocument, hash: string, options: PdfOptions = {}): Promise<Book> {
  try {
    return await read(document, hash, options);
  } finally {
    document.close();
  }
}

async function read(document: PdfDocument, hash: string, options: PdfOptions): Promise<Book> {
  const pages: PdfPage[] = [];
  for (let i = 0; i < document.pageCount; i++) {
    pages.push(await readPage(document, i));
    options.onProgress?.(i + 1, document.pageCount * 2);
  }
  const letters = pages.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.runs.reduce((k, r) => k + r.text.trim().length, 0), 0), 0);
  if (letters < pages.length * 10) throw new ImportError("no-text", "This PDF has no text, only pictures of pages. It needs text recognition (OCR) first.");

  const source = { format: "pdf" as const, name: options.name, contentHash: hash };
  return finishBook(await structure(pages, document, source, (page) => options.onProgress?.(pages.length + page, pages.length * 2)));
}

/** An engine opens a damaged file as far as it can, and may only fail at one of its pages. */
async function readPage(document: PdfDocument, index: number): Promise<PdfPage> {
  try {
    return await document.page(index);
  } catch {
    throw new ImportError("unreadable", `This PDF is damaged: page ${index + 1} could not be read.`);
  }
}

/** From printed pages to a book: rows, elements, joined elements, chapters. */
async function structure(pages: readonly PdfPage[], document: PdfDocument, source: BookDraft["source"], onPage: (page: number) => void): Promise<BookDraft> {
  const layout = layOut(pages);
  const hyphenation = new Hyphenation(pages.flatMap((p) => p.lines.map((l) => l.runs.map((r) => r.text).join(""))));
  const text = (lines: readonly TextLine[], options?: RichOptions) => toRichText(joinLines(lines, hyphenation), options);
  const diagnostics: Diagnostic[] = [];
  const titlePage = takeTitlePage(layout);
  const columns = layout.columns.map((column) => ({ column, zones: findZones(column, layout.metrics) }));
  markHeadings(columns, layout.metrics);
  const pictures = await cutPictures(columns, layout.metrics, document, onPage);

  const elements: Element[] = [];
  const notes: Element[] = [];
  const uncited: Element[] = [];
  let figureLabels = 0, lostLabels = 0, ornaments = 0;
  for (const page of new Set(layout.columns.map((c) => c.page))) {
    const contents = columns.filter((c) => c.column.page === page).map((c) => readColumn(c.column, c.zones, layout.metrics));
    const own = contents.flatMap((c) => c.elements);
    const found: Element[] = [];
    for (const note of contents.flatMap((c) => c.notes)) {
      const open = found.at(-1) ?? notes.at(-1);
      // Small print at the foot without a number goes on from the last note.
      if (note.entries[0]!.marker === undefined && open) open.entries[0]!.lines.push(...note.entries[0]!.lines);
      else found.push(note);
    }
    const loose = linkNotes(own, found);
    notes.push(...found.filter((note) => !loose.includes(note)));
    uncited.push(...loose);
    elements.push(...own, ...loose);
    figureLabels += contents.reduce((n, c) => n + c.figureLabels, 0);
    lostLabels += contents.reduce((n, c) => n + c.lostLabels, 0);
    ornaments += contents.reduce((n, c) => n + c.ornaments, 0);
  }

  const flow: Flow[] = titlePage.blocks.map((rows) => ({
    block: { kind: "paragraph", page: rows[0]!.page, items: [{ content: text(rows.map((r) => r.cells.flatMap((c) => c.pieces)), { dropWhole: true }) }] },
  }));
  for (const element of stitch(elements, layout.metrics)) {
    if (element.kind === "heading") {
      // A title has no styles, so the number of a note would be read as a part of its last word.
      const words = element.entries[0]!.lines.map((line) => line.filter((piece) => !piece.note));
      flow.push({ heading: { size: tierOf(element), level: element.level, text: text(words).text.replace(/\s*[–—]$/, "") }, page: element.page });
    } else flow.push({ block: toBlock(element, text) });
    const cited = takeCited(element, notes);
    if (cited.length > 0) {
      const items = cited.map((n): DraftItem => ({ marker: n.entries[0]!.marker, content: text(n.entries[0]!.lines) }));
      flow.push({ block: { kind: "footnote", page: cited[0]!.page, items } });
    }
  }

  const report = (code: string, count: number, message: string, severity: Diagnostic["severity"] = "info") => {
    if (count > 0) diagnostics.push({ code, severity, message, count });
  };
  report("figure.missing", pictures.figuresMissing, "Figures whose drawing was not found have only their caption", "warning");
  report("figure.labels", figureLabels, "Lines of text drawn inside figures are only in the pictures");
  report("figure.text-lost", lostLabels, "Lines of text drawn inside figures were left out, as the drawing was not found", "warning");
  report("equation.text", pictures.formulasMissing, "Formulas that could not be cut out are kept as text, which may be hard to read", "warning");
  report("equation.unsure", pictures.formulasUnsure, "Formulas with other signs close to them may lack a part", "warning");
  report("ornament.dropped", ornaments, "Ornaments between passages were left out");
  report("footnote.uncited", uncited.length, "Footnotes whose number was not found in the text stand at the end of their page", "warning");
  const blank = pages.filter((p) => p.lines.length === 0 && p.graphics.some((g) => g.kind === "image")).length;
  report("page.no-text", blank, "Pages that are only a picture have no text to import", "warning");

  const title = document.title ?? titlePage.title ?? source.name?.replace(/\.pdf$/i, "") ?? "Untitled";
  const chapters = buildChapters(flow, { title });
  if (chapters.length === 1) report("chapters.none", 1, "No chapter headings were found, so the book is one chapter", "warning");
  return { title, author: document.author, source, importer: { name: "pdf", version: IMPORTER_VERSION }, chapters, diagnostics };
}

type ToText = (lines: readonly TextLine[], options?: RichOptions) => RichText;

function toBlock(element: Element, text: ToText): DraftBlock {
  const kind = element.kind as Exclude<Element["kind"], "heading">;
  const base = { page: element.page, picture: element.picture, ...(element.label ? { label: text(element.label).text } : {}) };
  switch (kind) {
    case "contents": return { ...base, kind: "bulletList", items: element.entries.map((e) => ({ content: text(e.lines) })) };
    case "caption": {
      const { label, content } = splitCaptionLabel(text(element.entries[0]!.lines, { dropWhole: true }));
      // The label is set in bold; that is over once it stands on its own.
      return { ...base, kind, label, items: [{ content }] };
    }
    case "code": return {
      ...base, kind, language: element.language,
      items: codeLines(element.entries).map((line) => ({ content: toRichText(line, { keepSpaces: true }) })),
    };
    case "verse": return { ...base, kind, items: element.entries.map((e) => ({ content: toRichText(e.lines[0]!, { keepSpaces: true }) })) };
    case "table": return {
      ...base, kind, headerRows: element.headerRows ?? 0,
      items: element.entries.map((e, i) => ({ content: EMPTY, cells: e.cells!.map((c) => text(c, { dropWhole: i < (element.headerRows ?? 0) })) })),
    };
    default: {
      const own: BlockKind = kind;
      const dropWhole = own === "quote" || own === "equation" || own === "box";
      return { ...base, kind: own, items: element.entries.map((e) => ({ marker: e.marker, depth: e.depth, content: text(e.lines, { dropWhole }) })) };
    }
  }
}

/**
 * A title page has little text, and its title is much larger than the body. Its
 * lines belong together by style, not by the rules for running text. Where other
 * pages have a title like it at the same height, as lessons do, it is one of them.
 */
function takeTitlePage(layout: Layout): { title?: string; blocks: Row[][] } {
  const page = layout.columns[0]?.page;
  const own = layout.columns.filter((c) => c.page === page);
  const rows = own.flatMap((c) => c.rows).sort((a, b) => a.baseline - b.baseline);
  const largest = rows.reduce((a, b) => (b.size > a.size ? b : a), rows[0]!);
  if (page !== 1 || rows.length > 15 || largest.size < layout.metrics.bodySize * 1.8) return { blocks: [] };
  const isLikeIt = (row: Row) => Math.abs(row.size - largest.size) < 0.3 && Math.abs(row.baseline - largest.baseline) < 2;
  if (layout.columns.filter((c) => c.page !== page && c.rows.some(isLikeIt)).length > 1) return { blocks: [] };
  layout.columns.splice(0, own.length);
  const groups: Row[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1]?.at(-1);
    if (last && Math.abs(last.size - row.size) < 0.15 && last.italic === row.italic && row.baseline - last.baseline < row.size * 1.7) groups[groups.length - 1]!.push(row);
    else groups.push([row]);
  }
  const title = groups.find((g) => g.includes(largest))!;
  return { title: title.map((r) => r.text.trim()).join(" "), blocks: groups.filter((g) => g !== title) };
}
