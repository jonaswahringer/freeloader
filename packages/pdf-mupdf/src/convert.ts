import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { ImportError, importPdf } from "@freeloader/core";
import { mupdfEngine } from "./index.ts";

/** `npm run convert -- book.pdf [--out folder]` writes book.json, which devices without a PDF engine open. */
const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string", default: "." } } });
if (positionals.length === 0) {
  console.error("Usage: npm run convert -- <file.pdf>... [--out <folder>]");
  process.exitCode = 2;
}
for (const path of positionals) {
  try {
    const book = await importPdf(readFileSync(path), mupdfEngine, { name: basename(path) });
    const target = join(values.out, `${basename(path).replace(/\.pdf$/i, "")}.json`);
    writeFileSync(target, JSON.stringify(book));
    console.log(`${target}: "${book.title}", ${book.chapters.length} chapters`);
    for (const d of book.diagnostics) console.log(`  ${d.severity}: ${d.message}`);
  } catch (error) {
    if (!(error instanceof ImportError)) throw error;
    console.error(`${path}: ${error.message}`);
    process.exitCode = 1;
  }
}
