/**
 * What the fonts of TeX call the signs of mathematics that have no character code. Ends such
 * as "display" or "bigg" are only sizes, and are cut off first.
 */
export const CHARACTERS: Record<string, string> = {
  parenleft: "(", parenright: ")", bracketleft: "[", bracketright: "]", braceleft: "{", braceright: "}", angbracketleft: "⟨", angbracketright: "⟩",
  floorleft: "⌊", floorright: "⌋", ceilingleft: "⌈", ceilingright: "⌉", slash: "/", backslash: "\\", vextendsingle: "|", vextenddouble: "‖", bar: "|", bardbl: "‖",
  parenlefttp: "⎛", parenleftex: "⎜", parenleftbt: "⎝", parenrighttp: "⎞", parenrightex: "⎟", parenrightbt: "⎠",
  bracketlefttp: "⎡", bracketleftex: "⎢", bracketleftbt: "⎣", bracketrighttp: "⎤", bracketrightex: "⎥", bracketrightbt: "⎦",
  bracelefttp: "⎧", braceleftmid: "⎨", braceleftbt: "⎩", bracerighttp: "⎫", bracerightmid: "⎬", bracerightbt: "⎭", braceex: "⎪",
  radical: "√", radicalbt: "√", radicalvertex: "│", radicaltp: "┌",
  bracehtipdownleft: "⏞", bracehtipdownright: "⏞", bracehtipupleft: "⏟", bracehtipupright: "⏟",
  summation: "∑", product: "∏", coproduct: "∐", integral: "∫", contintegral: "∮",
  union: "∪", intersection: "∩", unionmulti: "⊎", unionsq: "⊔", intersectionsq: "⊓", logicaland: "∧", logicalor: "∨", circledot: "⊙", circleplus: "⊕", circlemultiply: "⊗",
  hatwide: "^", hatwider: "^", hatwidest: "^", tildewide: "~", tildewider: "~", tildewidest: "~", vector: "\u20d7", macron: "¯", dotlessi: "ı", dotlessj: "ȷ",
  negationslash: "\u0338", mapsto: "\ue010", arrowhookleft: "\ue011", arrowhookright: "\ue012", prime: "′", minus: "−", periodcentered: "·", asteriskmath: "∗",
  epsilon1: "ϵ", epsilon: "ε", theta1: "ϑ", phi: "ϕ", phi1: "φ", rho1: "ϱ", sigma1: "ς", pi1: "ϖ", kappa1: "ϰ", lscript: "ℓ", weierstrass: "℘", planckover2pi1: "ℏ", hslash: "ℏ",
  similarequal: "≃", owner: "∋", latticetop: "⊤", perpendicular: "⊥", element: "∈", emptyset: "∅", lessmuch: "≪", greatermuch: "≫", precedes: "≺", follows: "≻",
  precedesequal: "⪯", followsequal: "⪰", reflexsubset: "⊆", reflexsuperset: "⊇", propersubset: "⊂", propersuperset: "⊃", circleminus: "⊖", circledivide: "⊘", circlecopyrt: "◯",
  openbullet: "∘", bullet: "•", equivasymptotic: "≍", diamondmath: "⋄", star: "⋆", square: "□", squaresolid: "■", lozenge: "◊", turnstileleft: "⊢", turnstileright: "⊣", wreathproduct: "≀",
  arrownortheast: "↗", arrownorthwest: "↖", arrowsoutheast: "↘", arrowsouthwest: "↙", harpoonrightup: "⇀", harpoonleftup: "↼", harpoonrightdown: "⇁", harpoonleftdown: "↽",
  check: "ˇ", breve: "˘", ring: "˚", dotaccent: "˙", dieresis: "¨", lessorequalslant: "⩽", greaterorequalslant: "⩾", defines: "≜", equalorfollows: "≽", equalorprecedes: "≼",
  lessorsimilar: "≲", greaterorsimilar: "≳",
};

