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
