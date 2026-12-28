/**
 * The commands LaTeX may use to be proven. They all say what something means. One that only puts
 * a sign somewhere, or changes its size, could copy the page without saying anything.
 */
const STRUCTURE = new Set([
  "frac", "tfrac", "dfrac", "binom", "sqrt", "left", "right", "middle", "limits", "nolimits", "substack", "overset", "underset", "stackrel", "not", "begin", "end", "hline",
  ...["big", "Big", "bigg", "Bigg"].flatMap((size) => [size, `${size}l`, `${size}r`, `${size}m`]),
  "mathrm", "mathbf", "mathit", "mathcal", "mathscr", "mathfrak", "mathbb", "mathsf", "mathtt", "boldsymbol", "operatorname", "text", "textrm", "textbf", "textit",
  "hat", "widehat", "tilde", "widetilde", "bar", "vec", "dot", "ddot", "dddot", "check", "breve", "acute", "grave", "mathring", "overline", "underline", "overbrace", "underbrace", "overrightarrow", "overleftarrow",
  "displaystyle", "textstyle", "quad", "qquad", ",", ":", ";", " ", "\n", "\\", "bmod", "pmod",
]);

const ENVIRONMENTS = new Set(["matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix", "cases", "aligned", "gathered", "split", "array"]);

/** They draw a sign, but stand for something LaTeX has a real command for: a root. */
const LOOKALIKES = new Set(["surd"]);

/** The first command that says nothing about meaning. `drawsSign` tells whether a command is a sign by itself. */
export function forbiddenCommand(latex: string, drawsSign: (command: string) => boolean): string | undefined {
  for (const [whole, name] of latex.matchAll(/\\([A-Za-z]+|[^])/g)) {
    if (!STRUCTURE.has(name!) && (LOOKALIKES.has(name!) || !drawsSign(whole))) return whole;
  }
  for (const [whole, name] of latex.matchAll(/\\begin\s*\{([^}]*)\}/g)) if (!ENVIRONMENTS.has(name!)) return whole;
  // Columns and new rows can ask for any distance.
  return /\\begin\s*\{array\}(?!\s*\{[lcr|\s]+\})/.exec(latex)?.[0] ?? /\\\\\s*[[*]/.exec(latex)?.[0];
}