/** The fonts of mathabx borrow the names of Latin letters. */
export const MATHABX: Record<string, string> = {
  p: "(", q: ")", r: "[", s: "]", quotedblleft: "=", grave: "+", acute: "−", circumflex: "×", dieresis: "·", quoteleft: "⊕", one: "′", P: "∈",
};
export const MATHABX_LARGE: Record<string, string> = { ydieresis: "∑", Abreve: "~", r: "~" };

/** Signs that also come larger, for a whole row of terms. */
export const LARGE: Record<string, string> = { "∪": "⋃", "∩": "⋂", "⊎": "⨄", "⊔": "⨆", "∧": "⋀", "∨": "⋁", "⊙": "⨀", "⊕": "⨁", "⊗": "⨂" };

export const OPERATORS: Record<string, string> = {
  "∑": "\\sum", "∏": "\\prod", "∐": "\\coprod", "∫": "\\int", "∮": "\\oint", "∬": "\\iint", "∭": "\\iiint",
  "⋃": "\\bigcup", "⋂": "\\bigcap", "⨄": "\\biguplus", "⨆": "\\bigsqcup", "⋀": "\\bigwedge", "⋁": "\\bigvee", "⨀": "\\bigodot", "⨁": "\\bigoplus", "⨂": "\\bigotimes",
};

export const BRACKETS: Record<string, { latex: string; side: "open" | "close" | "either" }> = {
  "(": { latex: "(", side: "open" }, ")": { latex: ")", side: "close" }, "[": { latex: "[", side: "open" }, "]": { latex: "]", side: "close" },
  "{": { latex: "\\{", side: "open" }, "}": { latex: "\\}", side: "close" }, "⟨": { latex: "\\langle", side: "open" }, "⟩": { latex: "\\rangle", side: "close" },
  "⌊": { latex: "\\lfloor", side: "open" }, "⌋": { latex: "\\rfloor", side: "close" }, "⌈": { latex: "\\lceil", side: "open" }, "⌉": { latex: "\\rceil", side: "close" },
  "|": { latex: "|", side: "either" }, "∣": { latex: "|", side: "either" }, "‖": { latex: "\\|", side: "either" }, "∥": { latex: "\\|", side: "either" },
};

/** Pieces of tall brackets: which bracket, and whether the piece is one of its ends. */
export const BRACKET_PIECES: Record<string, { of: string; end?: "top" | "bottom" }> = {
  "⎛": { of: "(" }, "⎜": { of: "(" }, "⎝": { of: "(" }, "⎞": { of: ")" }, "⎟": { of: ")" }, "⎠": { of: ")" },
  "⎡": { of: "[", end: "top" }, "⎢": { of: "[" }, "⎣": { of: "[", end: "bottom" }, "⎤": { of: "]", end: "top" }, "⎥": { of: "]" }, "⎦": { of: "]", end: "bottom" },
  "⎧": { of: "{" }, "⎨": { of: "{" }, "⎩": { of: "{" }, "⎫": { of: "}" }, "⎬": { of: "}" }, "⎭": { of: "}" }, "⎪": { of: "" },
};

/** Accents, and what they are called when they are as wide as several letters. */
export const ACCENTS: Record<string, { latex: string; wide?: string }> = {
  "^": { latex: "\\hat", wide: "\\widehat" }, "ˆ": { latex: "\\hat", wide: "\\widehat" }, "\u0302": { latex: "\\hat", wide: "\\widehat" },
  "~": { latex: "\\tilde", wide: "\\widetilde" }, "˜": { latex: "\\tilde", wide: "\\widetilde" }, "\u0303": { latex: "\\tilde", wide: "\\widetilde" },
  "¯": { latex: "\\bar" }, "ˉ": { latex: "\\bar" }, "\u0304": { latex: "\\bar" }, "˙": { latex: "\\dot" }, "\u0307": { latex: "\\dot" }, "¨": { latex: "\\ddot" }, "\u0308": { latex: "\\ddot" },
  "ˇ": { latex: "\\check" }, "\u030c": { latex: "\\check" }, "˘": { latex: "\\breve" }, "´": { latex: "\\acute" }, "`": { latex: "\\grave" }, "˚": { latex: "\\mathring" }, "\u20d7": { latex: "\\vec" },
};

