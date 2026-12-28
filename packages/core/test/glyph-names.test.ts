import assert from "node:assert/strict";
import { test } from "node:test";
import { glyphNames } from "../src/index.ts";
import { random } from "./random.ts";

const bytes = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

/** What `eexec` in a Type 1 font undoes. */
function encrypted(text: string): number[] {
  let key = 55665;
  return bytes(`xxxx${text}`).map((plain) => {
    const byte = plain ^ (key >> 8);
    key = ((byte + key) * 52845 + 22719) & 0xffff;
    return byte;
  });
}

const type1 = (names: readonly string[]): Uint8Array =>
  Uint8Array.from([...bytes("%!PS-AdobeFont-1.0: CMEX10\ncurrentfile eexec\n"), ...encrypted(`/CharStrings ${names.length} dict dup begin\n${names.map((n) => `/${n} 4 RD /a 1 ND\n`).join("")}end\n`)]);

/** A list of byte strings as CFF has them, with offsets of one byte. */
function index(items: readonly (readonly number[])[]): number[] {
  if (items.length === 0) return [0, 0];
  const ends = items.map((_, i) => 1 + items.slice(0, i + 1).flat().length);
  return [0, items.length, 1, 1, ...ends, ...items.flat()];
}

const number = (n: number): number[] => [29, 0, 0, n >> 8, n & 255];

/** The names of a CFF font that brings its own. Those start behind the 391 every font has. */
function cff(names: readonly string[]): Uint8Array {
  const build = (charset: number, outlines: number) => [1, 0, 4, 1, ...index([bytes("Font")]), ...index([[...number(charset), 15, ...number(outlines), 17]]), ...index(names.map(bytes)), 0, 0];
  const start = build(0, 0).length;
  const ids = [0, ...names.flatMap((_, i) => [(391 + i) >> 8, (391 + i) & 255])];
  return Uint8Array.from([...build(start, start + ids.length), ...ids, ...index([".", ...names].map(() => [14]))]);
}

const NAMES = ["summationdisplay", "parenleftbigg", "alpha"];

test("a Type 1 font says what it calls its letters, with the box for missing ones first", () => {
  assert.deepEqual(glyphNames(type1([".notdef", ...NAMES])), [".notdef", ...NAMES]);
  assert.deepEqual(glyphNames(type1(["alpha", "beta", ".notdef"])), [".notdef", "beta", "alpha"]);
});

test("a CFF font says it too, also inside an OpenType file", () => {
  const font = cff(NAMES);
  assert.deepEqual(glyphNames(font), [".notdef", ...NAMES]);
  const table = [...bytes("OTTO"), 0, 1, 0, 0, 0, 0, 0, 0, ...bytes("CFF "), 0, 0, 0, 0, 0, 0, 0, 28, 0, 0, 0, font.length];
  assert.deepEqual(glyphNames(Uint8Array.from([...table, ...font])), [".notdef", ...NAMES]);
});

test("a file that is no font has no names", () => {
  for (const program of [new Uint8Array(), Uint8Array.from(bytes("hello")), Uint8Array.from([1, 0, 4, 1, 0, 0, 0, 0, 0, 0])]) assert.equal(glyphNames(program), undefined);
});

test("a damaged font never stops the import", () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const r = random(seed);
    const program = r.pick([type1([".notdef", ...NAMES]), cff(NAMES)]);
    for (let i = r.int(4); i >= 0; i--) program[r.int(program.length)] = r.int(256);
    const names = glyphNames(program.subarray(0, r.int(3) === 0 ? r.int(program.length) : program.length));
    assert.ok(names === undefined || names.every((name) => typeof name === "string"), String(seed));
  }
});
