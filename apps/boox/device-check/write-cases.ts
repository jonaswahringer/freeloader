import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { mupdfEngine } from "@freeloader/pdf-mupdf";
import { openFile } from "@freeloader/reader";

/** Records what the core makes of real files on the computer, for `hermes.tsx` to repeat on the device. */
const root = new URL("../../../", import.meta.url);
const HTML = `<!doctype html><title>Größe &amp; Maß</title><main><h1>Größe &amp; Maß</h1><p>Ein <b>fetter</b> <i>Satz</i>&nbsp;mit \u{1F4D6} und <a href="#n">Link</a>.</p>
<h2 id="n">Liste</h2><ul><li>eins<ul><li>zwei</li></ul></li></ul><table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table><pre><code>if (x) {\n  y();\n}</code></pre></main>`;

const files = [{ path: "page.html", text: HTML }];
for (const path of ["README.md", "docs/book-format-v1.md", "docs/system/redesign.md", "docs/system/findings.md", "docs/system/import-pipeline.md"]) {
  files.push({ path: basename(path), text: readFileSync(new URL(path, root), "utf8") });
}
const cases = await Promise.all([
  ...files.map(async ({ path, text }) => ({ path, bytes: Buffer.from(text) })),
  ...["01-tidewater-literary", "02-ferrite-runtime-technical", "03-thermal-drift-academic", "04-kitchen-sink-specimen"].map(async (name) => ({
    path: `${name}.pdf`, bytes: readFileSync(new URL(`TestPDFs/${name}.pdf`, root)),
  })),
].map(async (file) => {
  const { path, bytes } = await file;
  const book = JSON.stringify(await openFile({ path, bytes: new Uint8Array(bytes) }, mupdfEngine));
  return { path, base64: bytes.toString("base64"), expected: createHash("sha256").update(book).digest("hex") };
}));
writeFileSync(new URL("cases.json", import.meta.url), JSON.stringify(cases));
console.log(`${cases.length} cases`);
