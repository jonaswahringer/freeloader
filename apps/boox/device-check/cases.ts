import type { Book } from "@freeloader/core";
import { File, Paths } from "expo-file-system";
import { importFile } from "../src/library/import-file.ts";
import recorded from "./cases.json";

declare function atob(text: string): string;

/** The files `write-cases.ts` recorded, and the SHA-256 of the book the computer makes of each. */
export const cases = recorded.map(({ path, base64, expected }) => ({
  path,
  expected,
  /** Imports the file from storage, exactly as the app does. */
  open: async (): Promise<Book> => {
    const file = new File(Paths.cache, path);
    file.create({ overwrite: true });
    await file.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    return importFile({ uri: file.uri, name: path }, () => {});
  },
}));
