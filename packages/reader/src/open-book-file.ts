import { decodeText, importHtml, importMarkdownFile, ImportError, parseBook, type Book, type SourceFile } from "@freeloader/core";

export class UnsupportedFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedFileError";
  }
}

/** Turns a file the reader picked into a book, going by its name. */
export function openBookFile(file: SourceFile): Book {
  const extension = /\.([^./]+)$/.exec(file.path)?.[1]?.toLowerCase();
  switch (extension) {
    case "json": return parseBook(parseJson(file));
    case "md": case "markdown": case "mdown": case "mkdn": case "txt": return importMarkdownFile(file);
    case "html": case "htm": case "xhtml": return importHtml([file], { name: file.path });
    case "pdf": throw new UnsupportedFileError("PDFs are converted on the computer first. Open the .json file made there.");
    default: throw new UnsupportedFileError("Freeloader opens Markdown, HTML and converted books (.json).");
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
