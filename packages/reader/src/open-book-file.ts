import { decodeText, importHtml, importMarkdownFile, ImportError, importPdf, parseBook, type Book, type PdfEngine, type ReadFile, type SourceFile } from "@freeloader/core";

export class UnsupportedFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedFileError";
  }
}

/** For a device with a PDF engine: like `openBookFile`, and PDFs too. */
export async function openFile(file: SourceFile, pdfEngine: PdfEngine, readFile?: ReadFile): Promise<Book> {
  if (/\.pdf$/i.test(file.path)) return importPdf(file.bytes, pdfEngine, { name: file.path });
  return openBookFile(file, readFile);
}

/** Turns a file the reader picked into a book, going by its name. `readFile` gives the images beside it. */
export function openBookFile(file: SourceFile, readFile?: ReadFile): Book {
  const extension = /\.([^./]+)$/.exec(file.path)?.[1]?.toLowerCase();
  switch (extension) {
    case "json": return parseBook(parseJson(file));
    case "md": case "markdown": case "mdown": case "mkdn": case "txt": return importMarkdownFile(file, { readFile });
    case "html": case "htm": case "xhtml": return importHtml([file], { name: file.path, readFile });
    case "pdf": throw new UnsupportedFileError("PDFs are converted on the computer first. Open the .json file made there.");
    default: throw new UnsupportedFileError("Freeloader opens PDF, Markdown and HTML files, and converted books (.json).");
  }
}

function parseJson(file: SourceFile): unknown {
  try {
    return JSON.parse(decodeText(file));
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError("unreadable", `"${file.path}" is damaged or not a converted book.`);
  }
}
