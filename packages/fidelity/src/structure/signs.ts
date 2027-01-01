const ACCENTS: Readonly<Record<string, string>> = {
  "'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "=": "\u0304", ".": "\u0307", u: "\u0306", v: "\u030C", H: "\u030B", c: "\u0327", d: "\u0323", b: "\u0331", r: "\u030A", k: "\u0328",
};
const LETTERS: Readonly<Record<string, string>> = {
  ss: "ß", o: "ø", O: "Ø", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", l: "ł", L: "Ł", i: "i", j: "j",
  "%": "%", "&": "&", $: "$", "#": "#", _: "_", "{": "{", "}": "}", ldots: "…", dots: "…", textendash: "–", textemdash: "—", textquoteright: "’", textquotedblleft: "“", textquotedblright: "”",
  TeX: "TeX", LaTeX: "LaTeX", LaTeXe: "LaTeX2e", S: "§", P: "¶", pounds: "£", euro: "€", copyright: "©", textregistered: "®", textasciitilde: "~", textbackslash: "\\", textbar: "|", degree: "°", textdegree: "°",
  " ": " ", ",": " ", ";": " ", ":": " ", "!": "", "/": "", "-": "", "@": "", quad: " ", qquad: " ", enspace: " ", thinspace: " ", space: " ", textunderscore: "_", slash: "/", textmu: "μ", checkmark: "✓", cmark: "✓", xmark: "✗",
};
/** Signs of formulas as they come out of a PDF. */
const MATH: Readonly<Record<string, string>> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", varrho: "ρ", sigma: "σ", tau: "τ",
  upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  pm: "±", mp: "∓", times: "×", cdot: "·", le: "≤", leq: "≤", ge: "≥", geq: "≥", lt: "<", gt: ">", ne: "≠", neq: "≠", sim: "~", approx: "≈", infty: "∞", to: "→", rightarrow: "→", leftarrow: "←", uparrow: "↑", downarrow: "↓", in: "∈", cap: "∩", cup: "∪",
  ell: "l", surd: "√", hbar: "ħ", partial: "∂", nabla: "∇", circ: "°", ast: "*", star: "*", dagger: "†", ddagger: "‡", prime: "'", ldots: "…", cdots: "…", dots: "…", langle: "", rangle: "", lbrack: "[", rbrack: "]", mid: "|", vert: "|", Vert: "|", log: "log", ln: "ln", exp: "exp", max: "max", min: "min", sin: "sin", cos: "cos", tan: "tan", det: "det", dim: "dim", sum: "", prod: "", int: "", bullet: "•", odot: "⊙", oplus: "⊕", otimes: "⊗",
};
/** Look only: what they are applied to stays as it is. */
const PLAIN_MATH = new Set(["rm", "bf", "it", "sf", "tt", "cal", "mathrm", "mathbf", "mathit", "mathsf", "mathtt", "mathcal", "mathbb", "mathfrak", "mathscr", "mathnormal", "boldsymbol", "bm", "pmb", "bar", "overline", "tilde", "widetilde", "hat", "widehat", "vec", "dot", "ddot", "check", "text", "textrm", "textbf", "textit", "textsc", "mbox", "hbox", "operatorname", "left", "right", "big", "Big", "bigl", "bigr", "displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle", "limits", "nolimits", "ensuremath", "underline", "phantom", "bf", "normalsize", "small", "scriptsize", "tiny", "footnotesize", "tfrac", "frac", "dfrac", "sqrt", "em", "sl"]);

export const accentOf = (name: string): string | undefined => ACCENTS[name];
export const letterOf = (name: string): string | undefined => LETTERS[name];
/** Undefined when the sign isn't known, and empty when nothing readable is printed. */
export const mathSignOf = (name: string): string | undefined => MATH[name] ?? LETTERS[name] ?? (PLAIN_MATH.has(name) ? "" : undefined);
