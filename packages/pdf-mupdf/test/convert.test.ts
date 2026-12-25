import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseBook } from "@freeloader/core";

const script = fileURLToPath(new URL("../src/convert.ts", import.meta.url));
const pdf = fileURLToPath(new URL("../../../TestPDFs/01-tidewater-literary.pdf", import.meta.url));

test("a PDF becomes a book file, and one that can't be read doesn't stop the rest", () => {
  const out = mkdtempSync(join(tmpdir(), "convert-"));
  try {
    const broken = join(out, "broken.pdf");
    writeFileSync(broken, "not a pdf");
    const run = spawnSync(process.execPath, [script, broken, pdf, "--out", out], { encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /broken\.pdf: /);
    assert.equal(parseBook(JSON.parse(readFileSync(join(out, "01-tidewater-literary.json"), "utf8"))).source.format, "pdf");
  } finally {
    rmSync(out, { recursive: true });
  }
});
