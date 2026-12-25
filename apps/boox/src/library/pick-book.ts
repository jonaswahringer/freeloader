import type { Book } from "@freeloader/core";
import { openBookFile } from "@freeloader/reader";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";

/** Lets the reader pick a file and imports it. Null when nothing was picked. */
export async function pickBook(onPicked: () => void): Promise<Book | null> {
  // The picker knows the name of the file; its address often has no name in it.
  const { assets } = await getDocumentAsync({ copyToCacheDirectory: false });
  const picked = assets?.[0];
  if (!picked) return null;
  onPicked();
  const bytes = await new File(picked.uri).bytes();
  // Importing blocks the screen, so let it show that work has started.
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 50));
  return openBookFile({ path: picked.name, bytes });
}
