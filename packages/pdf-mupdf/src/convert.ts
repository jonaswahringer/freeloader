import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ImportError, importPdf } from "@freeloader/core";
import { mupdfEngine } from "./index.ts";

/** `bun run convert book.pdf [--out folder]` writes book.json next to the PDF, or into the folder. */
const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
if (positionals.length === 0) {
  console.error("Usage: bun run convert <file.pdf>... [--out <folder>]");
  process.exitCode = 2;
}
for (const given of positionals) {
  const path = resolve(given);
  try {
    const book = await importPdf(readFileSync(path), mupdfEngine, { name: basename(path) });
    const target = resolve(values.out ?? dirname(path), `${basename(path).replace(/\.pdf$/i, "")}.json`);
    writeFileSync(target, JSON.stringify(book));
    console.log(`"${book.title}", ${book.chapters.length} chapters. Saved as ${target}`);
    for (const d of book.diagnostics) console.log(`  ${d.severity}: ${d.message}`);
  } catch (error) {
    if (!(error instanceof ImportError)) throw error;
    console.error(`${path}: ${error.message}`);
    process.exitCode = 1;
  }
}
