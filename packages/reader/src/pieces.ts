import type { Block, BlockKind, Chapter, Item, Span } from "@freeloader/core";

export type PieceRole = "chapterTitle" | "heading" | "label" | "picture" | BlockKind;

/**
 * A run of text that is set as one paragraph: a title, a list entry, a code
 * line, a table row. Pages are made of whole pieces and of lines of pieces.
 *
 * The pieces of a chapter depend only on the book, never on text size or
 * screen, so an index into them stays valid when the layout changes.
 */
export interface Piece {
  role: PieceRole;
  text: string;
  spans: readonly Span[];
  /** Where the text sits in the book. Titles and labels are not part of a block's text. */
  source?: { blockId: string; offset: number };
  /** Headings only: 1 is the largest. */
  level?: number;
  marker?: string;
  /** How far lists are nested; 0 at the outer level. */
  depth: number;
  /** Set when the row is drawn in columns. Such a row can't be split across pages. */
  cells?: readonly { start: number; end: number }[];
  header?: boolean;
  /** Drawn in place of the text, which is then empty. `id` is a key in the book's `pictures`. */
  picture?: { id: string; /** What it shows, for who can't see it. */ description: string };
  /** The number of a formula, at the end of its line. */
  number?: string;
  /** False when it follows a piece of the same block, and so sits close to it. */
  startsBlock: boolean;
  /** Must not be the last thing on a page. */
  keepWithNext: boolean;
}

/** Up to this many columns, cells may hold whole sentences. */
const TEXT_COLUMNS = 4;
const MAX_CELL_LENGTH = 120;
/** More columns are narrower, so the same text would make the row higher. */
const MAX_COLUMNS_TIMES_CELL = TEXT_COLUMNS * MAX_CELL_LENGTH;
/** With more columns, also their longest words have to fit next to each other. */
const MAX_ROW_LENGTH = 50;

export function chapterPieces(chapter: Chapter): Piece[] {
  const pieces: Piece[] = [title("chapterTitle", chapter.title)];
  for (const section of chapter.sections) {
    if (section.title) pieces.push({ ...title("heading", section.title), level: section.level });
    for (const block of section.blocks) pieces.push(...blockPieces(block));
  }
  return pieces;
}

function title(role: PieceRole, text: string): Piece {
  return { role, text, spans: [], depth: 0, startsBlock: true, keepWithNext: true };
}

function blockPieces(block: Block): Piece[] {
  if (block.picture === undefined) return textPieces(block);
  const text = block.items.map((item) => item.text).join(" ");
  const isEquation = block.kind === "equation";
  const hasCaption = !isEquation && Boolean(text || block.label);
  const picture: Piece = {
    role: isEquation ? "equation" : "picture",
    text: "",
    spans: [],
    picture: { id: block.picture, description: text },
    depth: 0,
    startsBlock: true,
    keepWithNext: hasCaption,
    // Like a title, it leaves the address in the book to the text below it.
    ...(hasCaption ? {} : { source: { blockId: block.id, offset: 0 } }),
    ...(isEquation && block.label ? { number: block.label } : {}),
  };
  return hasCaption ? [picture, ...textPieces(block)] : [picture];
}

function textPieces(block: Block): Piece[] {
  const pieces: Piece[] = block.label ? [title("label", block.label)] : [];
  const columns = block.kind === "table" && fitsColumns(block.items);
  let offset = 0;
  block.items.forEach((item, index) => {
    const header = index < (block.headerRows ?? 0);
    const piece: Piece = {
      role: block.kind,
      text: item.text,
      spans: item.spans ?? [],
      source: { blockId: block.id, offset },
      depth: item.depth ?? 0,
      startsBlock: pieces.length === 0,
      keepWithNext: header && index < block.items.length - 1,
      ...(item.marker ? { marker: item.marker } : {}),
      ...(header ? { header } : {}),
      ...(columns && item.cells ? { cells: item.cells } : {}),
    };
    pieces.push(block.kind === "table" && !columns ? oneCellPerLine(piece) : piece);
    offset += item.text.length + 1; // the line feed `blockText` puts between items
  });
  return pieces;
}

/**
 * A row in columns can't be split, so one that turns out higher than a page is
 * set as one cell per line. Only the screen knows its height at a text size.
 */
export function rowOnPage(row: Piece, height: number, pageHeight: number): Piece {
  return height > pageHeight ? oneCellPerLine(row) : row;
}

/** The length of the text stays the same, so offsets still hold. */
function oneCellPerLine({ cells, ...row }: Piece): Piece {
  return { ...row, text: row.text.replaceAll("\t", "\n") };
}

/** A table that doesn't fit gets one cell per line instead. */
function fitsColumns(rows: readonly Item[]): boolean {
  if (rows.some((row) => !row.cells?.length)) return false;
  const columns = Math.max(...rows.map((row) => row.cells!.length));
  const cells = rows.flatMap((row) => row.cells!.map((c) => row.text.slice(c.start, c.end)));
  const longestCell = Math.max(...cells.map((cell) => cell.length));
  if (longestCell > MAX_CELL_LENGTH || columns * longestCell > MAX_COLUMNS_TIMES_CELL) return false;
  if (columns <= TEXT_COLUMNS) return true;
  const longestWord = Math.max(...cells.flatMap((cell) => cell.split(/\s+/).map((word) => word.length)));
  return columns * longestWord <= MAX_ROW_LENGTH;
}
