import { tokenize, type Token } from "./tokens.ts";

interface Macro { parameters: number; optional?: Token[] | undefined; body: Token[]; /** What stands between the arguments of a \def. */ delimiters?: Token[][] }

/** Commands the reader of the structure knows itself. What a paper redefines about them is only their look. */
const KEPT = new Set([
  "section", "subsection", "subsubsection", "chapter", "part", "paragraph", "subparagraph", "item", "cite", "citep", "citet", "ref", "eqref", "footnote", "caption",
  "title", "author", "label", "begin", "end", "par", "textbf", "textit", "emph", "appendix", "maketitle", "abstract", "thanks", "address", "bibliography", "\\", "cr", "&", "%", "$", "#", "_",
]);
const MOST_EXPANSIONS = 400_000;

/** Reads tokens one by one, with the paper's own macros and conditions worked out. */
export class TokenStream {
  readonly #stack: Token[] = [];
  readonly #macros = new Map<string, Macro>();
  readonly #flags = new Map<string, boolean>([["true", true], ["false", false]]);
  readonly environments = new Map<string, { begin: Macro; end: Token[] }>();
  /** Environments made with \newtheorem. */
  readonly theorems = new Set<string>();
  #expansions = 0;

  constructor(tokens: readonly Token[]) {
    this.push(tokens);
  }

  push(tokens: readonly Token[]): void {
    for (let i = tokens.length - 1; i >= 0; i--) this.#stack.push(tokens[i]!);
  }

