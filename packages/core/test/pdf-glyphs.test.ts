import assert from "node:assert/strict";
import { test } from "node:test";
import { joinOverprints, restoreLetters } from "../src/import/pdf/glyphs.ts";
import { line } from "./helpers.ts";

const read = (...texts: string[]) => restoreLetters([texts.map((text, i) => line(text, 100 + i * 12))])[0]!.map((l) => l.runs[0]!.text);

test("letters of formulas that are written as Korean ones come back, and real Korean stays", () => {
  assert.deepEqual(read("O(\uD45B log \uD45B)", "\uD6FC + \uD455"), ["O(n log n)", "α + h"]);
  assert.deepEqual(read("\uD55C\uAD6D\uC5B4 \uD45B"), ["\uD55C\uAD6D\uC5B4 \uD45B"]);
});

test("the epsilon of a formula is no letter with a hook, which stays inside a word", () => {
  const textOf = (text: string) => joinOverprints(line(text, 100)).runs.map((r) => r.text).join("");
  assert.equal(textOf("x < ǫ"), "x < ϵ");
  assert.equal(textOf("nǫ́dą"), "nǫ́dą");
});
