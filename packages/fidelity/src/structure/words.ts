import type { Book, PdfEngine, PdfPage } from "@freeloader/core";
import { wordsOf } from "./book-flow.ts";

/** An engine that also counts the words on the pages it reads. */
export function countingWords(engine: PdfEngine): { engine: PdfEngine; printed: Map<string, number> } {
  const printed = new Map<string, number>();
  const count = (page: PdfPage) => {
    for (const line of page.lines) for (const word of splitWords(line.runs.map((r) => r.text).join(""))) printed.set(word, (printed.get(word) ?? 0) + 1);
    return page;
  };
  const open: PdfEngine["open"] = async (bytes) => {
    const document = await engine.open(bytes);
    return { ...document, page: async (index) => count(await document.page(index)) };
  };
  return { engine: { ...engine, open }, printed };
}

/**
 * How many of the printed words stand anywhere in the book. Running heads and the words
 * in drawings are left out on purpose, so this is no score: it is a floor, which falls when
 * text is thrown away or runs together.
 */
export function wordsKept(printed: ReadonlyMap<string, number>, book: Book): { printed: number; kept: number } {
  const left = new Map(printed);
  let kept = 0;
  for (const word of wordsOf(book).flatMap(splitWords)) {
    const count = left.get(word) ?? 0;
    if (count === 0) continue;
    left.set(word, count - 1);
    kept++;
  }
  return { printed: [...printed.values()].reduce((a, b) => a + b, 0), kept };
}

const splitWords = (text: string): string[] => text.normalize("NFKC").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
