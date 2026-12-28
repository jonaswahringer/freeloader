import { readdirSync, readFileSync } from "node:fs";
import { importPdf, validateBook, type Book } from "@freeloader/core";
import { mupdfEngine } from "@freeloader/pdf-mupdf";
import { compare, type Score } from "./compare.ts";
import { outlineOf, readExpected } from "./expected.ts";

const EXPECTED = new URL("../expected/", import.meta.url);
const PDFS = new URL("../../../TestPDFs/", import.meta.url);

export interface Result extends Score {
  source: string;
  book: Book;
}

/** Imports every test PDF that has an expected output and compares the two. */
export async function scoreAll(): Promise<Result[]> {
  const results: Result[] = [];
  for (const name of readdirSync(EXPECTED).filter((f) => f.endsWith(".json")).sort()) {
    const { source, outline } = readExpected(new URL(name, EXPECTED));
    const book = await importPdf(new Uint8Array(readFileSync(new URL(source, PDFS))), mupdfEngine, { name: source });
    const score = compare(outline, outlineOf(book));
    for (const p of validateBook(book)) score.mismatches.push({ page: undefined, what: `invalid book: ${p.path}: ${p.message}` });
    results.push({ source, book, ...score });
  }
  return results;
}
