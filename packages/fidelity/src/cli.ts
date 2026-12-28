import { writeFileSync } from "node:fs";
import { scoreAll } from "./score.ts";

/**
 * `npm run score` imports the test PDFs and lists every difference from the
 * reviewed expected output. `--write` also saves the list as RESULTS.md, and
 * `--books <folder>` saves the imported books.
 */
const args = process.argv.slice(2);
const results = await scoreAll();
const lines = [
  "| PDF | Exactly right | Mismatches |", "| --- | --- | --- |",
  ...results.map((r) => `| ${r.source} | ${r.exact} of ${r.total} (${((100 * r.exact) / r.total).toFixed(1)} %) | ${r.mismatches.length} |`),
];
for (const r of results) {
  if (r.mismatches.length > 0) lines.push("", `## ${r.source}`, "", ...r.mismatches.map((m) => `- ${m.page === undefined ? "book" : `p${m.page}`}: ${m.what}`));
}
console.log(lines.join("\n"));

if (args.includes("--write")) {
  const head = "# PDF import against the reviewed expected output\n\nWritten by `npm run score -- --write`. One part is a chapter, a heading or a block.\nIt counts as right only if kind, label, text and every inline style match.\n\n";
  writeFileSync(new URL("../RESULTS.md", import.meta.url), `${head}${lines.join("\n")}\n`);
}
const folder = args[args.indexOf("--books") + 1];
if (args.includes("--books") && folder) for (const r of results) writeFileSync(`${folder}/${r.source}.json`, JSON.stringify(r.book, null, 1));
if (results.some((r) => r.mismatches.length > 0)) process.exitCode = 1;
