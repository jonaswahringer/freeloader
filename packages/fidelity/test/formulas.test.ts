import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { formulaToLatex, type Box, type PrintedFormula, type Sign } from "@freeloader/core";
import { faultIn, isProvenButForSmallIndices } from "../src/formulas/judge.ts";
import { cheapestPairing } from "../src/formulas/pairing.ts";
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
  "N_{p}^{L^{\\frac{1}{2}} h} \\to R",
  "\\hat{\\beta} = \\alpha",
  "f' ( x ) = \\lim_{h \\to 0} \\frac{f ( x + h ) - f ( x )}{h}",
  "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\mathbf{v}",
  "a \\in I_{\\mathbb{R}^{r_{1}}}",
  "\\left( \\frac{1 + a}{2} \\right) \\left( \\frac{1 - a}{2} \\right) = \\frac{\\frac{1 + a}{2} + 1}{\\frac{1 - a}{2} + 1}",
  "\\begin{aligned} x & = 1 \\\\ y & = 2 \\end{aligned}",
  "\\mathrm{Inv} ( \\mathrm{Pol} ( A ) )",
  "\\bigcup_{\\substack{\\tau \\subseteq \\sigma \\\\ \\tau \\ \\mathrm{finite}}} C",
  "e^{- \\frac{r_{H}^{2}}{4 \\theta}}",
  "\\begin{gathered} ( a )_{( m' - v_{m'} - w_{m'} )} + b \\\\ \\left( \\frac{\\frac{1}{2}}{x} \\right) + c + d + e + f \\end{gathered}",
  "q = \\begin{cases} 0 & x < 0 \\\\ x^{2} & x > 0 \\end{cases} ,",
  "\\begin{aligned} a & = \\textstyle \\int_{M} b \\\\ c & = d \\end{aligned}",
  "\\tilde{\\phi}^{[ \\widetilde{\\jmath} , j ]}",
  "x + \\tfrac{\\rho_{( \\tilde{\\omega}^{[ \\widetilde{\\jmath} , j ]} ) \\eta}^{2}}{\\gamma^{2} + 1}",
  "\\left[ \\left[ \\frac{a}{b} \\right]_{1 \\leq l \\leq k} \\right]_{k \\geq 1}",
  "( \\widetilde{b_{-} b_{+} b_{-}^{- 1}} )_{+} = \\widehat{x y}_{i}",
  "\\sup_{f_{1} , \\ldots , f_{n}} \\sum_{i = 1}^{n} f_{i}",
  "\\frac{x}{\\frac{f_{k}^{2} 1}{x}} + M_{\\frac{1}{2}}^{!}",
  "\\frac{\\sum\\limits_{i = 1}^{n} x_{i}}{n} = \\frac{x}{1 + \\sum\\limits_{i = 1}^{n} y}",
  "\\overline{\\bigcup_{i = 1}^{n} x} + \\prod_{\\frac{i}{n}} x",
  "x = \\sqrt{\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}} + 1",
  "\\| u \\|_{\\frac{i}{j}}^{\\frac{1}{2}} + \\int_{\\frac{1}{n}}^{\\frac{x}{y}} a",
  "\\underbrace{x + y + z}_{k} + \\underbrace{a + b + c}_{n}",
  "\\frac{\\displaystyle \\int_{0}^{1} x d x}{y} = \\int_{0}^{1} x + {\\textstyle \\int_{0}^{1}} x",
  "\\frac{a}{b} \\bigg|_{x} = \\frac{a}{c} \\bigg|_{y} + \\left| \\frac{a}{b} \\right|_{z}",
  "\\textstyle x = \\underset{g \\in V}{\\mathrm{argmin}} \\ \\frac{1}{2} f + \\underset{g}{\\mathrm{argmax}} \\ f",
  "\\binom{n}{k} = \\frac{\\displaystyle \\binom{n}{k}}{c} + {\\textstyle \\binom{n}{k}} + x^{\\binom{n}{k}}",
  "\\sqrt{\\tilde{p}^{[ j ]}} \\underset{\\widetilde{\\jmath} \\in \\widetilde{\\mathbb{P}}^{[ j ]}}{\\mathrm{diag}} ( x )",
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
  ["limits of a wide row beside their sum", "\\sum_{0 < i + j < 1 0} x", "\\sum\\nolimits_{0 < i + j < 1 0} x"],
  ["the limit of a sum given to the next one", "\\sum_{i} \\sum_{j} x", "\\sum \\sum_{i j} x"],
  ["the limit of a sum put under the letter after it", "\\sum_{i} x_{j}", "\\sum \\underset{i}{x_{j}}"],
  ["an index under the line of its letter", "\\overline{u}_{i}", "\\overline{u_{i}}"],
  ["an index of the smallest size taken for a factor", "e^{x^{2_{n}}}", "e^{x^{2 n}}"],
  ["a factor of the smallest size taken for an index", "e^{x^{2 n}}", "e^{x^{2^{n}}}"],
  ["indices of two rows changed over", "x \\begin{matrix} a_{a}^{b} \\\\ 2^{n} \\end{matrix}", "x \\begin{matrix} a_{n}^{b} \\\\ 2^{a} \\end{matrix}"],
  ["a bracket taken for an index", "O ( r_{1} )", "O_{(} r_{1} )"],
  ["an angle bracket taken for an index", "\\langle a \\rangle b", "\\langle a_{\\rangle} b"],
  ["a bracket drawn into the index before it", "O ( r_{1} ) x", "O ( r_{1 )} x"],
  ["a row for what stands beside a tall bracket", "\\left( \\begin{matrix} a \\\\ b \\\\ c \\end{matrix} \\right) ,", "\\begin{gathered} \\left( \\begin{matrix} a \\\\ b \\\\ c \\end{matrix} \\right) \\\\ , \\end{gathered}"],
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

/** The same page with some of its signs in the smallest type, each where it was. */
function inSmallestType(page: PrintedFormula, ...texts: string[]): PrintedFormula {
  const signs = page.signs.map((s) => {
    const by = texts.includes(s.text) ? 5 / s.size : 1;
    const middle = (s.box.x0 + s.box.x1) / 2;
    const scale = (value: number, from: number) => from + (value - from) * by;
    const box = { x0: scale(s.box.x0, middle), x1: scale(s.box.x1, middle), y0: scale(s.box.y0, s.baseline), y1: scale(s.box.y1, s.baseline) };
    return { ...s, x: scale(s.x, middle), size: s.size * by, box };
  });
  return { ...page, signs };
}

