import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { importPdf } from "@freeloader/core";
import { mupdfEngine } from "@freeloader/pdf-mupdf";
import type { Key } from "./key.ts";
import { countingWords, wordsKept } from "./words.ts";
import { PARTS, scoreBook, total, type Scores } from "./score.ts";

/**
 * `bun run score-structure <folder>` imports each `name.pdf` in the folder that has a
 * `name.key.json` and compares the book with it. `--total` prints nothing about single
 * papers, `--faults` every fault, `--only <name>` reads one paper, `--json <file>` saves all.
 */
const args = process.argv.slice(2);
const option = (name: string) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
const folder = args[0]!;
const papers: Record<string, Scores> = {};
const words = { printed: 0, kept: 0 };
let seconds = 0, failed = 0;
for (const file of readdirSync(folder).filter((f) => f.endsWith(".key.json")).sort()) {
  const name = basename(file, ".key.json");
  if (option("--only") && option("--only") !== name) continue;
  const key = JSON.parse(readFileSync(join(folder, file), "utf8")) as Key;
  const bytes = new Uint8Array(readFileSync(join(folder, `${name}.pdf`)));
  const { engine, printed } = countingWords(mupdfEngine);
  const start = performance.now();
  // A paper that can't be imported has everything missing.
  const book = await importPdf(bytes, engine, { name: `${name}.pdf` }).catch(() => undefined);
  seconds += (performance.now() - start) / 1000;
  if (!book) failed++;
  const read = book ?? { formatVersion: 2 as const, id: "none", title: name, source: { format: "pdf" as const, contentHash: "" }, importer: { name: "none", version: "" }, chapters: [], diagnostics: [] };
  papers[name] = scoreBook(key, read);
  const own = wordsKept(printed, read);
  words.printed += own.printed;
  words.kept += own.kept;
}
const share = (s: { expected: number; right: number; madeUp: number }) => `${s.right.toFixed(1).replace(/\.0$/, "")} of ${s.expected}${s.madeUp > 0 ? ` +${s.madeUp}` : ""}`;
if (!args.includes("--total")) for (const [name, scores] of Object.entries(papers)) {
  console.log(`${name.padEnd(18)} ${PARTS.map((p) => `${p} ${share(scores[p])}`.padEnd(28)).join("")}`);
  if (args.includes("--faults")) for (const part of PARTS) for (const fault of scores[part].faults) console.log(`  ${part}: ${fault}`);
}
const all = total(Object.values(papers));
console.log(`${all.score.toFixed(2)}  ${PARTS.map((p) => `${p} ${all[p].percent.toFixed(2)} (${share(all[p])})`).join(", ")}  [${Object.keys(papers).length} papers, ${failed} failed, ${((100 * words.kept) / words.printed).toFixed(2)} % of words kept, ${seconds.toFixed(1)} s]`);
if (option("--json")) writeFileSync(option("--json")!, JSON.stringify(papers, null, 1));
