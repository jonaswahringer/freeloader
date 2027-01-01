import type { Key, KeyCell, KeyTable, KeyUnit, Words } from "./key.ts";
import { isChar, textOf, TokenStream } from "./macros.ts";
import { accentOf, letterOf, mathSignOf } from "./signs.ts";
import type { Token } from "./tokens.ts";

const LEVELS = ["part", "chapter", "section", "subsection", "subsubsection"];
const DISPLAYS = /^(equation|eqnarray|align|alignat|flalign|gather|multline|displaymath|dmath|IEEEeqnarray|eqalignno|subequations|math|xalignat|longtabu|cases|array|split|aligned|gathered|empheq)\*?$/;
const TABULARS = /^(tabular|tabularx|tabulary|longtable|tabu|deluxetable|supertabular|xltabular|tblr|NiceTabular|mpsupertabular)\*?$/;
const TABLE_FLOATS = /^(table|sidewaystable|wraptable|margintable|threeparttable|SCtable|landscape|tablehere|center|ThreePartTable|adjustbox|minipage|ruledtabular)\*?$/;
/** Their letters stand in a picture, a listing or beside the text. */
const SKIPPED = /^(figure|wrapfigure|SCfigure|marginfigure|sidewaysfigure|tikzpicture|tikzcd|picture|pspicture|algorithm|algorithmic|algorithm2e|tablenotes|keyword|keywords|IEEEkeywords|AMS|MSCcodes|teaserfigure|diagram|xy|CCSXML|acronym|titlepage|nomenclature|tabbing|overpic|pgfpicture|highlights|graphicalabstract|feynman|fmffile|psfrags|subjclass|PACS|classification|tocline)\*?$/;
const LISTS = /^(itemize|enumerate|description|compactitem|compactenum|inparaenum|list|trivlist|enumerate\*|itemize\*|asparaenum|asparaitem|outline|trivlist)$/;
/** Blocks whose printed label the key doesn't know: "Theorem 3.1 (Gauss)." */
const LABELLED = /^(theorem|thm|lemma|lem|proposition|prop|corollary|cor|definition|defn?|remark|rem|example|ex|proof|claim|conjecture|assumption|notation|question|problem|solution|acknowledge?ments?|acknowledgements?|acks|fact|observation|exercise|property|case|note|axiom|hypothesis|algo|step)\*?$/i;
/** They run on around their text, or stand around paragraphs without a break that can be seen. */
const DROP_ONE = new Set(["vspace", "hspace", "label", "index", "pagestyle", "thispagestyle", "bibliographystyle", "setcounter", "addtocounter", "setlength", "addtolength", "includegraphics", "epsfig", "psfig", "epsfbox", "epsffile", "color", "pagecolor", "usepackage", "RequirePackage", "hyphenation", "input", "pagenumbering", "phantom", "hphantom", "vphantom", "nocite", "stepcounter", "refstepcounter", "markright", "newpage", "fontsize", "selectfont", "thanks", "footnotetext", "marginpar", "todo", "linespread", "keywords", "subjclass", "pacs", "date", "email", "address", "affiliation", "affil", "institute", "altaffiliation", "altaffiltext", "correspondingauthor", "homepage", "ead", "urladdr", "curraddr", "dedicatory", "preprint", "noaffiliation", "graphicspath", "newcounter", "newlength", "cortext", "fntext", "authorrunning", "titlerunning", "author", "offprints", "ccsdesc", "copyrightyear", "acmDOI", "orcid", "received", "fnms", "runtitle", "runauthor", "numberwithin", "allowdisplaybreaks", "theoremstyle", "institution", "city", "country", "footnote", "sidenote", "endnote", "tableofcontents", "rule", "hypersetup", "captionsetup", "tikzset", "lstset", "needspace", "enlargethispage", "abovecaptionskip", "verbatim", "caption"]);
const DROP_TWO = new Set(["captionof", "addcontentsline", "markboth", "resizebox", "raisebox", "setcounter", "addtocounter", "setlength", "addtolength", "fontsize", "renewtheorem", "rule", "titleformat", "titlespacing", "fancyhead", "DeclareMathSymbol", "numberwithin", "newcolumntype", "definecolor", "colorlet", "altaffiltext", "counterwithin"]);
const TRANSPARENT = new Set(["textbf", "textit", "textsl", "textsc", "textrm", "textsf", "texttt", "textup", "textmd", "textnormal", "emph", "underline", "uline", "mbox", "hbox", "text", "uppercase", "MakeUppercase", "lowercase", "MakeLowercase", "centerline", "leftline", "rightline", "url", "path", "nolinkurl", "small", "footnotesize", "Large", "large", "LARGE", "huge", "Huge", "normalsize", "tiny", "scriptsize", "bf", "it", "em", "rm", "sc", "sl", "tt", "sf", "bfseries", "itshape", "scshape", "rmfamily", "sffamily", "ttfamily", "upshape", "normalfont", "mdseries", "slshape", "boldmath", "unboldmath", "noindent", "indent", "centering", "raggedright", "raggedleft", "protect", "relax", "leavevmode", "null", "hfill", "hfil", "vfill", "vfil", "hss", "footnotemark", "sloppy", "fussy", "samepage", "nobreak", "nopagebreak", "pagebreak", "linebreak", "nolinebreak", "xspace", "ignorespaces", "unskip", "maketitle", "strut", "onecolumn", "twocolumn", "singlespacing", "doublespacing", "onehalfspacing", "flushbottom", "raggedbottom", "allowbreak", "textquotesingle", "hl", "so", "ul", "textcolor", "colorbox", "fbox", "framebox", "makebox", "parbox", "boxed", "ensuremath", "nonumber", "notag", "qedhere", "qed", "footnoterule", "looseness", "begingroup", "endgroup", "bgroup", "egroup", "makeatletter", "makeatother", "FloatBarrier", "balance", "break", "obeylines", "frenchspacing", "nonfrenchspacing", "global", "long", "outer", "normalem", "em", "sffamily", "listoffigures", "listoftables", "newline", "hline", "mathversion", "tolerance", "hbadness", "emergencystretch", "textsuperscript", "textsubscript", "MakeTextUppercase", "acro", "sout", "st"]);
const PARAGRAPH_ENDS = new Set(["par", "bigskip", "medskip", "smallskip", "vskip", "clearpage", "cleardoublepage", "newpage", "hrule", "filbreak", "goodbreak", "endgraf", "vfill"]);
const CITES = /^(?:[a-zA-Z]*cite[a-zA-Z]*|onlinecite|Cites?)$/;
const REFS = /^(?:eqref|ref|cref|Cref|autoref|nameref|pageref|vref|secref|figref|tabref|hyperref|subref|fref|sref)$/;
const MADE_BY_CITE = 60, MADE_BY_REF = 20, UNKNOWN = 40;

