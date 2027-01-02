/** What a LaTeX source is made of, as far as its structure needs it. */
export type Token =
  | { type: "command"; name: string }
  | { type: "char"; char: string }
  | { type: "open" | "close" | "math" | "space" | "par" | "cell" }
  | { type: "parameter"; index: number };

const VERBATIM = /\\begin\{(verbatim\*?|lstlisting|minted|Verbatim|alltt|comment|filecontents\*?|CCSXML)\}[^]*?\\end\{\1\}/g;

/** Splits a source into tokens. Comments are dropped, and listings become the command `verbatim`. */
export function tokenize(source: string): Token[] {
  const text = withoutComments(source.replace(/\r\n?/g, "\n").replace(VERBATIM, "\\verbatim{}").replace(/\\verb\*?([^a-zA-Z\s*])(.*?)\1/g, "\\verbatimtext{}"));
  const out: Token[] = [];
  // A backslash at the end of a line is a space, and an empty line below it ends the paragraph all the same.
  const pattern = /\\([a-zA-Z@]+)\*?[ \t]*(?:\n(?![ \t]*\n)[ \t]*)?|\\([^\n]|\n(?![ \t]*\n)|)|#(\d)|([ \t]*\n[ \t]*\n\s*)|(\s+)|([^])/gu;
  for (const [all, word, symbol, parameter, par, space, char] of text.matchAll(pattern)) {
    if (word !== undefined) out.push({ type: "command", name: word });
    else if (symbol !== undefined) out.push(!symbol.trim() ? { type: "space" } : { type: "command", name: symbol });
    else if (parameter !== undefined) out.push({ type: "parameter", index: Number(parameter) });
    else if (par !== undefined) out.push({ type: "par" });
    else if (space !== undefined || char === "~") out.push({ type: "space" });
    else if (char === "{") out.push({ type: "open" });
    else if (char === "}") out.push({ type: "close" });
    else if (char === "$") out.push({ type: "math" });
    else if (char === "&") out.push({ type: "cell" });
    else out.push({ type: "char", char: char ?? all });
  }
  return out;
}

/** A comment takes the end of its line with it, but not an empty line below it, which ends the paragraph. */
function withoutComments(text: string): string {
  return text.split("\n").map((line) => {
    const at = /(?<!\\)(?:\\\\)*%/.exec(line);
    return at ? `${line.slice(0, at.index + at[0].length - 1)}\u0000` : `${line}\n`;
  }).join("").replace(/\u0000[ \t]*\n/g, "\n\n").replace(/\u0000[ \t]*/g, "");
}
