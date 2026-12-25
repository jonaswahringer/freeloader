import type { PdfPage } from "@freeloader/core";
import { PageBuilder, type FontInfo, type Rect } from "@freeloader/pdf-mupdf/page-builder";

/** Takes apart the row of numbers that PageEvents.c writes. */
export function readPage({ values, fonts }: { values: Uint8Array; fonts: string }): PdfPage {
  // The bytes may start anywhere in their buffer, but 32-bit numbers have to be aligned.
  const row = new Float32Array(values.slice().buffer);
  const known = fonts.split("\n").filter(Boolean).map(font);
  const rect = (at: number): Rect => [row[at]!, row[at + 1]!, row[at + 2]!, row[at + 3]!];

  const builder = new PageBuilder(rect(0));
  let at = 4;
  while (at < row.length) {
    const event = row[at++];
    switch (event) {
      case 1:
        builder.image(rect(at));
        at += 4;
        break;
      case 2:
        builder.vector(rect(at), row[at + 4] === 1);
        at += 5;
        break;
      case 3:
        builder.beginLine(rect(at), row[at + 4]!, row[at + 5]!);
        at += 6;
        break;
      case 4:
        builder.char({ text: String.fromCodePoint(row[at]!), x0: row[at + 1]!, x1: row[at + 2]!, y: row[at + 3]!, size: row[at + 4]!, font: known[row[at + 5]!]! });
        at += 6;
        break;
      case 5:
        builder.endLine();
        break;
      default:
        throw new Error(`Unknown page event ${event}`);
    }
  }
  return builder.page();
}

function font(line: string): FontInfo {
  const [bold, italic, mono, ...name] = line.split(" ");
  return { bold: bold === "1", italic: italic === "1", mono: mono === "1", name: name.join(" ") };
}