/** Signs with a command of their own. A letter, a digit or anything else on a keyboard stands for itself. */
export const COMMANDS: Record<string, string> = {
  α: "\\alpha", β: "\\beta", γ: "\\gamma", δ: "\\delta", ϵ: "\\epsilon", "ǫ": "\\epsilon", ε: "\\varepsilon", ζ: "\\zeta", η: "\\eta", θ: "\\theta", ϑ: "\\vartheta", ι: "\\iota", κ: "\\kappa", ϰ: "\\varkappa",
  λ: "\\lambda", μ: "\\mu", "µ": "\\mu", ν: "\\nu", ξ: "\\xi", ο: "o", π: "\\pi", ϖ: "\\varpi", ρ: "\\rho", ϱ: "\\varrho", σ: "\\sigma", ς: "\\varsigma", τ: "\\tau", υ: "\\upsilon",
  ϕ: "\\phi", φ: "\\varphi", χ: "\\chi", ψ: "\\psi", ω: "\\omega", Γ: "\\Gamma", Δ: "\\Delta", "∆": "\\Delta", Θ: "\\Theta", Λ: "\\Lambda", Ξ: "\\Xi", Π: "\\Pi", Σ: "\\Sigma", Υ: "\\Upsilon",
  Φ: "\\Phi", Ψ: "\\Psi", Ω: "\\Omega", "\u2126": "\\Omega", ℓ: "\\ell", ℏ: "\\hbar", "℘": "\\wp", ı: "\\imath", ȷ: "\\jmath", ℵ: "\\aleph", ℜ: "\\Re", ℑ: "\\Im", "∂": "\\partial", "∇": "\\nabla", "∞": "\\infty", "∅": "\\emptyset",
  "−": "-", "–": "-", "′": "\\prime", "±": "\\pm", "∓": "\\mp", "×": "\\times", "÷": "\\div", "·": "\\cdot", "⋅": "\\cdot", "∗": "*", "⋆": "\\star", "∘": "\\circ", "◦": "\\circ", "•": "\\bullet", "⋄": "\\diamond",
  "⊕": "\\oplus", "⊖": "\\ominus", "⊗": "\\otimes", "⊘": "\\oslash", "⊙": "\\odot", "◯": "\\bigcirc", "∪": "\\cup", "∩": "\\cap", "⊎": "\\uplus", "⊔": "\\sqcup", "⊓": "\\sqcap", "∧": "\\wedge", "∨": "\\vee",
  "∖": "\\setminus", "≀": "\\wr", "†": "\\dagger", "‡": "\\ddagger", "≤": "\\leq", "≥": "\\geq", "⩽": "\\leqslant", "⩾": "\\geqslant", "≪": "\\ll", "≫": "\\gg", "≺": "\\prec", "≻": "\\succ", "⪯": "\\preceq", "⪰": "\\succeq",
  "≼": "\\preccurlyeq", "≽": "\\succcurlyeq", "≲": "\\lesssim", "≳": "\\gtrsim", "≡": "\\equiv", "∼": "\\sim", "≃": "\\simeq", "≈": "\\approx", "≅": "\\cong", "≍": "\\asymp", "∝": "\\propto", "≜": "\\triangleq", "≐": "\\doteq",
  "≠": "\\neq", "∈": "\\in", "∉": "\\notin", "∋": "\\ni", "⊂": "\\subset", "⊃": "\\supset", "⊆": "\\subseteq", "⊇": "\\supseteq", "⊊": "\\subsetneq", "∀": "\\forall", "∃": "\\exists", "¬": "\\neg", "⊥": "\\perp", "⊤": "\\top",
  "⊢": "\\vdash", "⊣": "\\dashv", "⊨": "\\models", "∠": "\\angle", "△": "\\triangle", "▽": "\\bigtriangledown", "□": "\\square", "✷": "\\square", "■": "\\blacksquare", "◊": "\\lozenge", "♯": "\\sharp", "♭": "\\flat", "∴": "\\therefore",
  "→": "\\to", "←": "\\leftarrow", "↔": "\\leftrightarrow", "⇒": "\\Rightarrow", "⇐": "\\Leftarrow", "⇔": "\\Leftrightarrow", "↑": "\\uparrow", "↓": "\\downarrow", "⇑": "\\Uparrow", "⇓": "\\Downarrow",
  "↗": "\\nearrow", "↖": "\\nwarrow", "↘": "\\searrow", "↙": "\\swarrow", "⇀": "\\rightharpoonup", "↼": "\\leftharpoonup", "⇁": "\\rightharpoondown", "↽": "\\leftharpoondown", "⇌": "\\rightleftharpoons",
  "⟶": "\\longrightarrow", "⟵": "\\longleftarrow", "⟹": "\\Longrightarrow", "⟸": "\\Longleftarrow", "⟺": "\\Longleftrightarrow", "⟷": "\\longleftrightarrow", "↦": "\\mapsto", "⟼": "\\longmapsto", "↪": "\\hookrightarrow", "↩": "\\hookleftarrow",
  "…": "\\ldots", "⋯": "\\cdots", "⋮": "\\vdots", "⋱": "\\ddots", 
  "⇝": "\\rightsquigarrow", "↠": "\\twoheadrightarrow", "⇉": "\\rightrightarrows", "⇢": "\\dashrightarrow", "⇠": "\\dashleftarrow", "⇕": "\\Updownarrow", "↕": "\\updownarrow", "⊲": "\\lhd", "⊳": "\\rhd", "⊴": "\\trianglelefteq", "⊵": "\\trianglerighteq",
  "⋐": "\\Subset", "⋑": "\\Supset", "⊑": "\\sqsubseteq", "⊒": "\\sqsupseteq", "≶": "\\lessgtr", "≷": "\\gtrless", "≑": "\\doteqdot", "⊩": "\\Vdash", "≾": "\\precsim", "≿": "\\succsim", "⋘": "\\lll", "⋙": "\\ggg", "⋔": "\\pitchfork", "⌣": "\\smile", "⌢": "\\frown",
  "⋉": "\\ltimes", "⋊": "\\rtimes", "⊠": "\\boxtimes", "⊛": "\\circledast", "⨿": "\\amalg", "⊺": "\\intercal", "‵": "\\backprime", "∵": "\\because", "∁": "\\complement", "℧": "\\mho",
  "%": "\\%", "#": "\\#", "&": "\\&", "$": "\\$", "_": "\\_", "\\": "\\backslash", "§": "\\S", "¶": "\\P", "°": "{}^{\\circ}",
};