/** Reads a paper's source from `\begin{document}` on. */
export function readTex(paper: string, tokens: readonly Token[]): Key {
  return new Reader(paper, tokens).read();
}

class Reader {
  readonly #in: TokenStream;
  readonly #key: Key;
  readonly #levels: string[] = [];
  #words: Words = [];
  /** Whether the text so far may not stand where the source has it, as with names under a title. */
  #isFront = true;
  #inAbstract = false;
  /** References that are typed by hand under a heading. */
  #inReferences = false;
  #isOver = false;
  /** What to do where each open environment ends. */
  readonly #open: { name: string; end: () => void }[] = [];

  constructor(paper: string, tokens: readonly Token[]) {
    this.#in = new TokenStream(tokens);
    this.#key = { paper, neutral: [], headings: [], units: [], tables: [] };
  }

  read(): Key {
    // Anything after the end of the document is not printed.
    for (let token = this.#in.next(); token && !this.#isOver; token = this.#in.next()) this.#take(token);
    this.#break("cut");
    const used = LEVELS.filter((l) => this.#levels.includes(l));
    this.#key.headings.forEach((h, i) => { h.level = used.indexOf(this.#levels[i]!) + 1; });
    return this.#key;
  }

  // MARK: Running text

  #take(token: Token): void {
    switch (token.type) {
      case "char": this.#add(token.char); return;
      case "space": case "cell": this.#add(" "); return;
      case "par": this.#break("hard"); return;
      case "math": this.#math(); return;
      case "command": this.#command(token.name); return;
      default: return;
    }
  }

  #add(text: string | number): void {
    addTo(this.#words, text);
  }

  /** Closes the unit that is open. Of several breaks in a row the strongest counts. */
  #break(kind: KeyUnit["after"], between = 0): void {
    const words = this.#words;
    this.#words = [];
    const { units } = this.#key;
    const letters = lettersIn(words);
    const gaps = words.reduce<number>((n, w) => n + (typeof w === "number" ? w : 0), 0);
    const last = units[units.length - 1];
    // Names and addresses are short. Before the first heading only the abstract and longer text count.
    const isText = letters >= 12 && (!this.#isFront || this.#inAbstract || letters > 150);
    // Without \title, the title is the first thing printed.
    if (this.#isFront && !this.#inAbstract && letters >= 10 && this.#key.neutral.length < 2) this.#key.neutral.push(trimmed(words));
    const isCaption = typeof words[0] === "string" && /^\s*(?:figure|fig\.|table)\s*\d+\s*[.:–-]/i.test(words[0]);
    if (isCaption) return;
    if (this.#inReferences) kind = "cut";
    if (isText && !this.#inReferences) units.push({ words: trimmed(words), after: kind, between });
    else if (last) {
      last.between += letters + gaps + between;
      if (this.#isFront && letters > 0) last.after = "cut";
      last.after = stronger(last.after, kind);
    }
  }

  #math(): void {
    const isDisplay = this.#in.peek()?.type === "math";
    if (isDisplay) this.#in.next();
    const width = this.#formula((token) => token.type === "math");
    if (!isDisplay) return this.#add(width);
    this.#in.next();
    this.#break("soft", width);
  }

  /** Reads a formula up to its closing sign, and gives its width. Older papers centre tables as formulas. */
  #formula(closes: (token: Token) => boolean): number {
    const inside: Token[] = [];
    for (let depth = 0, token = this.#in.next(); token; token = this.#in.next()) {
      if (token.type === "open") depth++;
      if (token.type === "close") depth--;
      if (depth <= 0 && closes(token)) break;
      if (token.type === "command" && token.name === "begin") {
        const name = textOf(this.#in.argument());
        if (TABULARS.test(name)) this.#tabular(name);
        else if (!this.#in.beginEnvironment(name)) inside.push(...this.#body(name));
      } else inside.push(token);
    }
    return widthOf(inside);
  }

  /** Everything up to the end of an environment, whose beginning was read. */
  #body(name: string): Token[] {
    const out: Token[] = [];
    for (let depth = 0, token = this.#in.next(); token; token = this.#in.next()) {
      if (token.type === "command" && (token.name === "begin" || token.name === "end")) {
        const argument = this.#in.argument();
        const own = textOf(argument) === name;
        if (own && token.name === "end" && depth-- === 0) break;
        if (own && token.name === "begin") depth++;
        out.push(token, { type: "open" }, ...argument, { type: "close" });
      } else out.push(token);
    }
    return out;
  }

  #command(name: string): void {
    const level = LEVELS.includes(name) ? name : undefined;
    if (level) return this.#heading(level);
    const letter = letterOf(name);
    if (accentOf(name) !== undefined && name.length === 1) return this.#accent(name);
    if (letter !== undefined) return this.#add(letter);
    if (PARAGRAPH_ENDS.has(name)) return this.#break("hard");
    if (CITES.test(name)) {
      while (this.#in.optional());
      return this.#add(MADE_BY_CITE * textOf(this.#in.argument()).split(",").length);
    }
    if (REFS.test(name)) { this.#in.optional(); this.#in.argument(); return this.#add(MADE_BY_REF); }
    switch (name) {
      case "begin": return this.#begin(textOf(this.#in.argument()));
      case "end": return this.#end(textOf(this.#in.argument()));
      case "(": return this.#add(this.#formula((t) => t.type === "command" && t.name === ")"));
      case "[": return this.#break("soft", this.#formula((t) => t.type === "command" && t.name === "]"));
      case "\\": this.#in.optional(); return this.#break("soft");
      case "newline": return this.#break("soft");
      case "item": this.#break("hard"); if (this.#in.optional()) this.#add(UNKNOWN); return;
      case "bibitem": this.#break("cut"); this.#in.optional(); this.#in.argument(); this.#inReferences = true; return;
      case "title": case "icmltitle": case "aistatstitle": case "nipstitle": case "twocolumntitle": this.#in.optional(); this.#key.neutral.push(this.#inline(this.#in.argument())); return;
      case "abstract": if (this.#in.hasGroup()) { this.#abstract(true); this.#in.push([{ type: "command", name: "endabstract" }]); this.#in.push(this.#in.argument()); } return;
      case "endabstract": return this.#abstract(false);
      case "paragraph": case "subparagraph": {
        this.#in.optional();
        const title = this.#inline(this.#in.argument());
        this.#break("hard");
        this.#key.neutral.push(title);
        // Printed in the line, with or without a number.
        this.#add(lettersIn(title) + 8);
        return;
      }
      case "bibliography": case "printbibliography": this.#in.optional(); this.#in.argument(); return this.#break("cut");
      case "appendix": return this.#break("cut");
      case "href": this.#in.argument(); return;
      case "textcolor": case "colorbox": case "parbox": case "scalebox": this.#in.optional(); this.#in.optional(); this.#in.argument(); return;
      case "ifthenelse": this.#in.argument(); this.#in.argument(); this.#in.argument(); return this.#add(UNKNOWN);
      case "verbatim": this.#in.argument(); return this.#break("soft");
      case "verbatimtext": this.#in.argument(); return this.#add(UNKNOWN);
      case "multicolumn": this.#in.argument(); this.#in.argument(); return;
      case "ensuremath": return this.#add(widthOf(this.#in.argument()));
      default: break;
    }
    while (!TRANSPARENT.has(name) && this.#in.optional());
    if (DROP_TWO.has(name)) { this.#in.argument(); if (this.#in.hasGroup()) this.#in.argument(); return; }
    if (DROP_ONE.has(name)) { if (this.#in.hasGroup()) this.#in.argument(); return; }
    if (TRANSPARENT.has(name)) return;
    while (this.#in.hasGroup()) this.#in.argument();
    this.#add(UNKNOWN);
  }

  #accent(name: string): void {
    const inside = this.#in.argument();
    const base = this.#inline(inside);
    if (typeof base[0] === "string") this.#add((base[0][0]! + accentOf(name)! + base[0].slice(1)).normalize("NFC"));
  }

  #heading(name: string): void {
    this.#in.optional();
    const title = this.#inline(this.#in.argument());
    this.#inAbstract = false;
    this.#break("hard", lettersIn(title) + title.reduce<number>((n, w) => n + (typeof w === "number" ? w : 0), 0) + 12);
    this.#isFront = false;
    if (lettersIn(title) === 0) return;
    this.#levels.push(name);
    this.#key.headings.push({ level: 0, title, before: this.#key.units.length });
    this.#inReferences = /^(?:references|bibliography|literature|r[eé]f[eé]rences|bibliographie|literatur)\b/i.test(title.join("").trim());
  }

  /** The text of an argument, without touching the unit that is open. */
  #inline(tokens: readonly Token[]): Words {
    const [words, units] = [this.#words, this.#key.units.length];
    this.#words = [];
    const END = { type: "command", name: "end of argument" } as const;
    this.#in.push([...tokens, END]);
    const out: Words = [];
    for (let token = this.#in.next(); token && !(token.type === "command" && token.name === END.name); token = this.#in.next()) {
      if (token.type === "par" || (token.type === "command" && ["\\", "newline", "par", "break"].includes(token.name))) this.#add(" ");
      else this.#take(token);
      // Something in the argument made a break: keep the words in one piece.
      if (this.#key.units.length > units) for (const unit of this.#key.units.splice(units)) for (const w of unit.words) addTo(out, w);
    }
    for (const w of this.#words) addTo(out, w);
    this.#words = words;
    return trimmed(out);
  }

  // MARK: Environments

  #abstract(starts: boolean): void {
    this.#break("cut");
    this.#inAbstract = starts;
  }

  #begin(name: string): void {
    const end = (then: () => void) => { this.#open.push({ name, end: then }); };
    if (this.#in.beginEnvironment(name)) return;
    const body = this.#in.environments.get(name);
    if (body) return;
    if (name === "document") { this.#words = []; this.#key.units.length = 0; return; }
    if (name === "abstract") { this.#abstract(true); return end(() => this.#abstract(false)); }
    if (/thebibliography$/.test(name)) { this.#body(name); return this.#break("cut"); }
    if (TABULARS.test(name)) { this.#break("soft"); this.#tabular(name); return; }
    if (DISPLAYS.test(name)) return this.#break("soft", widthOf(this.#body(name)));
    if (SKIPPED.test(name)) { this.#body(name); return this.#break("soft"); }
    if (TABLE_FLOATS.test(name) && !/^(center|minipage|adjustbox|landscape)/.test(name)) return this.#float(name);
    while (this.#in.optional());
    if (LISTS.test(name)) { if (name === "list") { this.#in.argument(); this.#in.argument(); } this.#break("hard"); return end(() => this.#break("hard")); }
    this.#break("hard");
    if (name === "minipage" || name === "adjustbox" || name === "multicols") this.#in.argument();
    if (this.#in.theorems.has(name) || LABELLED.test(name)) this.#add(UNKNOWN);
    end(() => this.#break("hard"));
  }

  #end(name: string): void {
    if (name === "document") this.#isOver = true;
    const own = this.#in.environments.get(name);
    if (own) this.#in.push(own.end);
    let at = this.#open.length - 1;
    while (at >= 0 && this.#open[at]!.name !== name) at--;
    if (at >= 0) for (const open of this.#open.splice(at).reverse()) open.end();
  }

  /** Floats stand anywhere, so only their tables count. */
  #float(name: string): void {
    const body = this.#body(name);
    this.#break("soft");
    const END = { type: "command", name: "end of float" } as const;
    const [words, count] = [this.#words, this.#key.units.length];
    this.#in.push([...body, END]);
    for (let token = this.#in.next(); token && !(token.type === "command" && token.name === END.name); token = this.#in.next()) {
      if (token.type !== "command" || token.name !== "begin") continue;
      const inner = textOf(this.#in.argument());
      if (TABULARS.test(inner)) this.#tabular(inner);
    }
    this.#key.units.length = count;
    this.#words = words;
  }

  // MARK: Tables

  #tabular(name: string): void {
    while (this.#in.optional());
    if (/^(tabular\*|tabularx|tabulary|xltabular)/.test(name)) this.#in.argument();
    while (this.#in.optional());
    const joints = jointsIn(this.#in.argument());
    const body = this.#body(name);
    const table = readRows(body, (tokens) => this.#cell(tokens), joints);
    if (table) this.#key.tables.push(table);
  }

  #cell(tokens: readonly Token[]): { text: string; math: boolean; unknown: boolean } {
    const out = { text: "", math: false, unknown: false };
    const END = { type: "command", name: "end of cell" } as const;
    this.#in.push([...tokens, END]);
    let isMath = false;
    for (let token = this.#in.next(); token && !(token.type === "command" && token.name === END.name); token = this.#in.next()) {
      if (token.type === "math") { isMath = !isMath; continue; }
      if (token.type === "char") {
        if (isMath && /[\^_]/.test(token.char)) out.math = true;
        else out.text += token.char;
      } else if (token.type === "space" || token.type === "par" || token.type === "cell") out.text += isMath ? "" : " ";
      else if (token.type === "command") {
        const { name } = token;
        if (name === "(" || name === ")") { isMath = name === "("; continue; }
        if (accentOf(name) !== undefined && !isMath && name.length === 1) { out.text += this.#inline(this.#in.argument()).join("").replace(/^(.)/u, `$1${accentOf(name)}`).normalize("NFC"); continue; }
        if (name === "begin" || name === "end") {
          const inner = textOf(this.#in.argument());
          if (!TABULARS.test(inner) && !/^(center|minipage|array|flushleft|itemize)$/.test(inner)) out.unknown = true;
          if (name === "begin") { while (this.#in.optional()); if (this.#in.hasGroup()) this.#in.argument(); }
          continue;
        }
        if (name === "\\" || name === "newline" || name === "tabularnewline") { this.#in.optional(); out.text += " "; continue; }
        if (["frac", "dfrac", "tfrac", "sqrt", "sum", "int", "overline", "hat", "bar", "tilde", "vec"].includes(name)) out.math = true;
        const sign = isMath ? mathSignOf(name) : letterOf(name) ?? (TRANSPARENT.has(name) ? "" : mathSignOf(name) || undefined);
        if (sign !== undefined) {
          if (["textcolor", "colorbox", "parbox"].includes(name)) { this.#in.optional(); this.#in.argument(); }
          out.text += sign;
        } else if (["rule", "vspace", "hspace", "label", "cellcolor", "rowcolor", "color", "phantom", "arraystretch"].includes(name)) { this.#in.optional(); this.#in.argument(); if (name === "rule") this.#in.argument(); }
        else if (name === "makecell" || name === "shortstack" || name === "thead" || name === "specialcell") this.#in.optional();
        else if (["tabcolsep", "displaystyle", "strut", "bigstrut", "Tstrut", "Bstrut", "arraybackslash", "nonumber"].includes(name)) continue;
        else {
          while (this.#in.optional());
          while (this.#in.hasGroup()) this.#in.argument();
          out.unknown = true;
        }
      }
    }
    return { ...out, text: out.text.replace(/---?/g, "–").replace(/\s+/g, " ").trim() };
  }
}

const RULES = new Set(["hline", "toprule", "midrule", "bottomrule", "cline", "cmidrule", "addlinespace", "specialrule", "hhline", "firsthline", "lasthline", "endhead", "endfoot", "endlastfoot", "noalign", "tabletypesize", "tablewidth", "tablecolumns", "tablecaption", "tablecomments", "tablenotetext", "tablerefs", "caption", "label", "startdata", "enddata", "hdashline", "cdashline", "Xhline", "Xcline", "tablenum", "morecmidrules", "rowcolor", "rowfont", "nopagebreak", "pagebreak", "sidehead", "multicolumn", "multirow", "dline", "thickhline", "nodata", "tableline", "colrule", "botrule", "colhead", "tablehead", "br", "mr", "hlineB", "Hline", "arrayrulecolor", "kill"]);

type ReadCell = (tokens: readonly Token[]) => { text: string; math: boolean; unknown: boolean };

/** Cuts the body of a table into rows and cells. Undefined when it is no table, but a way to set things side by side. */
function readRows(source: readonly Token[], read: ReadCell, joints: readonly Joint[]): KeyTable | undefined {
  let body = source;
  if (body.some((t) => t.type === "command" && ["includegraphics", "epsfig", "psfig", "epsfbox", "tikzpicture", "epsffile", "plotone", "subfigure"].includes(t.name))) return undefined;
  const rows: KeyCell[][] = [[]];
  let tokens: Token[] = [];
  let column = 0, depth = 0, nested = 0;
  const closeCell = () => {
    const { cell, next } = readCell(tokens, column, read);
    if (cell.text || cell.unknown) rows[rows.length - 1]!.push(cell);
    column = next;
    tokens = [];
  };
  const closeRow = () => { closeCell(); rows.push([]); column = 0; };
  for (let i = 0; i < body.length; i++) {
    const token = body[i]!;
    if (token.type === "open") depth++;
    if (token.type === "close") depth--;
    if (token.type === "command" && token.name === "begin") nested++;
    if (token.type === "command" && token.name === "end") nested--;
    const isOuter = depth === 0 && nested === 0;
    if (isOuter && token.type === "cell") { closeCell(); continue; }
    if (token.type !== "command" || !isOuter) { tokens.push(token); continue; }
    switch (token.name) {
      case "\\": case "tabularnewline": case "cr": {
        closeRow();
        let next = i + 1;
        while (body[next]?.type === "space") next++;
        if (isChar(body[next], "[")) { while (body[next] && !isChar(body[next], "]")) next++; i = next; }
        break;
      }
      case "tablehead": case "colhead": {
        // Its argument holds cells like the rest of the table: go on without the braces.
        const open = body.findIndex((t, n) => n > i && t.type === "open");
        let close = open;
        for (let d = 0; close < body.length; close++) { if (body[close]!.type === "open") d++; if (body[close]!.type === "close" && --d === 0) break; }
        if (open > 0) body = [...body.slice(0, i + 1), ...body.slice(open + 1, close), ...body.slice(close + 1)];
        break;
      }
      // What was set so far is the head of the first page; the head of the other pages follows.
      case "endfirsthead": closeRow(); while (body[i + 1] && !isHeadEnd(body[i + 1])) i++; break;
      case "endhead": case "endfoot": case "endlastfoot": case "startdata": closeRow(); break;
      default: tokens.push(token);
    }
  }
  closeCell();
  const full = rows.map((r) => joinCells(r, joints, read)).filter((r) => r.length > 0);
  const columns = Math.max(0, ...full.flatMap((r) => r.map((c) => c.column + (c.columns ?? 1))));
  return full.length >= 2 && columns >= 2 && full.filter((r) => r.length > 1).length >= 2 ? { rows: full } : undefined;
}

/** Two columns that are printed as one, such as figures lined up at their point with `r@{.}l`. */
interface Joint { column: number; between: Token[] }

function jointsIn(spec: readonly Token[]): Joint[] {
  const stream = new TokenStream(spec);
  const out: Joint[] = [];
  let column = -1;
  let between: Token[] = [];
  for (let token = stream.next(); token; token = stream.next()) {
    if (token.type !== "char") continue;
    if (token.char === "@" || token.char === "!") between = stream.argument();
    else if (token.char === ">" || token.char === "<") stream.argument();
    else if (token.char === "*") {
      const times = Number(textOf(stream.argument())) || 1;
      const inside = stream.argument();
      for (let i = 0; i < times; i++) stream.push(inside);
    } else if (/[a-zA-Z]/.test(token.char)) {
      column++;
      while (stream.hasGroup()) stream.argument();
      if (column > 0 && between.some((t) => t.type === "char")) out.push({ column, between });
      between = [];
    } else if (token.char === "|") between = [];
  }
  return out;
}

function joinCells(row: readonly KeyCell[], joints: readonly Joint[], read: ReadCell): KeyCell[] {
  const shift = (column: number) => joints.filter((j) => j.column <= column).length;
  const out: KeyCell[] = [];
  for (const source of row) {
    const joint = joints.find((j) => j.column === source.column);
    const last = out[out.length - 1];
    const columns = (source.columns ?? 1) - (shift(source.column + (source.columns ?? 1) - 1) - shift(source.column));
    const cell: KeyCell = { ...source, column: source.column - shift(source.column), columns };
    if (columns === 1) delete cell.columns;
    if (joint && last && last.column === cell.column) {
      last.text += read(joint.between).text + cell.text;
      if (cell.math) last.math = true;
      if (cell.unknown) last.unknown = true;
    } else out.push(cell);
  }
  return out;
}

const isHeadEnd = (t: Token | undefined) => t?.type === "command" && (t.name === "endhead" || t.name === "endfoot" || t.name === "endlastfoot");

/** One cell: rules before it are left out, and what it spans is worked out. */
function readCell(source: readonly Token[], column: number, read: ReadCell): { cell: KeyCell; next: number } {
  const stream = new TokenStream([]);
  let tokens = [...source];
  let columns = 1, rows = 1;
  for (;;) {
    while (tokens[0]?.type === "space" || tokens[0]?.type === "par") tokens.shift();
    const first = tokens[0];
    // "{\bf 12}" and "{\multirow{2}{*}{x}}" say the same as without the braces.
    if (first?.type !== "command" || !RULES.has(first.name)) break;
    stream.push(tokens.slice(1));
    const take = () => { const t: Token[] = []; for (let n = stream.next(); n; n = stream.next()) t.push(n); return t; };
    if (first.name === "multicolumn") {
      columns = Number(textOf(stream.argument())) || 1;
      stream.argument();
      tokens = [...stream.argument(), ...take()];
    } else if (first.name === "multirow") {
      while (stream.optional());
      rows = Math.abs(Number(textOf(stream.argument()))) || 1;
      while (stream.optional());
      stream.argument();
      while (stream.optional());
      tokens = [...stream.argument(), ...take()];
    } else if (first.name === "nodata") tokens = [{ type: "char", char: "…" }, ...take()];
    else {
      while (stream.optional());
      if (first.name === "cmidrule") skipRound(stream);
      if (stream.hasGroup() && !/^(hline|toprule|midrule|bottomrule|endhead|startdata|enddata|tableline|colrule|botrule|dline)$/.test(first.name)) stream.argument();
      if (first.name === "specialrule") { stream.argument(); stream.argument(); }
      if (first.name === "cmidrule" && stream.hasGroup()) stream.argument();
      tokens = take();
    }
  }
  const { text, math, unknown } = read(tokens);
  const cell: KeyCell = { column, text };
  if (columns > 1) cell.columns = columns;
  if (rows > 1) cell.rows = rows;
  if (math) cell.math = true;
  if (unknown) cell.unknown = true;
  return { cell, next: column + columns };
}

function skipRound(stream: TokenStream): void {
  if (!isChar(stream.peek(), "(")) return;
  for (let t = stream.next(); t && !isChar(t, ")"); t = stream.next());
  while (stream.optional());
}

// MARK: Words

function addTo(words: Words, next: string | number): void {
  const last = words[words.length - 1];
  if (next === "" || next === 0) return;
  if (typeof next === "string" && typeof last === "string") words[words.length - 1] = last.endsWith(" ") && next === " " ? last : last + next;
  else if (typeof next === "number" && typeof last === "number") words[words.length - 1] = last + next;
  else words.push(next);
}

function trimmed(words: Words): Words {
  return words.map((w) => (typeof w === "string" ? w.replace(/\s+/g, " ").replace(/---?/g, "–").replace(/``|''/g, '"') : w)).filter((w) => typeof w === "number" || w.trim() !== "");
}

/** How many letters a formula may have in print: its own, and a few for each sign with a name. */
function widthOf(tokens: readonly Token[]): number {
  return 3 + tokens.reduce((n, t) => n + (t.type === "command" ? 4 : t.type === "char" && /\p{L}/u.test(t.char) ? 1 : 0), 0);
}

export function lettersIn(words: Words): number {
  return words.reduce<number>((n, w) => n + (typeof w === "string" ? w.match(/\p{L}/gu)?.length ?? 0 : 0), 0);
}

function stronger(a: KeyUnit["after"], b: KeyUnit["after"]): KeyUnit["after"] {
  const order = ["soft", "hard", "cut"] as const;
  return order.indexOf(a) > order.indexOf(b) ? a : b;
}
