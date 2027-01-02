import assert from "node:assert/strict";
import { test } from "node:test";
import { readNumber, sequences } from "../src/import/pdf/section-numbers.ts";

/** Titles as "look|text", with "text" for the look of running text. */
function levels(...titles: string[]): string[] {
  const items = titles.map((t) => {
    const [look, text] = t.split("|") as [string, string];
    return { text, look, number: readNumber(text)!, isCapitals: text === text.toUpperCase(), isDistinct: look !== "text", size: look === "big" ? 14 : 10 };
  });
  return sequences(items).map(({ item, level }) => `${level} ${item.text}`);
}

test("section numbers: reads the number in front of a title", () => {
  const read = (text: string) => { const n = readNumber(text); return n && [n.kind, ...n.parts]; };
  assert.deepEqual(read("2.1 Method"), ["decimal", 2, 1]);
  assert.deepEqual(read("IV. RESULTS"), ["roman", 4]);
  assert.deepEqual(read("Appendix B: Proofs"), ["letter", 2]);
  assert.deepEqual(read("A.2 Proofs"), ["letter", 1, 2]);
  for (const text of ["A theory of everything", "I think so", "Results", "1999 was warm"]) assert.equal(read(text), undefined);
});

test("section numbers: decimal numbers name their level", () => {
  assert.deepEqual(levels("big|1 Introduction", "big|2 Method", "bold|2.1 Data", "bold|2.1.1 Source", "big|3 Results"), [
    "1 1 Introduction", "1 2 Method", "2 2.1 Data", "3 2.1.1 Source", "1 3 Results",
  ]);
});

test("section numbers: letters are below roman numbers, also where C and I could be either", () => {
  assert.deepEqual(levels("caps|I. INTRODUCTION", "caps|II. METHOD", "bold|A. Data", "bold|B. Model", "bold|C. Fit", "caps|III. RESULTS", "bold|A. First"), [
    "1 I. INTRODUCTION", "1 II. METHOD", "2 A. Data", "2 B. Model", "2 C. Fit", "1 III. RESULTS", "2 A. First",
  ]);
});

test("section numbers: letters in the style of the sections are appendices", () => {
  assert.deepEqual(levels("big|1 Introduction", "big|2 Results", "big|A Proofs", "bold|A.1 Lemma", "big|B Tables"), [
    "1 1 Introduction", "1 2 Results", "1 A Proofs", "2 A.1 Lemma", "1 B Tables",
  ]);
});

test("section numbers: a list in the text is no section", () => {
  assert.deepEqual(levels("big|1 Introduction", "text|1. Take one", "text|2. Take two", "big|2 Results"), ["1 1 Introduction", "1 2 Results"]);
});

test("section numbers: the places where the authors work are counted before the sections, in smaller type", () => {
  assert.deepEqual(levels("text|1 School of Words", "text|2 School of Letters", "big|1 Introduction", "big|2 Method", "big|3 Results"), ["1 1 Introduction", "1 2 Method", "1 3 Results"]);
});

test("section numbers: I after H is a letter, and alone a roman number before a capital", () => {
  assert.deepEqual(levels("big|1. Introduction", "big|2. Method", ..."ABCDEFGHIJ".split("").map((l) => `big|${l}. Part`)).slice(-3), ["1 H. Part", "1 I. Part", "1 J. Part"]);
  assert.equal(readNumber("I INTRODUCTION")?.kind, "roman");
  assert.equal(readNumber("I have seen it"), undefined);
});

test("section numbers: the parts of a supplement are counted on their own, below its title or in the style of the sections", () => {
  const read = (text: string) => { const n = readNumber(text); return n && [n.kind, ...n.parts]; };
  assert.deepEqual(read("S.1 Model"), ["supplement", 1]);
  assert.deepEqual(read("S2.3 Data"), ["supplement", 2, 3]);
  assert.equal(read("s1 model"), undefined);
  assert.deepEqual(levels("big|1 Introduction", "big|2 Results", "bold|S.1 Model", "bold|S.2 Data"), ["1 1 Introduction", "1 2 Results", "2 S.1 Model", "2 S.2 Data"]);
  assert.deepEqual(levels("big|1 Introduction", "big|2 Results", "big|S1 Model", "bold|S1.1 Data", "big|S2 Fit"), [
    "1 1 Introduction", "1 2 Results", "1 S1 Model", "2 S1.1 Data", "1 S2 Fit",
  ]);
});

test("section numbers: a letter with a number is below the letter, wherever that stands", () => {
  assert.deepEqual(levels("big|I. Methods", "bold|A. Samples", "text|A.1. Collection", "text|A.2. Storage", "bold|B. Measures", "text|B.1. Tools", "big|II. Results"), [
    "1 I. Methods", "2 A. Samples", "3 A.1. Collection", "3 A.2. Storage", "2 B. Measures", "3 B.1. Tools", "1 II. Results",
  ]);
});
