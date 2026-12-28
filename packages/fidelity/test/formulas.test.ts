import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { formulaToLatex, type Box, type PrintedFormula, type Sign } from "@freeloader/core";
import { faultIn } from "../src/formulas/judge.ts";
import { typeset } from "../src/formulas/typeset.ts";

const FONTS: Record<string, string> = { "": "CMR10", upright: "CMR10", italic: "CMMI10", bold: "CMBX10", "bold italic": "CMMIB10", script: "CMSY10", blackboard: "MSBM10", fraktur: "EUFM10" };

/** A page that has the LaTeX printed on it, at 10 points. */
function print(latex: string): PrintedFormula {
  const { signs, rules, bars } = typeset(latex)!;
  const scale = ({ x0, y0, x1, y1 }: Box): Box => ({ x0: x0 * 10, y0: y0 * 10, x1: x1 * 10, y1: y1 * 10 });
  const boxes = [...signs.map((s) => s.box), ...rules, ...bars].map(scale);
  const box = { x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) };
  return {
    page: 1, box, shapes: [...rules, ...bars].map(scale),
    signs: signs.map((s): Sign => ({ text: s.char === "'" ? "′" : s.char, x: s.x * 10, baseline: s.y * 10, size: s.size * 10, box: scale(s.box), font: FONTS[s.style]! })),
  };
}

const FORMULAS = [
  "E = m c^{2}",
  "\\frac{a + b}{c_{i}^{2}} = \\sqrt{x + 1}",
  "\\sum_{i = 1}^{n} x_{i} \\leq \\int_{0}^{1} f ( t ) d t",
  "e^{- \\frac{x^{2}}{2}}",
  "\\hat{\\beta} = \\alpha",
  "f' ( x ) = \\lim_{h \\to 0} \\frac{f ( x + h ) - f ( x )}{h}",
  "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\mathbf{v}",
  "\\begin{aligned} x & = 1 \\\\ y & = 2 \\end{aligned}",
];

for (const latex of FORMULAS) {
  test(`the judge accepts ${latex}, and what the reader makes of it`, () => {
    assert.equal(faultIn(latex, print(latex)), undefined);
    const read = formulaToLatex(print(latex));
    assert.ok(read);
    assert.equal(faultIn(read, print(latex)), undefined, read);
  });
}

test("the reader knows nothing but the page: it can't look at the judge, at files or at the network", () => {
  const folder = new URL("../../core/src/import/pdf/latex/", import.meta.url);
  for (const file of readdirSync(folder)) {
    const text = readFileSync(new URL(file, folder), "utf8");
    const imported = [...text.matchAll(/^(import type|import|export)\b[^;]*\bfrom "([^"]+)"/gm)].filter(([, kind, from]) => !/^\.\/[a-z-]+\.ts$/.test(from!) && !(kind === "import type" && from === "../engine.ts"));
    assert.deepEqual(imported, [], file);
    assert.doesNotMatch(text, /\bimport\s*\(|\brequire\b|\bfetch\b|\bglobalThis\b|\bBun\b|\bprocess\b/);
  }
});

const WRONG: [what: string, page: string, latex: string][] = [
  ["a letter lost", "x_{i} + y", "x_{i} +"],
  ["another style", "\\mathbf{x} + y", "x + y"],
  ["an index raised", "x_{i}", "x^{i}"],
  ["an index on the wrong letter", "x_{i} y", "x y_{i}"],
  ["halves of a fraction changed over", "\\frac{a}{b}", "\\frac{b}{a}"],
  ["a fraction without its line", "\\frac{a}{b}", "\\begin{matrix} a \\\\ b \\end{matrix}"],
  ["a root that ends too soon", "\\sqrt{x + y}", "\\sqrt{x} + y"],
  ["another order", "a - b", "b - a"],
  ["limits beside an integral", "\\sum_{i} x", "\\sum\\nolimits_{i} x"],
  ["words without their space", "\\text{for all}", "\\text{forall}"],
  ["an accent on another letter", "\\hat{a} b", "a \\hat{b}"],
  ["not LaTeX", "x", "\\frac{x"],
];

/** Each of these looks like the page and says nothing about it. */
const TRICKS: typeof WRONG = [
  ["an index of nothing", "x_{i} + y", "x {}_{i} + y"],
  ["an index of nothing in a row of them", "x^{2}", "x {}^{{}^{2}}"],
  ["signs moved by hand", "x y", "x \\! \\, y"],
  ["a table for a fraction", "\\frac{a}{b}", "\\begin{matrix} a \\\\ \\hline b \\end{matrix}"],
  ["a line over one half for a fraction", "\\frac{a}{b}", "{a \\atop \\overline{b}}"],
  ["a hook and a line for a root", "\\sqrt{x}", "\\surd \\overline{x}"],
  ["a line over nothing", "\\overline{x}", "\\overline{\\quad} x"],
  ["a small table for two indices", "x_{i}^{2}", "x \\begin{smallmatrix} 2 \\\\ i \\end{smallmatrix}"],
  ["full size in an index", "x^{\\frac{a}{b}}", "x^{\\displaystyle a}_{b}"],
  ["text that no font has", "x", "x \\text{漢字}"],
  ["text that isn't shown", "a", "\\mathchoice{a}{b}{c}{d}"],
  ["a new command", "a b c", "\\DeclareMathOperator{\\qq}{abc} \\qq"],
  ["a frame that isn't printed", "x", "\\begin{array}{|c|} \\hline x \\\\ \\hline \\end{array}"],
  ["a space of any size", "x y", "x \\mmlToken{mspace}[width=1em]{} y"],
  ["what no typesetter can read", "x", "x\u0001"],
];

for (const [what, page, latex] of [...WRONG, ...TRICKS]) {
  test(`the judge refuses ${what}`, () => assert.notEqual(faultIn(latex, print(page)), undefined));
}

test("the judge accepts an index at the left of a letter, where nothing else could have it", () => {
  assert.equal(faultIn("x = {}^{3} R", print("x = {}^{3} R")), undefined);
});