/** Names of functions that LaTeX knows, and whether something can stand under them. */
export const FUNCTIONS: Record<string, "plain" | "limits"> = {
  sin: "plain", cos: "plain", tan: "plain", cot: "plain", sec: "plain", csc: "plain", sinh: "plain", cosh: "plain", tanh: "plain", coth: "plain", arcsin: "plain", arccos: "plain", arctan: "plain",
  exp: "plain", log: "plain", ln: "plain", lg: "plain", arg: "plain", deg: "plain", dim: "plain", ker: "plain", hom: "plain",
  lim: "limits", max: "limits", min: "limits", sup: "limits", inf: "limits", det: "limits", gcd: "limits", Pr: "limits",
};

/** What a new part of a formula starts with, and what the rows of one are lined up at. */
export const RELATIONS = new Set(["=", "<", ">", ":", ..."≤≥⩽⩾≪≫≺≻⪯⪰≼≽≲≳≡∼≃≈≅≍∝≜≐≠∈∉∋⊂⊃⊆⊇⊊→←↔⇒⇐⇔⟶⟵⟹⟸⟺⟷↦⟼↪↩⇝↠⇉⇢⇠⋐⋑⊑⊒≶≷≑⊩≾≿⋘⋙⊴⊵"].map((c) => COMMANDS[c] ?? c));
