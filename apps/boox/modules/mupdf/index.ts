import { ImportError, type PdfDocument, type PdfPage } from "@freeloader/core";
import { PageBuilder, type FontInfo, type Rect } from "@freeloader/pdf-mupdf/page-builder";
import { NativeModule, requireNativeModule } from "expo";

interface PageRecord {
  events: Uint8Array;
  fonts: FontInfo[];
}

interface OpenPdf {
  readonly problem: "password" | "unreadable" | null;
  readonly sha256: string;
  readonly pageCount: number;
  readonly title: string | null;
  readonly author: string | null;
  readPage(index: number): Promise<PageRecord>;
  drawPage(index: number): Promise<string>;
  close(): void;
}

declare class MupdfModule extends NativeModule {
  open(uri: string): Promise<OpenPdf>;
}

const Mupdf = requireNativeModule<MupdfModule>("Mupdf");

/** Opens a PDF where it is stored, with MuPDF for Android. The hash is what the core calls `contentHash`. */
export async function openPdf(uri: string): Promise<{ document: PdfDocument; hash: string }> {
  const pdf = await Mupdf.open(uri);
  if (pdf.problem === "password") throw new ImportError("password", "This PDF is protected by a password.");
  if (pdf.problem === "unreadable") throw new ImportError("unreadable", "This file is damaged or is not a PDF.");
  return {
    hash: `sha256:${pdf.sha256}`,
    document: {
      pageCount: pdf.pageCount,
      title: pdf.title?.trim() || undefined,
      author: pdf.author?.trim() || undefined,
      page: async (index) => replay(await pdf.readPage(index)),
      drawing: (index) => pdf.drawPage(index),
      close: () => pdf.close(),
    },
  };
}

/** Reads what PageRecorder.kt wrote. */
function replay({ events, fonts }: PageRecord): PdfPage {
  const values = new Float32Array(events.slice().buffer);
  let at = 0;
  const next = (): number => values[at++]!;
  const rect = (): Rect => [next(), next(), next(), next()];

  const builder = new PageBuilder(rect());
  while (at < values.length) {
    const code = next();
    switch (code) {
      case 0: builder.image(rect()); break;
      case 1: builder.vector(rect(), true); break;
      case 2: builder.vector(rect(), false); break;
      case 3: builder.beginLine(rect(), next(), next()); break;
      case 4:
        builder.char({ text: String.fromCodePoint(next()), x0: next(), x1: next(), y: next(), size: next(), font: fonts[next()]! });
        break;
      case 5: builder.endLine(); break;
      default: throw new Error(`Unknown page event ${code}`);
    }
  }
  return builder.page();
}
