import { importPdfDocument, type Book } from "@freeloader/core";
import { openBookFile } from "@freeloader/reader";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { openPdf } from "../../modules/mupdf/index.ts";
import type { FileReference } from "../../modules/opened-file/index.ts";

/** Lets the reader pick a file. Null when nothing was picked. */
export async function pickFile(): Promise<FileReference | null> {
  // The picker knows the name of the file; its address often has no name in it.
  const { assets } = await getDocumentAsync({ copyToCacheDirectory: false });
  return assets?.[0] ?? null;
}

export async function importFile({ uri, name }: FileReference, onProgress: (message: string) => void): Promise<Book> {
  onProgress(`Opening ${name} …`);
  // Importing blocks the screen, so let it show that work has started.
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 50));
  if (!/\.pdf$/i.test(name)) return openBookFile({ path: name, bytes: await new File(uri).bytes() });

  const { document, hash } = await openPdf(uri);
  let shown = 0;
  return importPdfDocument(document, hash, {
    name,
    onProgress: (done, total) => {
      // In steps of ten percent, because each one redraws the screen.
      const percent = Math.floor((done / total) * 10) * 10;
      if (percent > shown) onProgress(`Converting ${name}: ${(shown = percent)} %`);
    },
  });
}
