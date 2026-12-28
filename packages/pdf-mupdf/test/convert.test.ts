import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseBook } from "@freeloader/core";

const script = fileURLToPath(new URL("../src/convert.ts", import.meta.url));
const pdf = fileURLToPath(new URL("../../../TestPDFs/01-tidewater-literary.pdf", import.meta.url));

test("a PDF becomes a book file next to it, and one that can't be read doesn't stop the rest", () => {
  const out = mkdtempSync(join(tmpdir(), "convert-"));
  try {
    const broken = join(out, "broken.pdf");
    writeFileSync(broken, "not a pdf");
    const copy = join(out, "tidewater.pdf");
    copyFileSync(pdf, copy);
    const run = spawnSync(process.execPath, [script, broken, copy], { encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /broken\.pdf: /);
    const saved = join(out, "tidewater.json");
    assert.ok(run.stdout.includes(`Saved as ${saved}`), "the message names the whole path");
    assert.equal(parseBook(JSON.parse(readFileSync(saved, "utf8"))).source.format, "pdf");
  } finally {
    rmSync(out, { recursive: true });
  }
});
