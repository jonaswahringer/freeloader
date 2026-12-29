import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importPdf, parseBook, resolveAnchor, validateBook, type Book } from "@freeloader/core";
import { random } from "../../core/test/random.ts";
import { mupdfEngine } from "../src/index.ts";

const pdf = (name: string) => new Uint8Array(readFileSync(new URL(`../../../TestPDFs/${name}`, import.meta.url)));
/** More for a longer search: `DAMAGED_PDFS=200 bun test packages/pdf-mupdf` */
const SEEDS = Number(process.env["DAMAGED_PDFS"] ?? 15);
const NAMES = ["01-tidewater-literary.pdf", "02-ferrite-runtime-technical.pdf", "03-thermal-drift-academic.pdf", "04-kitchen-sink-specimen.pdf"];

for (const name of NAMES) {
  test(`${name}, damaged at random, gives a valid book or an ImportError that says so`, { timeout: SEEDS * 1000 }, async () => {
    let refused = 0, read = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = random(seed * 7919);
      const whole = pdf(name);
      const damaged = seed % 3 === 0 ? whole.slice(0, r.int(whole.length)) : whole;
      if (seed % 3 > 0) for (let i = seed % 3 === 1 ? 20 : 400; i > 0; i--) damaged[r.int(damaged.length)] = r.int(256);
      try {
        assert.deepEqual(validateBook(await importPdf(damaged, mupdfEngine, { name: "a.pdf" })), [], `seed ${seed}`);
        read++;
      } catch (error) {
        assert.equal((error as Error).name, "ImportError", `seed ${seed}: ${(error as Error).stack}`);
        refused++;
      }
    }
    assert.ok(refused > 0 && read > 0, `${refused} refused, ${read} read`);
  });
}

test("a PDF from a v1 library keeps its book id and its places when it is imported again", async () => {
  const old = parseBook(JSON.parse(readFileSync(new URL("../../core/test/books/v1-kitchen-sink.json", import.meta.url), "utf8")));
  const book = await importPdf(pdf(old.source.name!), mupdfEngine, { name: old.source.name! });
  assert.equal(book.id, old.id);
  const ids = (b: Book) => b.chapters.flatMap((c) => c.sections.flatMap((s) => s.blocks));
  const lost = ids(old).filter((b) => !resolveAnchor(book, { blockId: b.id, offset: 0 }));
  assert.deepEqual(lost.map((b) => [b.kind, b.items.map((i) => i.text).join(" ")]), []);
});