const SMALL: [latex: string, small: string[]][] = [
  ["H_{W} ( r )", ["W"]],
  ["x_{a b} + y_{c}", ["a", "b"]],
  ["\\sum_{i} x_{j}", ["i"]],
  ["x_{a}^{b c}", ["a"]],
];

for (const [latex, small] of SMALL) {
  test(`${latex} with an index in the smallest type is right but for its size, and the reader reads it`, () => {
    const page = inSmallestType(print(latex), ...small);
    assert.notEqual(faultIn(latex, page), undefined);
    assert.ok(isProvenButForSmallIndices(latex, page));
    assert.equal(formulaToLatex(page), latex);
  });
}

for (const latex of ["\\sum_{l = 1}^{k} {\\textstyle \\binom{k}{l}} x_{k - l}", "x = \\left\\lfloor \\substack{a \\\\ b} \\right\\rceil y"]) {
  test(`the reader reads ${latex} between brackets as low as TeX sets them`, () => {
    const page = print(latex);
    const signs = page.signs.map((s) => {
      const middle = (s.box.y0 + s.box.y1) / 2;
      return /[()⌊⌉]/.test(s.text) ? { ...s, box: { ...s.box, y0: middle - 6, y1: middle + 6 } } : s;
    });
    assert.equal(formulaToLatex({ ...page, signs }), latex);
  });
}

