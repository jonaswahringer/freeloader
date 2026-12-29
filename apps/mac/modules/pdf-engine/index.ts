import { ImportError, type PdfEngine } from "@freeloader/core";
import { requireNativeModule } from "expo";
import { readPage } from "./read-page.ts";

type Opened = { status: "opened"; id: number; pageCount: number; title: string; author: string };

const native = requireNativeModule<{
  open(bytes: Uint8Array): Promise<Opened | { status: "password" } | { status: "unreadable" }>;
  sha256(bytes: Uint8Array): Promise<string>;
  readPage(id: number, index: number): Promise<{ values: Uint8Array; fonts: string }>;
  drawPage(id: number, index: number): Promise<string>;
  close(id: number): Promise<void>;
}>("PdfEngine");

/**
 * The PDF engine port on top of MuPDF's C library. Hermes has no WebAssembly,
 * so mupdf.js doesn't run in the app; see docs/system/mac-test.md.
 */
export const nativePdfEngine: PdfEngine = {
  contentHash: async (bytes) => `sha256:${await native.sha256(bytes)}`,
  async open(bytes) {
    const file = await native.open(bytes);
    if (file.status === "password") throw new ImportError("password", "This PDF is protected by a password.");
    if (file.status === "unreadable") throw new ImportError("unreadable", "This file is damaged or is not a PDF.");
    return {
      pageCount: file.pageCount,
      title: file.title.trim() || undefined,
      author: file.author.trim() || undefined,
      page: async (index) => readPage(await native.readPage(file.id, index)),
      drawing: (index) => native.drawPage(file.id, index),
      close: () => void native.close(file.id),
    };
  },
};
