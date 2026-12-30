import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { formulaToLatex } from "@freeloader/core";
import { findFormulas, scorePaper, toCase, type Paper, type Reader, type Verdict } from "./score.ts";

/**
 * `bun run score-formulas cases.json` reads the formulas of the PDFs beside that file as LaTeX and
 * says how many are proven, and how many points that is: half a one when only an index has another
 * size. `--total` prints one line and nothing about single formulas.
 * `--write` finds the formulas of all PDFs in the folder and writes the file, once.
 * `--reader file.ts` tries another `formulaToLatex`. `--out file.json` saves every verdict.
 */
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { total: { type: "boolean" }, write: { type: "boolean" }, reader: { type: "string" }, out: { type: "string" } },
});
const path = resolve(positionals[0] ?? "cases.json");
const folder = dirname(path);

if (values.write) {
  if (existsSync(path)) throw new Error(`${path} is there already. The number of formulas is fixed once.`);
  const papers: Paper[] = [];
  for (const file of readdirSync(folder).filter((f) => f.endsWith(".pdf")).sort()) papers.push({ file, formulas: (await findFormulas(`${folder}/${file}`)).map(toCase) });
  writeFileSync(path, JSON.stringify({ papers }));
  console.log(`${papers.reduce((n, p) => n + p.formulas.length, 0)} formulas in ${papers.length} papers`);
} else {
  const read: Reader = values.reader ? ((await import(resolve(values.reader))) as { formulaToLatex: Reader }).formulaToLatex : formulaToLatex;
  const { papers } = JSON.parse(readFileSync(path, "utf8")) as { papers: Paper[] };
  const results: { file: string; verdicts: Verdict[] }[] = [];
  for (const paper of papers) results.push({ file: paper.file, verdicts: await scorePaper(paper, folder, read) });
  if (!values.total) {
    for (const { file, verdicts } of results) console.log(`${share(verdicts)}  ${file}`);
    console.log(reasons(results.flatMap((r) => r.verdicts)));
    if (values.out) writeFileSync(values.out, JSON.stringify(results, null, 1));
  }
  console.log(share(results.flatMap((r) => r.verdicts)));
}

function share(verdicts: readonly Verdict[]): string {
  const proven = verdicts.filter((v) => v.fault === undefined).length;
  const points = verdicts.reduce((sum, v) => sum + v.points, 0);
  const percent = (n: number) => `${((100 * n) / Math.max(1, verdicts.length)).toFixed(1)} %`;
  return `${percent(proven).padStart(7)}  ${proven} of ${verdicts.length} proven, ${points} points (${percent(points)})`;
}

function reasons(verdicts: readonly Verdict[]): string {
  const count = new Map<string, number>();
  for (const { fault } of verdicts) {
    const reason = fault?.replace(/[:\d].*/, (rest) => (/^\d/.test(rest) ? rest.replace(/\d+/g, "n").replace(/:.*/, "") : ""));
    if (reason) count.set(reason, (count.get(reason) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([reason, n]) => `${String(n).padStart(7)}  ${reason}`).join("\n");
}