for (const latex of ["x_{a'} + x'_{a}", "{R^{a}}_{b c} = {{T_{b}}^{a}}_{c}", "H_{a b c}^{( \\sigma )} x_{i}^{2}", "x = \\int_{a}^{b} c", "Y_{l}^{m} + W_{i}^{1}", "X_{n} \\overset{d}{\\to} Y \\overset{\\mathrm{def}}{=} Z", "( 2 . 1 ) \\qquad \\begin{aligned} x & = a + b \\\\ & = \\frac{a}{b} \\end{aligned}"]) {
  test(`the reader keeps what stands one after the other or above each other in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

test("the real part from the symbol font of TeX is no letter", () => {
  const page = print("A z = x");
  const signs = page.signs.map((s) => (s.text === "A" ? { ...s, text: "ℜ", font: "CMSY10" } : s));
  assert.equal(formulaToLatex({ ...page, signs }), "\\Re z = x");
});

test("a letter from Unicode's mathematical alphabets is the plain letter in a face of its own", () => {
  const page = print("Q_{m i x} = \\lambda \\phi + \\varphi \\mathbb{R} \\mathbf{v}");
  const printed: Record<string, string> = { Q: "𝑄", m: "𝑚", i: "𝑖", x: "𝑥", λ: "𝜆", ϕ: "𝜙", φ: "𝜑", R: "ℝ", v: "𝐯" };
  const signs = page.signs.map((s) => ({ ...s, text: printed[s.text] ?? s.text, font: "NewCMMath-Regular" }));
  assert.equal(formulaToLatex({ ...page, signs }), "Q_{m i x} = \\lambda \\phi + \\varphi \\mathbb{R} \\mathbf{v}");
});

test("a sign that has a command in LaTeX is written with it", () => {
  const latex = "A^{\\intercal} \\rightsquigarrow b \\twoheadrightarrow c \\lhd d \\sqsubseteq e \\ltimes f \\boxtimes g";
  assert.equal(formulaToLatex(print(latex)), latex);
});

test("a bracket from a font of large signs hangs below its baseline, even when it is hardly taller than the type", () => {
  const latex = "y = f ( a ) + b";
  const page = print(latex);
  const signs = page.signs.map((s) => (/[()]/.test(s.text) ? { ...s, baseline: s.box.y0 } : s));
  assert.equal(formulaToLatex({ ...page, signs }), latex);
});

/** The same page with an accent as wide as TeX has it, over the same middle. */
function withAccents(page: PrintedFormula, text: string, width: number): PrintedFormula {
  const signs = page.signs.map((s) => {
    const middle = (s.box.x0 + s.box.x1) / 2;
    return s.text === text ? { ...s, box: { ...s.box, x0: middle - width / 2, x1: middle + width / 2 } } : s;
  });
  return { ...page, signs };
}

for (const latex of ["C_{\\widehat{i} \\widehat{j}} x", "{C_{\\widehat{i} \\widehat{j}}}^{\\widehat{k}} x"]) {
  test(`the reader keeps hats that are wider than their letters apart in ${latex}`, () => assert.equal(formulaToLatex(withAccents(print(latex), "^", 4.8)), latex));
}

test("a wide accent covers no more than it needs to, though a longer part of the line is centred under it too", () => {
  const latex = "O = \\widetilde{W x y} = O";
  assert.equal(formulaToLatex(withAccents(print(latex), "~", 14)), latex);
});

for (const latex of ["\\| \\widehat{\\psi_{G , m}^{j}} | B \\|", "\\widehat{x_{i , j}} = b", "\\widetilde{X_{n , k}} = b", "\\widetilde{S_{1 A}}"]) {
  test(`a wide accent covers a letter with all of its indices, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

test("a wide accent over one letter stays wide, and the height of a prime says whether it is under it too", () => {
  const latex = "\\widetilde{\\mathbf{P}} = \\widetilde{x}' + \\widetilde{m'}^{2} + \\tilde{x} + \\hat{x}";
  assert.equal(formulaToLatex(print(latex)), latex);
  assert.equal(formulaToLatex(withAccents(print("\\forall \\widetilde{\\jmath}' \\in A"), "~", 6)), "\\forall \\widetilde{\\jmath}' \\in A");
});

test("two rows between round brackets are a binomial when they are as far apart as its halves, and a matrix when not", () => {
  const page = print("\\binom{n}{k}");
  const closer = (by: number) => page.signs.map((s) => (s.text === "k" ? { ...s, baseline: s.baseline - by, box: { ...s.box, y0: s.box.y0 - by, y1: s.box.y1 - by } } : s));
  assert.equal(formulaToLatex(page), "\\binom{n}{k}");
  assert.equal(formulaToLatex({ ...page, signs: closer(1.6) }), "\\begin{pmatrix} n \\\\ k \\end{pmatrix}");
});

test("a wide limit can have only its indices right under the sum, and stand a little lower than MathJax sets it", () => {
  const latex = "\\sum_{\\alpha \\in \\Lambda_{\\omega , q , k - 1 , m , n}} x";
  const page = print(latex);
  const signs = page.signs.map((s) => (s.size < 8 ? { ...s, baseline: s.baseline + 1.5, box: { ...s.box, y0: s.box.y0 + 1.5, y1: s.box.y1 + 1.5 } } : s));
  assert.equal(formulaToLatex({ ...page, signs }), latex);
});

test("brackets lower than what stands between them say their size", () => {
  const latex = "E \\big[ \\prod_{j = 1}^{n} x_{j} \\big] = \\left[ \\frac{a}{b} \\right]";
  assert.equal(formulaToLatex(print(latex)), latex);
});

test("two brackets hold both rows also where these are close, as in the binomials of Word", () => {
  const latex = "\\begin{pmatrix} m + n \\\\ n \\end{pmatrix} x";
  const page = print(latex);
  const [open] = page.signs.filter((s) => s.text === "(");
  const middle = (open!.box.y0 + open!.box.y1) / 2;
  const squeeze = (y: number, to: number) => middle + (y - middle) * to;
  const signs = page.signs.map((s) => {
    const isBracket = /[()]/.test(s.text);
    const height = isBracket ? 16.5 / (s.box.y1 - s.box.y0) : 1;
    const down = isBracket || s.text === "x" ? 0 : (s.baseline < middle ? 1.7 : -1.7);
    return { ...s, baseline: s.baseline + down, box: { ...s.box, y0: isBracket ? squeeze(s.box.y0, height) : s.box.y0 + down, y1: isBracket ? squeeze(s.box.y1, height) : s.box.y1 + down } };
  });
  assert.equal(formulaToLatex({ ...page, signs }), latex);
});

test("two small full stops on top of each other are the colon of a hand-made :=", () => {
  const page = print("a : = b");
  const signs = page.signs.flatMap((s): Sign[] => (s.text !== ":" ? [s] : [-1.3, -3.5].map((up) => ({ ...s, text: ".", size: 7.5, baseline: up, box: { ...s.box, y0: up - 0.8, y1: up } }))));
  assert.equal(formulaToLatex({ ...page, signs }), "a : = b");
});

for (const latex of [
  "H \\left[ \\frac{x}{t} \\Bigg| \\begin{gathered} ( a , 1 ) , ( b , 2 ) \\\\ ( 0 , 1 ) , ( c , 2 ) \\end{gathered} \\right] .",
  "\\begin{aligned} x & = 1 , \\\\ y + z & = 2 , \\end{aligned} \\qquad \\Bigg\\}",
  "A = \\left\\{ \\frac{x}{y} \\Bigg| x > 0 \\right\\}",
  "\\begin{cases} x = 1 , \\\\ A = \\left\\{ \\frac{x}{y} \\Bigg| \\quad x > 0 \\right\\} \\end{cases}",
]) {
  test(`rows can stand beside one tall sign, and a bar between two brackets opens nothing, in ${latex}`, () => {
    // MathJax draws a bar a step lower than TeX.
    assert.equal(formulaToLatex(print(latex)), latex.replace("\\Bigg|", "\\bigg|"));
  });
}

test("no arrow and no comma is raised to a power, so the number belongs to the next sign", () => {
  assert.equal(formulaToLatex(print("\\mathrm{Po} \\to^{210} \\mathrm{Pb} + 1")), "\\mathrm{Po} \\to {}^{210} \\mathrm{Pb} + 1");
  assert.equal(formulaToLatex(print("N ,^{( 3 )} R = < x >^{2} y")), "N , {}^{( 3 )} R = < x >^{2} y");
});

test("a line over a letter in a lower row makes no fraction with the row above", () => {
  for (const latex of ["x = \\begin{cases} x & y \\\\ \\overline{n_{i}} \\cdot x & z \\end{cases}", "x = \\begin{cases} x & y \\\\ \\overline{L} & z \\end{cases}", "\\frac{\\mu}{n_{i}} + \\frac{x}{L}"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("a limit at the middle of arg max stands under both words, and one at the middle of max only under that", () => {
  for (const latex of ["0 = \\operatorname*{arg\\,max}_{- z_{t} \\leq d \\leq y_{t} / 2} E", "0 = \\arg \\min_{- z_{t} \\leq d \\leq y_{t} / 2} E", "\\operatorname*{arg\\,min}_{x} f + \\arg z"]) assert.equal(formulaToLatex(print(latex)), latex);
});

/** TeX draws a brace that lies as four tips with lines between them. */
function withTips(page: PrintedFormula): PrintedFormula {
  const lines: Box[] = [];
  const signs = page.signs.flatMap((s) => {
    if (s.text !== "⏟") return [s];
    const { x0, x1, y0 } = s.box;
    const middle = (x0 + x1) / 2;
    lines.push({ x0: x0 + 4.8, x1: middle - 4.8, y0: y0 + 2.1, y1: y0 + 3.3 }, { x0: middle + 4.8, x1: x1 - 4.8, y0: y0 + 2.1, y1: y0 + 3.3 });
    return ([["⏟", x0, 0], ["⏞", middle - 4.8, 2.1], ["⏞", middle, 2.1], ["⏟", x1 - 4.8, 0]] as const).map(([text, x, down]) => ({ ...s, text, font: "CMEX10", box: { x0: x, x1: x + 4.8, y0: y0 + down, y1: y0 + down + 3.3 } }));
  });
  return { ...page, signs, shapes: [...page.shapes, ...lines] };
}

test("two braces side by side are two, and their labels can have a sign on top of another", () => {
  const latex = "\\underbrace{a + b + c}_{\\overset{\\triangle}{=} B_{1}} u + \\underbrace{x + y + z}_{k} v";
  assert.equal(formulaToLatex(print(latex)), latex);
  assert.equal(formulaToLatex(withTips(print(latex))), latex);
});

test("a label over a long arrow can be a little off its middle", () => {
  const page = print("x \\overset{a b}{\\longrightarrow} y");
  const signs = page.signs.map((s) => (s.size < 8 ? { ...s, box: { ...s.box, x0: s.box.x0 + 0.8, x1: s.box.x1 + 0.8 } } : s));
  assert.equal(formulaToLatex({ ...page, signs }), "x \\overset{a b}{\\longrightarrow} y");
});

/** The same page as Word and MathType print it: signs from the Symbol font under its private codes, and brackets, sums and roots from larger type. */
function fromWord(page: PrintedFormula): PrintedFormula {
  const codes: Record<string, number> = { "(": 0x28, ")": 0x29, "=": 0x3d, "+": 0x2b, "-": 0x2d, α: 0x61, "∈": 0xce, "∞": 0xa5, "∑": 0xe5, "√": 0xd6, "∫": 0xf2, ϕ: 0x66, φ: 0x6a };
  const signs = page.signs.map((s) => {
    const code = codes[s.text];
    return code === undefined ? { ...s, font: s.font === "CMMI10" ? "TimesNewRomanPS-ItalicMT" : "TimesNewRomanPSMT" } : { ...s, text: String.fromCodePoint(0xf000 + code), font: "SymbolMT", size: /[()∑√∫]/.test(s.text) ? 1.5 * s.size : s.size };
  });
  return { ...page, signs };
}

for (const latex of ["\\alpha_{i} = \\sum_{i = 1}^{\\infty} ( x_{i} + 1 ) - \\frac{\\sqrt{x}}{2}", "\\left( \\frac{a}{b} \\right)^{2} \\int_{0}^{1} f ( t ) d t", "\\phi ( x ) = \\varphi + 1"]) {
  test(`the reader knows the Symbol font of Word, and that its large signs come from larger type, in ${latex}`, () => assert.equal(formulaToLatex(fromWord(print(latex))), latex));
}

test("private codes of a font with pictures stay unknown", () => {
  const page = print("a = b");
  assert.equal(formulaToLatex({ ...page, signs: page.signs.map((s) => (s.text === "=" ? { ...s, text: "\uf03d", font: "Wingdings" } : s)) }), undefined);
});

test("a limit over a sum can have an exponent, which is further away than it", () => {
  const latex = "T = \\bigcup_{j = 1}^{2^{n + k + 1}} ( b + U )";
  const page = print(latex);
  // TeX can leave 1.5 points more over a sum than MathJax.
  const signs = page.signs.map((s) => (s.baseline < -5 ? { ...s, baseline: s.baseline - 1.5, box: { ...s.box, y0: s.box.y0 - 1.5, y1: s.box.y1 - 1.5 } } : s));
  assert.equal(formulaToLatex({ ...page, box: { ...page.box, y0: page.box.y0 - 1.5 }, signs }), latex);
});

test("integrals side by side each keep all of their own limits", () => {
  const latex = "\\int\\limits_{x \\in A} \\int\\limits_{y \\in B} d x";
  assert.equal(formulaToLatex(print(latex)), latex);
});

test("a limit can end with a word that reaches out from under its sum", () => {
  assert.equal(formulaToLatex(print("\\tau = \\sum_{i , j , k \\ \\mathrm{distinct}} x_{i}")), "\\tau = \\sum_{i , j , k \\ \\mathrm{distinct}} x_{i}");
});

test("a limit that starts right behind the index of an integral keeps its first letter", () => {
  assert.equal(formulaToLatex(print("\\int_{i} \\sup_{x \\in K} W")), "\\int_{i} \\sup_{x \\in K} W");
});

for (const latex of ["x^{2} \\tfrac{a}{b} c", "K_{\\theta}^{- 1} \\tfrac{\\partial K}{\\partial \\theta} z_{i}", "x_{\\overline{b}}^{2 a}"]) {
  test(`an index before a small fraction is no part of it, but the one over a covered index stays, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["\\limsup_{n \\to \\infty} a_{n}", "\\liminf_{n \\to \\infty} \\frac{1}{n} \\sum_{i = 1}^{n} a_{i}", "\\lim_{n \\to \\infty} \\sup_{x \\in K} f", "\\lim_{n} \\sup_{x} f"]) {
  test(`a limit under the middle of both words belongs to both, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["x^{\\frac{2 - \\frac{4}{c}}{2}}", "x_{\\frac{a + \\frac{b}{c}}{2}}", "x_{a_{i} \\frac{1}{2}}", "x \\tfrac{1}{\\tfrac{1}{b} + 1}", "a_{\\tfrac{1}{b} + 1}"]) {
  test(`a fraction stands beside the signs of its line, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["\\underset{i}{\\Pi} e", "\\overset{1}{\\Omega} + a", "\\underset{J}{g} x"]) {
  test(`one letter right under or over another is no index, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["\\begin{cases} a & \\frac{3}{2 \\pi} \\\\ b & \\frac{1}{2} \\end{cases}", "\\begin{cases} \\frac{x}{n ( n + 1 )} & a \\\\ \\frac{x}{\\pi} & b \\end{cases}"]) {
  test(`a short fraction right under a wider one is read by itself, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["x_{L^{p'}}", "x_{{L^{p}}'}", "x_{a^{b + c'}}", "M_{m^{( a , b ) , m'}}"]) {
  test(`a prime in the smallest type stands at its own letter, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

test("a brace covers no bracket or comma beside it", () => {
  const latex = "[ \\overbrace{2 , \\ldots , 2}^{a} , \\overbrace{1 , \\ldots , 1}^{n + 2 r - a} ]";
  assert.equal(formulaToLatex(print(latex)), latex);
});

for (const latex of ["\\dot{\\overline{C}} x", "\\hat{\\overline{x}}_{i}", "\\overline{\\hat{x}} y"]) {
  test(`an accent and a line over the same letter both stay, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["\\begin{cases} a & \\mathrm{if} \\quad x > 0 , \\\\ 0 & \\mathrm{if} \\quad x \\leq 0 . \\end{cases}", "\\begin{cases} x = y \\\\ x = \\big| f^{i} \\big| \\leq x \\end{cases}"]) {
  test(`a list of cases has one column for its conditions, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["\\inf_{Q \\in M_{0}} c", "\\log \\inf_{\\nu \\in \\mathcal{M}_{1} ( H )} P"]) {
  test(`a limit keeps its first letter when it is a little off the middle, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["\\underbrace{\\sum_{j \\in J} C ( \\theta_{j} )}_{k}", "\\underbrace{\\prod_{j = 1}^{n} C + D}_{k}", "\\underbrace{\\sum_{m = 1}^{M} \\mathbf{G}_{m}}_{k}", "\\overbrace{\\sum_{j = 1}^{n} C + D}^{k}"]) {
  test(`a brace covers the letters beside a sum with limits too, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

for (const latex of ["\\overbrace{\\underbrace{s + 1 + 1}_{n}}^{k}", "\\underbrace{\\overbrace{a + b}^{k} + \\overbrace{c + d}^{m}}_{n}"]) {
  test(`each of the braces in another one keeps its own label, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

const BEHIND_CASES = [
  "\\begin{cases} a = b + c \\\\ d = b \\end{cases} \\quad \\Leftrightarrow \\quad \\begin{cases} b = d \\\\ c = a - d \\end{cases}",
  "\\begin{cases} a = b \\\\ d = b \\\\ e = f \\end{cases} \\quad \\Rightarrow \\quad a = d",
  "\\begin{cases} a = b \\\\ d = b \\Rightarrow c \\\\ e = f \\end{cases}",
];

for (const latex of BEHIND_CASES) {
  test(`what stands at the middle behind a list of cases is no part of it, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

test("a fraction that starts a row of cases is no index of the row above", () => {
  const latex = "a = \\begin{cases} 1 & x > 0 \\\\ \\frac{1}{2} & x < 0 \\end{cases}";
  assert.equal(formulaToLatex(print(latex)), latex);
});

for (const latex of ["e^{- \\tfrac{x^{2}}{4 a}} + 1", "\\left( \\frac{a}{k} \\right)^{\\tfrac{1}{2}} x", "a_{\\tfrac{1}{2}} \\tfrac{1}{2} x", "e^{\\frac{1}{2} x} b"]) {
  test(`the halves of a fraction in an index can be as large as the index, in ${latex}`, () => assert.equal(formulaToLatex(print(latex)), latex));
}

const WORD: [what: string, page: PrintedFormula, right: string, wrong: string][] = [
  ["an italic letter of a font that says nothing about it", withFonts(print("T = 1"), { T: ["𝑇", "CambriaMath"] }), "T = 1", "\\mathrm{T} = 1"],
  ["a bold one", withFonts(print("\\boldsymbol{T} = 1"), { T: ["𝑻", "CambriaMath,Bold"] }), "\\boldsymbol{T} = 1", "\\mathbf{T} = 1"],
  ["brackets and sums from larger type", fromWord(print("\\sum_{i = 1}^{n} ( x_{i} + 1 )")), "\\sum_{i = 1}^{n} ( x_{i} + 1 )", "\\sum_{i = 1}^{n} ( x i + 1 )"],
  ["a sum alone, with nothing but its limits to say how large the type is", print("\\sum_{i = 1}^{n}"), "\\sum_{i = 1}^{n}", "\\begin{gathered} n \\\\ \\sum \\\\ i = 1 \\end{gathered}"],
  ["a bracket with two indices and no letter", print("]_{0}^{1}"), "]_{0}^{1}", "\\begin{gathered} 1 \\\\ ] \\\\ 0 \\end{gathered}"],
  ["the straight phi of the Symbol font, by its code", fromWord(print("\\phi = 1")), "\\phi = 1", "\\varphi = 1"],
  ["and by its name in Adobe's table", withFonts(print("\\phi = 1"), { ϕ: ["φ", "Symbol"] }), "\\phi = 1", "\\varphi = 1"],
  ["a root whose line is a sign", withRootLine(print("\\sqrt{x} + 1")), "\\sqrt{x} + 1", "\\overline{x} + 1"],
  ["a prime that its font has raised", withRaisedPrimes(print("f' + 1")), "f' + 1", "f \\prime + 1"],
];

for (const [what, page, right, wrong] of WORD) {
  test(`the judge knows ${what}`, () => {
    assert.equal(faultIn(right, page), undefined);
    assert.notEqual(faultIn(wrong, page), undefined);
  });
}

test("the reader knows the prime that its font has raised, and the two forms of phi by their names", () => {
  assert.equal(formulaToLatex(withRaisedPrimes(print("f' + 1"))), "f' + 1");
  assert.equal(formulaToLatex(withFonts(print("\\phi = 1"), { ϕ: ["φ", "Symbol"] })), "\\phi = 1");
});

test("a bold Delta that has the code of the sign for a difference stays bold", () => {
  assert.equal(formulaToLatex(withFonts(print("\\Delta = 1"), { Δ: ["∆", "CMBX10"] })), "\\boldsymbol{\\Delta} = 1");
});

test("the signs of the AMS fonts are read by the names they have there, which stand for others elsewhere", () => {
  const read = (name: string, text: string, font: string) => {
    const page = print("a = b");
    return formulaToLatex({ ...page, signs: page.signs.map((s) => (s.text === "=" ? { ...s, name, text, font } : s)) });
  };
  assert.equal(read("muchless", "≪", "MSAM10"), "a \\lll b");
  assert.equal(read("dblarrowright", "⇒", "MSAM10"), "a \\rightrightarrows b");
  assert.equal(read("triangleright", "⊲", "MSAM10"), "a \\vartriangleright b");
  assert.equal(read("followsorequal", "≿", "MSAM10"), "a \\succsim b");
  assert.equal(read("followsorequal", "≿", "MSBM10"), "a \\succapprox b");
  assert.equal(read("notlessorslnteql", "\uFFFD", "MSBM10"), "a \\nleqslant b");
  assert.equal(read("precedeornoteqvlnt", "⋨", "MSBM10"), "a \\precnsim b");
});

/** The same page with some signs from other fonts. */
function withFonts(page: PrintedFormula, others: Record<string, [text: string, font: string]>): PrintedFormula {
  return { ...page, signs: page.signs.map((s) => (others[s.text] ? { ...s, text: others[s.text]![0], font: others[s.text]![1] } : s)) };
}

/** The Symbol font has the line of a root as a sign. */
function withRootLine(page: PrintedFormula): PrintedFormula {
  const line = page.shapes[0]!;
  return { ...page, shapes: [], signs: [...page.signs, { text: "\uf060", font: "SymbolMT", x: line.x0, baseline: line.y1 + 8, size: 10, box: line }] };
}

/** A prime of a text font is as large as the letters and stands on their line, with its ink far above it. */
function withRaisedPrimes(page: PrintedFormula): PrintedFormula {
  return { ...page, signs: page.signs.map((s) => (s.text === "′" ? { ...s, font: "TimesNewRomanPSMT", size: 10, baseline: 0 } : s)) };
}

/** Two rows on one page, the second as many points below the first. */
function printRows(first: string, second: string, below: number): PrintedFormula {
  const [a, b] = [print(first), print(second)];
  const down = (box: Box): Box => ({ ...box, y0: box.y0 + below, y1: box.y1 + below });
  const signs = b.signs.map((s) => ({ ...s, baseline: s.baseline + below, box: down(s.box) }));
  return { page: 1, box: { ...a.box, y1: b.box.y1 + below }, signs: [...a.signs, ...signs], shapes: [...a.shapes, ...b.shapes.map(down)] };
}

const CLOSE_ROWS: [what: string, first: string, second: string, below: number][] = [
  ["the limit of a sum in the next row", "x = \\sum_{l = 1}^{k} a", "x = \\sum_{l = 0}^{k - 1} b", 29],
  ["the index of a letter in the next row", "x = \\sum_{l \\in P} a", "x = c^{[ j ]} b", 22],
];

for (const [what, first, second, below] of CLOSE_ROWS) {
  test(`a sum leaves ${what} alone`, () => {
    const read = formulaToLatex(printRows(first, second, below));
    assert.equal(read?.replaceAll("& ", ""), `\\begin{aligned} ${first} \\\\ ${second} \\end{aligned}`);
  });
}

test("an exponent that goes on after a sum stays in its row, also right over a letter of the next one", () => {
  const [first, second] = ["e^{- 4 \\sum_{i j k l = 1} \\: J - 2 \\sum_{i j k l = 1} \\: K}", "a = b + c + d + e + f + g + h"];
  assert.equal(formulaToLatex(printRows(first, second, 12)), `\\begin{gathered} ${first.replaceAll("\\: ", "")} \\\\ ${second} \\end{gathered}`);
});

test("in the smallest type, an index of an index stands far off its line and makes no row of its own", () => {
  for (const latex of ["E_{\\rho_{\\phi , \\Lambda_{3} , \\omega_{\\Lambda_{3}^{c}}}}", "e^{x_{( \\omega_{1}^{( 1 )} = \\omega_{2}^{( 1 )} )}}", "m^{x^{\\sum_{1}^{s} f_{e i} + \\sum_{1}^{r} f_{p i}}}"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("an exponent that stands higher than the prime before it belongs to the letter with its prime", () => {
  for (const latex of ["{w'}^{2} + w^{\\prime 2}", "\\frac{{\\overline{w}'}^{2}}{w}", "{n'}_{+}^{- 1} b", "{A_{i}^{+}}'"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("a raised name in the smallest type is raised at the letter, not at the index under it", () => {
  const page = inSmallestType(print("L_{c_{g} = 1}^{\\mathrm{b} H} = P"), "b", "H");
  // The paper this comes from raises it a little less.
  const signs = page.signs.map((s) => (s.text === "b" || s.text === "H" ? { ...s, baseline: s.baseline + 0.8, box: { ...s.box, y0: s.box.y0 + 0.8, y1: s.box.y1 + 0.8 } } : s));
  assert.equal(formulaToLatex({ ...page, signs }), "L_{c_{g} = 1}^{\\mathrm{b} H} = P");
});

const HALF_CLOSE_TO_ROW: [first: string, second: string, below: number][] = [
  ["a + \\tfrac{x + y + z + w}{c}", "a + ( x )^{2 k} b", 13],
  ["\\tfrac{x + y + z + w}{c}", "a x_{i}^{2 k} b", 14],
  ["\\frac{x + y + z + w}{c}", "\\sum_{i = 1}^{2 k} b + c", 24],
];

for (const [first, second, below] of HALF_CLOSE_TO_ROW) {
  test(`a fraction takes nothing of ${second} in the next row, as its halves stand at the middle`, () => {
    assert.equal(formulaToLatex(printRows(first, second, below)), `\\begin{gathered} ${first} \\\\ ${second} \\end{gathered}`);
  });
}

const NOT_ONLY_SMALL: [what: string, page: PrintedFormula, latex: string][] = [
  ["what is proven as it is", print("x_{a}"), "x_{a}"],
  ["an index that is small in part", inSmallestType(print("x_{a b}"), "b"), "x_{a b}"],
  ["an index of an index put on its line", print("x_{a_{b}}"), "x_{a b}"],
  ["an index of an index put beside it", print("x_{a_{b}}"), "{x_{a}}_{b}"],
  ["a small index made an index of an index", inSmallestType(print("x_{a b}"), "a", "b"), "x_{a_{b}}"],
  ["a small index raised", inSmallestType(print("x_{a}"), "a"), "x^{a}"],
  ["a small index on the wrong letter", inSmallestType(print("x_{a} y"), "a"), "x y_{a}"],
  ["a small letter that is no index", inSmallestType(print("x a"), "a"), "x a"],
  ["an index of an index put before the next letter", print("x_{a_{b}} y"), "x_{a} {{}_{b} y}"],
  ["an index of an index put before the next cell", print("\\begin{aligned} x_{a_{b}} & = y \\\\ z & = w \\end{aligned}"), "\\begin{aligned} x_{a} & {}_{b} = y \\\\ z & = w \\end{aligned}"],
  ["an index of a sign in an index put behind it", print("x_{+_{a}} y"), "x_{+} {}_{a} y"],
  ["an index of an index put beside a wide accent", print("\\widehat{x_{a_{b}}}"), "\\widehat{x_{a}}_{b}"],
  ["a line in an index put on the line of the letter", print("x_{a |_{b}}"), "x_{a} |_{b}"],
  ["an index of a line in an index put beside it", print("x_{|_{b}} y"), "x_{| b} y"],
  ["an index of dots in an index put beside them", print("x_{\\ldots_{b}}"), "x_{\\ldots b}"],
  ["an index at the left in an index taken for the first of two", print("n_{{}^{3} H}"), "{n_{3}}_{H}"],
  ["two small indices of a letter taken for an index of an index", inSmallestType(print("{x^{a}}_{b}"), "a", "b"), "x^{a_{b}}"],
];

for (const [what, page, latex] of NOT_ONLY_SMALL) {
  test(`only the size of an index can be another one, not ${what}`, () => assert.equal(isProvenButForSmallIndices(latex, page), false));
}

test("the rows of a matrix can be closer together on the page than in the typeset one", () => {
  const latex = "E = \\begin{pmatrix} E_{x}^{1} & E_{y}^{1} \\\\ E_{x}^{2} & E_{y}^{2} \\end{pmatrix}";
  const page = print(latex);
  const [upper, middle] = [Math.min(...page.signs.filter((s) => s.text === "E").map((s) => s.baseline)), page.signs[0]!.baseline];
  const closer = (y: number) => (y < middle - 1 ? 2.1 : y > middle + 1 ? -2.1 : 0);
  assert.ok(middle - upper > 5);
  const rowOf = (s: Sign) => (s.x < 25 ? 0 : closer((s.box.y0 + s.box.y1) / 2));
  const signs = page.signs.map((s) => ({ ...s, baseline: s.baseline + rowOf(s), box: { ...s.box, y0: s.box.y0 + rowOf(s), y1: s.box.y1 + rowOf(s) } }));
  assert.equal(faultIn(latex, { ...page, signs }), undefined);
});

test("the judge refuses a row for a comma that hangs out below a tall bracket", () => {
  const matrix = "\\left( \\begin{matrix} a \\\\ b \\end{matrix} \\right)";
  const page = print(`${matrix} ,`);
  const bottom = Math.max(...page.signs.filter((s) => s.text === ")").map((s) => s.box.y1));
  const signs = page.signs.map((s) => {
    const down = s.text === "," ? bottom - (s.box.y0 + s.box.y1) / 2 - 0.5 : 0;
    return { ...s, baseline: s.baseline + down, box: { ...s.box, y0: s.box.y0 + down, y1: s.box.y1 + down } };
  });
  assert.match(faultIn(`\\begin{gathered} ${matrix} \\\\ , \\end{gathered}`, { ...page, signs }) ?? "", /a row beside another/);
});

test("a typeset overline is as long as what it covers", () => {
  const { rules: [line], signs } = typeset("\\overline{a b c d e f}")!;
  assert.ok(Math.abs(line!.x0 - Math.min(...signs.map((s) => s.box.x0))) < 0.06 && Math.abs(line!.x1 - Math.max(...signs.map((s) => s.box.x1))) < 0.06);
});

/** Sets one sign of a page right over another one. */
function setOver(page: PrintedFormula, text: string, over: string, [y0, y1]: readonly [number, number]): PrintedFormula {
  const base = page.signs.find((s) => s.text === over)!;
  const middle = (base.box.x0 + base.box.x1) / 2;
  const box = { x0: middle - 2, x1: middle + 2, y0: base.box.y0 + y0, y1: base.box.y0 + y1 };
  return { ...page, signs: [...page.signs, { ...base, text, font: "CMR10", box, x: box.x0, baseline: box.y1 }] };
}

test("the judge refuses a line over a letter that only touches its end", () => {
  const page = print("\\overline{u_{i}} v_{i}");
  const [line, v] = [page.shapes[0]!, page.signs.find((s) => s.text === "v")!];
  const shapes = [{ ...line, x1: v.box.x0 }];
  assert.equal(faultIn("\\overline{u_{i}} v_{i}", { ...page, shapes }), undefined);
  assert.notEqual(faultIn("\\overline{u_{i} v}_{i}", { ...page, shapes }), undefined);
});

test("the judge refuses a lowered index for a raised one, however little they are apart", () => {
  const page = print("a + b + \\pi^{- 3 / 2} c");
  const small = Math.min(...page.signs.map((s) => s.size));
  const signs = page.signs.map((s) => (s.size > small ? s : { ...s, baseline: s.baseline + 1, box: { ...s.box, y0: s.box.y0 + 1, y1: s.box.y1 + 1 } }));
  assert.equal(faultIn("a + b + \\pi^{- 3 / 2} c", { ...page, signs }), undefined);
  assert.notEqual(faultIn("a + b + \\pi_{- 3 / 2} c", { ...page, signs }), undefined);
});

test("signs that a paper built from two others are one", () => {
  const h = setOver(print("E = h \\nu"), "¯", "h", [1, 1.4]);
  assert.equal(faultIn("E = \\hbar \\nu", h), undefined);
  assert.notEqual(faultIn("E = h \\nu", h), undefined);
  assert.notEqual(faultIn("E = \\bar{h} \\nu", h), undefined);
  assert.equal(faultIn("E = \\bar{h} \\nu", print("E = \\bar{h} \\nu")), undefined);
  assert.equal(formulaToLatex(h), "E = \\hbar \\nu");
  const tilde = print("a \\sim b");
  const lowered = { ...tilde, signs: tilde.signs.map((s) => (s.text === "∼" ? { ...s, baseline: s.baseline + 2, box: { ...s.box, y0: s.box.y0 + 2, y1: s.box.y1 + 2 } } : s)) };
  const larger = setOver(lowered, ">", "∼", [-6, -0.5]);
  assert.equal(faultIn("a \\gtrsim b", larger), undefined);
  assert.notEqual(faultIn("a \\lesssim b", larger), undefined);
  assert.equal(formulaToLatex(larger), "a \\gtrsim b");
});

test("the reader gives nothing when a line is left over", () => {
  const page = print("a = b");
  assert.equal(formulaToLatex({ ...page, shapes: [{ x0: 60, y0: 0, x1: 90, y1: 0.4 }] }), undefined);
});

test("the reader gives nothing when a sign has no size, as nobody can see it", () => {
  const page = print("a = b");
  for (const signs of [page.signs.map((s) => ({ ...s, size: 0 })), page.signs.map((s, i) => (i === 0 ? { ...s, size: 0 } : s))]) assert.equal(formulaToLatex({ ...page, signs }), undefined);
});

test("equal things are paired in the cheapest way there is", () => {
  const orders = (list: readonly number[]): number[][] => (list.length === 0 ? [[]] : list.flatMap((x) => orders(list.filter((y) => y !== x)).map((rest) => [x, ...rest])));
  for (let seed = 1; seed <= 60; seed++) {
    const count = (seed % 5) + 1;
    const costs = Array.from({ length: count }, (_, i) => Array.from({ length: count }, (_, j) => (seed * (i + 3) * (j + 7) * 7919) % 23));
    const total = (columns: readonly number[]) => columns.reduce((sum, column, row) => sum + costs[row]![column]!, 0);
    const pairing = cheapestPairing(count, (i, j) => costs[i]![j]!);
    assert.equal(new Set(pairing).size, count);
    assert.equal(total(pairing), Math.min(...orders(costs.map((_, i) => i)).map(total)));
  }
});

test("the judge accepts an index at the left of a letter, where nothing else could have it", () => {
  assert.equal(faultIn("x = {}^{3} R", print("x = {}^{3} R")), undefined);
});

test("two upright letters that touch are no word when each has an accent, but one accent can be that of a word", () => {
  for (const latex of ["\\bar{\\mathbf{V}} \\bar{\\mathbf{V}}^{H} + \\mathbf{VV}^{H}", "\\mathbf{r} \\hat{\\mathbf{E}} x", "\\check{\\mathrm{MSE}}_{w}"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("fractions in two rows that all but touch keep their halves", () => {
  const read = formulaToLatex(printRows("\\tfrac{T}{2} + a", "\\tfrac{t}{2} + b", 13));
  assert.equal(read, "\\begin{gathered} \\tfrac{T}{2} + a \\\\ \\tfrac{t}{2} + b \\end{gathered}");
});

test("a stroke goes through a letter or a bar as well as through a relation", () => {
  for (const latex of ["\\not p + m", "\\not D \\psi", "x \\nmid y", "x \\nparallel y", "| a | \\neq | b |", "\\not\\subset A", "a_{i \\neq j}"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("a number stays whole, also with a decimal point, but two numbers with a space between them don't become one", () => {
  for (const latex of ["123 + 4.56", "x_{12} = 10^{11}", "1 000", "a_{1} 2", "x + 1 .", "\\mathbf{1} \\mathbf{2}"]) assert.equal(formulaToLatex(print(latex.replace("1 000", "1 \\, 000"))), latex);
});

test("a table keeps the lines between its rows and at its sides", () => {
  for (const latex of ["\\left( \\begin{array}{cc} a & b \\\\ \\hline c & d \\end{array} \\right)", "\\left( \\begin{array}{cc|} a & b \\\\ c & d \\end{array} \\right)", "\\left( \\begin{array}{c|c} A & B \\\\ \\hline C & D \\end{array} \\right)"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("a fraction with wide spaces in both halves is no table", () => {
  for (const latex of ["x = \\frac{\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}}{\\begin{vmatrix} e & f \\\\ g & h \\end{vmatrix}}", "\\left[ 1 + \\frac{a \\quad b}{c \\quad d} \\right]", "\\frac{x_{1} \\quad x_{2}}{y_{1} \\quad y_{2}} = z"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("slanted letters of a text font are words, and those of a math font variables", () => {
  const page = print("where \\ x = 1");
  const isWord = (x: number) => x < 3 * page.signs[0]!.size;
  const words = { ...page, signs: page.signs.map((s) => (isWord(s.x) ? { ...s, font: "CMTI10" } : s)) };
  assert.equal(formulaToLatex(words), "\\mathit{where} \\ x = 1");
  assert.equal(formulaToLatex(withFonts(print("x = 1"), { x: ["x", "CMTI10"] })), "x = 1");
});

test("an arrow over letters belongs to them, but one in a row of its own doesn't", () => {
  for (const latex of ["\\overrightarrow{A B} + \\vec{v}", "\\overrightarrow{x} y", "( \\overrightarrow{A B} , \\overrightarrow{A C} )", "\\overrightarrow{x} + \\overrightarrow{y}", "\\sqrt{\\overrightarrow{A B}}", "\\overset{\\leftarrow}{D}", "\\begin{gathered} \\to \\\\ a \\end{gathered}"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("indices in front of a letter stay there after a relation or a plus, also lowered ones", () => {
  for (const latex of ["a = {}_{6}^{14} \\mathrm{C}", "a + {}_{2} F_{1}", "y = {}_{2} \\phi_{1}", "a \\to_{1} b", "a \\equiv_{2} b"]) assert.equal(formulaToLatex(print(latex)), latex);
});

test("a sign can have a label on both sides", () => {
  for (const latex of ["\\overset{d}{\\underset{n \\to \\infty}{\\to}}", "\\overset{a}{\\underset{b}{=}} c", "\\overset{( 3 )}{\\underset{( 2 )}{R}}"]) assert.equal(formulaToLatex(print(latex)), latex);
});

/** The same numbers between 0 and 1 in every run. */
function* numbers(seed: number): Generator<number, never> {
  for (let n = seed; ; ) yield (n = (n * 48271) % 2147483647) / 2147483647;
}

/** A page with signs and lines missing, and some signs elsewhere, as when a formula is cut out wrong. */
function damaged(page: PrintedFormula, random: Generator<number, never>): PrintedFormula {
  const next = () => random.next().value;
  const isKept = () => next() > 0.25;
  const signs = page.signs.filter(isKept).map((s) => {
    if (next() > 0.2) return s;
    const [dx, dy] = [(next() - 0.5) * s.size, (next() - 0.5) * s.size];
    return { ...s, x: s.x + dx, baseline: s.baseline + dy, box: { x0: s.box.x0 + dx, x1: s.box.x1 + dx, y0: s.box.y0 + dy, y1: s.box.y1 + dy } };
  });
  return { ...page, signs, shapes: page.shapes.filter(isKept) };
}

test("a formula that is cut out wrong never breaks the reader", () => {
  const random = numbers(7);
  const pages = ["\\underbrace{\\underline{C} + \\underline{H}}_{n} + 1", "e^{x_{( \\omega_{1}^{( 1 )} = \\omega_{2}^{( 1 )} )}}", "\\widehat{a b}_{c} + \\widetilde{x y}^{2} z", "\\sum_{i = 1}^{n} \\frac{\\overline{x}_{i}'}{\\sqrt{y}} \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}"].map((latex) => withTips(print(latex)));
  for (const page of pages) for (let i = 0; i < 1000; i++) assert.doesNotThrow(() => formulaToLatex(damaged(page, random)));
});
