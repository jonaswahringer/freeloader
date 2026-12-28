import type { Book } from "@freeloader/core";
import { openFile } from "@freeloader/reader";
import { File } from "expo-file-system";
import { nativePdfEngine } from "../../modules/pdf-engine/index.ts";

/** Reads a file from the disk and imports it. */
export async function openDocument(path: string): Promise<Book> {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const bytes = await new File(fileUrl(path)).bytes();
  return openFile({ path: name, bytes }, nativePdfEngine);
}

const fileUrl = (path: string): string => `file://${path.split("/").map(encodeURIComponent).join("/")}`;
