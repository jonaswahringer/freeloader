import type { Box, PdfGraphic } from "./engine.ts";

/** A straight line or a frame, whose box is right, ends at most this far outside its place. */
const CLOSE = 8;

/**
 * MuPDF makes the box of a stroked line with corners or curves larger than what is printed, by as
 * much on each side as the tips of its corners could reach at most: that of a line in a chart can go
 * across half the page. What sticks out of the place where it stands says by how much at least.
 */
export function fitStroke(graphic: PdfGraphic, place: Box): PdfGraphic {
  const { kind, box } = graphic;
  if (kind !== "stroke" || Math.min(box.x1 - box.x0, box.y1 - box.y0) <= 4) return graphic;
  const most = Math.min(box.x1 - box.x0, box.y1 - box.y0) / 2 - 1;
  const out = Math.min(most, Math.max(place.x0 - box.x0, box.x1 - place.x1, place.y0 - box.y0, box.y1 - place.y1));
  return out > CLOSE ? { kind, box: { x0: box.x0 + out, x1: box.x1 - out, y0: box.y0 + out, y1: box.y1 - out } } : graphic;
}

/** Longer lines are whole ones. Those of two tables side by side can touch as well. */
const LONGEST_PIECE = 10;

/** Some packages draw a ruled line in short pieces, each of which begins where the last one ends. */
export function joinPieces(graphics: readonly PdfGraphic[]): PdfGraphic[] {
  const lines: PdfGraphic[] = [];
  /** The lines before this one are above all pieces that are left. */
  let from = 0;
  for (const piece of graphics.filter(isPiece).sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)) {
    while (from < lines.length && lines[from]!.box.y0 < piece.box.y0 - 0.1) from++;
    let before = from;
    while (before < lines.length && !isContinued(lines[before]!, piece)) before++;
    if (before === lines.length) lines.push(piece);
    else lines[before] = { ...piece, box: { ...piece.box, x0: lines[before]!.box.x0, x1: Math.max(lines[before]!.box.x1, piece.box.x1) } };
  }
  return [...graphics.filter((g) => !isPiece(g)), ...lines];
}

function isPiece({ kind, box }: PdfGraphic): boolean {
  return kind !== "image" && box.y1 - box.y0 < 1.5 && box.x1 - box.x0 > box.y1 - box.y0 && box.x1 - box.x0 < LONGEST_PIECE;
}

function isContinued(line: PdfGraphic, { kind, box }: PdfGraphic): boolean {
  return line.kind === kind && Math.abs(line.box.y0 - box.y0) < 0.1 && Math.abs(line.box.y1 - box.y1) < 0.1 && box.x0 >= line.box.x0 && box.x0 < line.box.x1 + 0.2;
}