  /** The next token, after macros. Definitions are taken in on the way. */
  next(): Token | undefined {
    for (;;) {
      const token = this.#stack.pop();
      if (token?.type !== "command") return token;
      if (this.#define(token.name) || this.#condition(token.name)) continue;
      const macro = this.#macros.get(token.name);
      if (!macro || ++this.#expansions > MOST_EXPANSIONS) return token;
      this.push(this.#expand(macro));
    }
  }

  peek(): Token | undefined {
    const token = this.next();
    if (token) this.#stack.push(token);
    return token;
  }

  skipSpaces(): void {
    while (this.#top()?.type === "space") this.#stack.pop();
  }

  /** The next argument as it is written: a group, or one token. */
  argument(): Token[] {
    while (this.#top()?.type === "space" || this.#top()?.type === "par") this.#stack.pop();
    if (this.#top()?.type === "close") return [];
    const first = this.#stack.pop();
    return first?.type === "open" ? this.#until() : first ? [first] : [];
  }

  /** What stands in square brackets, if it comes next. */
  optional(): Token[] | undefined {
    let spaces = 0;
    while (this.#top(spaces)?.type === "space") spaces++;
    if (!isChar(this.#top(spaces), "[")) return undefined;
    this.#stack.length -= spaces + 1;
    const out: Token[] = [];
    for (let depth = 0; this.#stack.length > 0; ) {
      const token = this.#stack.pop()!;
      if (depth === 0 && isChar(token, "]")) break;
      if (token.type === "open") depth++;
      if (token.type === "close") depth--;
      out.push(token);
    }
    return out;
  }

  hasGroup(): boolean {
    let spaces = 0;
    while (this.#top(spaces)?.type === "space") spaces++;
    return this.#top(spaces)?.type === "open";
  }

  beginEnvironment(name: string): boolean {
    const own = this.environments.get(name);
    if (!own) return false;
    this.push(this.#expand(own.begin));
    return true;
  }

  #top(below = 0): Token | undefined {
    return this.#stack[this.#stack.length - 1 - below];
  }

  #until(): Token[] {
    const out: Token[] = [];
    for (let depth = 1; this.#stack.length > 0; ) {
      const token = this.#stack.pop()!;
      if (token.type === "open") depth++;
      if (token.type === "close" && --depth === 0) break;
      out.push(token);
    }
    return out;
  }

  #expand(macro: Macro): Token[] {
    const given: Token[][] = [];
    if (macro.optional) given.push(this.optional() ?? macro.optional);
    while (given.length < macro.parameters) {
      const delimiter = macro.delimiters?.[given.length];
      given.push(delimiter && delimiter.length > 0 ? this.#upTo(delimiter) : this.argument());
    }
    return macro.body.flatMap((t) => (t.type === "parameter" ? given[t.index - 1] ?? [] : [t]));
  }

  #upTo(delimiter: readonly Token[]): Token[] {
    const out: Token[] = [];
    while (this.#stack.length > 0 && out.length < 2000) {
      if (delimiter.every((d, i) => same(this.#top(i), d))) { this.#stack.length -= delimiter.length; break; }
      out.push(this.#stack.pop()!);
    }
    return out;
  }

  #define(name: string): boolean {
    switch (name) {
      case "newcommand": case "renewcommand": case "providecommand": case "DeclareRobustCommand": {
        const target = commandIn(this.argument());
        const parameters = Number(textOf(this.optional() ?? [])) || 0;
        const optional = this.optional();
        const body = this.argument();
        if (target && !(name === "providecommand" && this.#macros.has(target))) this.#set(target, { parameters, optional, body });
        return true;
      }
      case "DeclareMathOperator": this.argument(); this.argument(); return true;
      case "def": case "gdef": case "edef": case "xdef": {
        this.skipSpaces();
        const target = this.#stack.pop();
        const delimiters: Token[][] = [];
        let before: Token[] = [];
        while (this.#stack.length > 0 && this.#top()!.type !== "open") {
          const token = this.#stack.pop()!;
          if (token.type !== "parameter") (delimiters.at(-1) ?? before).push(token);
          else delimiters.push([]);
        }
        const body = this.argument();
        if (target?.type === "command" && before.length === 0) this.#set(target.name, { parameters: delimiters.length, body, delimiters });
        return true;
      }
      case "let": {
        this.skipSpaces();
        const target = this.#stack.pop();
        this.skipSpaces();
        if (isChar(this.#top(), "=")) this.#stack.pop();
        this.skipSpaces();
        const source = this.#stack.pop();
        if (target?.type === "command" && source) this.#set(target.name, (source.type === "command" && this.#macros.get(source.name)) || { parameters: 0, body: [source] });
        return true;
      }
      case "newenvironment": case "renewenvironment": {
        const target = textOf(this.argument());
        const parameters = Number(textOf(this.optional() ?? [])) || 0;
        const optional = this.optional();
        const [begin, end] = [this.argument(), this.argument()];
        if (name === "newenvironment") this.environments.set(target, { begin: { parameters, optional, body: begin }, end });
        return true;
      }
      case "newtheorem": case "spnewtheorem":
        this.theorems.add(textOf(this.argument()));
        this.optional(); this.argument(); this.optional();
        if (name === "spnewtheorem") { this.argument(); this.argument(); }
        return true;
      case "newif": {
        this.skipSpaces();
        const target = this.#stack.pop();
        if (target?.type === "command") this.#flags.set(target.name.slice(2), false);
        return true;
      }
      default: {
        const flag = /^(.+?)(true|false)$/.exec(name);
        if (!flag || !this.#flags.has(flag[1]!)) return false;
        this.#flags.set(flag[1]!, flag[2] === "true");
        return true;
      }
    }
  }

  #set(name: string, macro: Macro): void {
    // A macro that calls itself was meant to add to an older one.
    if (!KEPT.has(name) && !macro.body.some((t) => t.type === "command" && t.name === name)) this.#macros.set(name, macro);
  }

  /** What can't be worked out counts as false. */
  #condition(name: string): boolean {
    if (name === "fi") return true;
    if (name === "else") { this.#skipBranch(false); return true; }
    if (!/^if[a-zA-Z@]*$/.test(name) || name === "ifthenelse" || name === "iff") return false;
    if (!this.#flags.get(name.slice(2))) this.#skipBranch(true);
    return true;
  }

  #skipBranch(stopAtElse: boolean): void {
    for (let depth = 0; this.#stack.length > 0; ) {
      const token = this.#stack.pop()!;
      if (token.type !== "command") continue;
      if (token.name === "fi" && depth-- === 0) return;
      if (token.name === "else" && depth === 0 && stopAtElse) return;
      if (/^if[a-zA-Z@]*$/.test(token.name) && token.name !== "iff" && token.name !== "ifthenelse") depth++;
    }
  }
}

export function isChar(token: Token | undefined, char: string): boolean {
  return token?.type === "char" && token.char === char;
}

export function textOf(tokens: readonly Token[]): string {
  return tokens.map((t) => (t.type === "char" ? t.char : t.type === "space" ? " " : "")).join("").trim();
}

function same(a: Token | undefined, b: Token): boolean {
  return a !== undefined && a.type === b.type && (a.type !== "char" || a.char === (b as { char: string }).char) && (a.type !== "command" || a.name === (b as { name: string }).name);
}

function commandIn(tokens: readonly Token[]): string | undefined {
  const token = tokens.find((t) => t.type === "command");
  return token?.type === "command" ? token.name : undefined;
}

/**
 * The whole paper in one piece: the main file with the others put in where it asks for them.
 * Some sources come with the instructions of a journal, which are a paper too, so there can be several.
 */
export function papersIn(files: ReadonlyMap<string, string>): Token[][] {
  const active = /^(?!\s*%).*\\document(?:class|style)\b/m;
  const mains = [...files.values()].filter((text) => active.test(text) && /\\begin\s*\{document\}/.test(text));
  if (mains.length === 0) mains.push([...files.values()].sort((a, b) => b.length - a.length)[0] ?? "");
  const find = (name: string) => {
    const wanted = name.trim().replace(/^\.\//, "");
    return files.get(wanted) ?? files.get(`${wanted}.tex`) ?? [...files].find(([path]) => path.endsWith(`/${wanted}`) || path.endsWith(`/${wanted}.tex`))?.[1];
  };
  const insert = (text: string, depth: number): string => (depth > 6 ? text : text.replace(/\\(?:input|include|subfile)\b\s*(?:\{([^}]+)\}|([^\s{}\\]+))/g, (all, a: string | undefined, b: string | undefined, at: number) => {
    const isComment = /(?<!\\)%/.test(text.slice(text.lastIndexOf("\n", at) + 1, at));
    const found = isComment ? undefined : find(a ?? b ?? "");
    return isComment ? all : found === undefined ? "" : insert(found, depth + 1);
  }));
  return mains.map((main) => tokenize(insert(main, 0)));
}
