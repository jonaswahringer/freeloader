import type { Block, BlockKind, Chapter, Item, Span } from "@freeloader/core";

export type PieceRole = "chapterTitle" | "heading" | "label" | BlockKind;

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
  /** False when it follows a piece of the same block, and so sits close to it. */
  startsBlock: boolean;
  /** Must not be the last thing on a page. */
  keepWithNext: boolean;
}

/** Wider tables get one cell per line, because columns would be too narrow to read. */
const MAX_COLUMNS = 4;
const MAX_CELL_LENGTH = 120;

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
  const pieces: Piece[] = block.label ? [title("label", block.label)] : [];
  const columns = block.kind === "table" && fitsColumns(block.items);
  let offset = 0;
  block.items.forEach((item, index) => {
    const header = index < (block.headerRows ?? 0);
    pieces.push({
      role: block.kind,
      // One cell per line. The length stays the same, so offsets still hold.
      text: block.kind === "table" && !columns ? item.text.replaceAll("\t", "\n") : item.text,
      spans: item.spans ?? [],
      source: { blockId: block.id, offset },
      depth: item.depth ?? 0,
      startsBlock: pieces.length === 0,
      keepWithNext: header && index < block.items.length - 1,
      ...(item.marker ? { marker: item.marker } : {}),
      ...(header ? { header } : {}),
      ...(columns && item.cells ? { cells: item.cells } : {}),
    });
    offset += item.text.length + 1; // the line feed `blockText` puts between items
  });
  return pieces;
}

function fitsColumns(rows: readonly Item[]): boolean {
  return rows.every((row) => {
    const cells = row.cells ?? [];
    return cells.length > 0 && cells.length <= MAX_COLUMNS && cells.every((c) => c.end - c.start <= MAX_CELL_LENGTH);
  });
}
