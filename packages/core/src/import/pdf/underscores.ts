import type { Box, PdfGraphic, PdfLine, PdfRun } from "./engine.ts";

/**
 * TeX draws the underscore in "batch_size" as a short line, with the letters before and
 * after it as lines of their own. Puts the sign back, and the word together again.
 */
export function drawnUnderscores(source: readonly PdfLine[], graphics: readonly PdfGraphic[]): PdfLine[] {
  const lines = [...source];
  const strokes = graphics.filter(({ kind, box }) => kind !== "image" && box.y1 - box.y0 < 1 && box.x1 - box.x0 < 10).map((g) => g.box).sort((a, b) => a.x0 - b.x0);
  for (const stroke of strokes) {
    const before = lines.findIndex((line) => isUnder(stroke, line.runs[line.runs.length - 1]!) && Math.abs(line.box.x1 - stroke.x0) < 1.5 && /[\p{L}\p{N}]$/u.test(line.runs[line.runs.length - 1]!.text));
    const after = lines.findIndex((line) => isUnder(stroke, line.runs[0]!) && Math.abs(line.box.x0 - stroke.x1) < 1.5 && /^[\p{L}\p{N}]/u.test(line.runs[0]!.text));
    if (before < 0 || after < 0 || before === after) continue;
    lines[before] = joined(lines[before]!, stroke, lines[after]!);
    lines.splice(after, 1);
  }
  return lines;
}

/** At the baseline or just below it, and as wide as an underscore is. */
const isUnder = (stroke: Box, { baseline, size }: PdfRun) =>
  stroke.y0 > baseline - size * 0.15 && stroke.y0 < baseline + size * 0.3 && stroke.x1 - stroke.x0 > size * 0.2 && stroke.x1 - stroke.x0 < size * 0.7;

function joined(left: PdfLine, stroke: Box, right: PdfLine): PdfLine {
  const last = left.runs[left.runs.length - 1]!;
  const signed: PdfRun = { ...last, text: `${last.text}_`, starts: [...last.starts, stroke.x0], x1: stroke.x1 };
  const box = { x0: left.box.x0, x1: right.box.x1, y0: Math.min(left.box.y0, right.box.y0), y1: Math.max(left.box.y1, right.box.y1) };
  return { box, runs: [...left.runs.slice(0, -1), signed, ...right.runs] };
}
