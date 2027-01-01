import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { mupdfEngine } from "@freeloader/pdf-mupdf";
import { papersIn } from "./macros.ts";
import { onlyPrinted } from "./printed.ts";
import { readTex } from "./read-tex.ts";
import { sourceFiles } from "./source-files.ts";

/**
 * `bun src/structure/make-key.ts <folder> [--quiet]` writes `name.key.json` for each `name.pdf`
 * with its LaTeX source `name.src`, and lists what was left out because it isn't printed.
 */
const [folder, option] = process.argv.slice(2);
if (!folder) throw new Error("Which folder?");
for (const file of readdirSync(folder).filter((f) => f.endsWith(".src")).sort()) {
  const name = basename(file, ".src");
  const document = await mupdfEngine.open(new Uint8Array(readFileSync(join(folder, `${name}.pdf`))));
  const lines: string[] = [];
  for (let i = 0; i < document.pageCount; i++) for (const line of (await document.page(i)).lines) lines.push(line.runs.map((r) => r.text).join(""));
  document.close();
  const [best] = papersIn(sourceFiles(readFileSync(join(folder, file)))).map((tokens) => onlyPrinted(readTex(name, tokens), lines)).sort((a, b) => b.key.units.length - a.key.units.length);
  const { key, dropped } = best!;
  writeFileSync(join(folder, `${name}.key.json`), JSON.stringify(key));
  const counts = `${key.headings.length} headings, ${key.units.length} units, ${key.tables.length} tables, ${dropped.length} left out`;
  console.log(option === "--quiet" ? counts : [`${name}: ${counts}`, ...dropped.map((d) => `  ${d}`)].join("\n"));
}
