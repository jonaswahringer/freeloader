import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, openSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { type Book } from "@freeloader/core";
import { mupdfEngine } from "@freeloader/pdf-mupdf";
import { openFile } from "@freeloader/reader";
import { startRelay } from "@freeloader/relay";
import { compare } from "../../../packages/fidelity/src/compare.ts";
import { outlineOf, readExpected } from "../../../packages/fidelity/src/expected.ts";

/**
 * `bun run --cwd apps/mac check-import`: does the built app make the same books
 * as the computer does, and as the reviewed output says? Also asks the relay, with its
 * stand-in for Claude, for one answer and cancels a second one.
 */
const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..");
const root = join(app, "../..");
const temporary = realpathSync(mkdtempSync(join(tmpdir(), "freeloader-check-")));
const documents = join(temporary, "Documents");
mkdirSync(join(documents, "in"), { recursive: true });

const pdfs = readdirSync(join(root, "TestPDFs")).filter((f) => f.endsWith(".pdf")).map((f) => join(root, "TestPDFs", f));
const texts = ["README.md", "docs/book-format-v1.md", "docs/system/redesign.md", "docs/system/findings.md"].map((f) => join(root, f));
const files = [...pdfs, ...texts, join(here, "page.html")];
// As long as the longest chapter tried on the Boox, 750 kB, without one heading inside.
const longChapter = join(temporary, "long-chapter.md");
writeFileSync(longChapter, "# One long chapter\n\n" + Array.from({ length: 1650 }, (_, i) => `Paragraph ${i + 1}. ${"The page holds, the light falls across the table, and *nobody* hurries. ".repeat(6)}`).join("\n\n"));
files.push(longChapter);
for (const file of files) cpSync(file, join(documents, "in", basename(file)));

// The same app with another script inside.
const checker = join(temporary, "Check.app");
cpSync(join(app, "out/Freeloader Test.app"), checker, { recursive: true, verbatimSymlinks: true });
const run = (command: string, args: string[]) => {
  const { status, stdout, stderr } = spawnSync(command, args, { cwd: app, encoding: "utf8" });
  if (status !== 0) throw new Error(`${command} failed: ${stdout}${stderr}`);
};
const bundle = join(temporary, "main.jsbundle");
run(process.execPath, ["node_modules/react-native-macos/scripts/bundle.js", "bundle", "--entry-file", "device-check/import-screen.tsx", "--platform", "macos", "--dev", "false", "--minify", "false",
  "--bundle-output", bundle, "--config-cmd", `"${process.execPath}" node_modules/react-native-macos/cli.js config`]);
run("macos/Pods/hermes-engine/destroot/bin/hermesc", ["-emit-binary", "-O", "-w", "-out", join(checker, "Contents/Resources/main.jsbundle"), bundle]);
run("codesign", ["--force", "--deep", "--sign", "-", checker]);

const relay = await startRelay({ port: 0, directory: join(temporary, "relay"), binary: join(root, "packages/relay/test/fake-claude.mjs"), graceMs: 200, log: () => {} });
writeFileSync(join(documents, "in/relay.json"), JSON.stringify({ url: `http://127.0.0.1:${relay.port}` }));

const child = spawn(join(checker, "Contents/MacOS/Freeloader Test"), { env: { ...process.env, CFFIXED_USER_HOME: temporary }, stdio: ["ignore", "ignore", openSync(join(temporary, "app.log"), "w")] });
const done = join(documents, "out/done");
for (let i = 0; i < 150 && !existsSync(done) && child.exitCode === null; i++) await new Promise((r) => setTimeout(r, 200));
await new Promise((r) => setTimeout(r, 1000));
child.kill();

let failures = existsSync(done) ? 0 : 1;
const report = existsSync(done) ? JSON.parse(readFileSync(done, "utf8")) as { failed?: string; hermes: boolean; webAssembly: string; times: Record<string, number>; relay?: { answer: string[]; cancelled: string[] } } : { failed: "no result after 30 seconds; its log:\n" + readFileSync(join(temporary, "app.log"), "utf8").slice(-2000) } as never;
if (report.failed) {
  console.log(`FAILED: ${report.failed}`);
  failures++;
} else {
  console.log(`Hermes: ${report.hermes}. WebAssembly: ${report.webAssembly}.\n`);
  console.log("| File | Same as on the computer | As reviewed | Time in the app |\n| --- | --- | --- | --- |");
  for (const file of files) {
    const name = basename(file);
    const made = JSON.parse(readFileSync(join(documents, "out", `${name}.json`), "utf8")) as Book;
    const expected = JSON.parse(JSON.stringify(await openFile({ path: name, bytes: new Uint8Array(readFileSync(file)) }, mupdfEngine))) as Book;
    const same = isDeepStrictEqual(made, expected);
    let reviewed = "";
    if (name.endsWith(".pdf")) {
      const score = compare(readExpected(pathToFileURL(join(root, "packages/fidelity/expected", name.replace(".pdf", ".json")))).outline, outlineOf(made));
      reviewed = `${score.exact} of ${score.total}`;
      if (score.exact !== score.total) failures++;
    }
    if (!same) failures++;
    console.log(`| ${name} | ${same ? "yes" : "NO"} | ${reviewed} | ${report.times[name]} ms |`);
  }
  const calls = readFileSync(join(temporary, "relay/calls.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { prompt: string; pid: number });
  const hanging = calls.find((c) => c.prompt.startsWith("hang"))!;
  let alive = true;
  try { process.kill(hanging.pid, 0); } catch { alive = false; }
  console.log(`\nRelay: ${report.relay!.answer.join(", ")}. Cancelled after: ${report.relay!.cancelled.join(", ")}; its process is ${alive ? "STILL RUNNING" : "gone"}.`);
  if (alive || report.relay!.answer.at(-1) !== "done") failures++;
}
await relay.close();
rmSync(temporary, { recursive: true, force: true });
process.exitCode = failures ? 1 : 0;
