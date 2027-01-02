import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreHeadings } from "../src/structure/headings.ts";
import { lettersOf } from "../src/structure/letters.ts";
import { papersIn } from "../src/structure/macros.ts";
import { locateAll, scoreOrder } from "../src/structure/order.ts";
import { readTex } from "../src/structure/read-tex.ts";
import { valueOf } from "../src/structure/share.ts";
import { scoreTables } from "../src/structure/tables.ts";

const SOURCE = String.raw`
\documentclass{article}
\newcommand{\be}{\begin{equation}} \newcommand{\ee}{\end{equation}}
\newcommand{\field}[2][wide]{the #1 field of #2}
\newtheorem{thm}{Theorem}
\begin{document}
\title{On made up papers}
\author{Nobody Inparticular}
\maketitle
\begin{abstract} We show that a paper nobody wrote can be read. \end{abstract}
\section{The first \emph{section}} \label{one}
This paragraph speaks of \field{sheep} and cites \cite{a,b}. % a comment
It goes on here\footnote{And has a note nobody should see in the text.} until it ends.

The second paragraph leads to a formula,
\be x^2 + y^2 = z^2 \ee
which is then explained in the same paragraph.
\iffalse This was never printed by anyone at all. \fi
\subsection{Lists, d\'eviations}
\begin{itemize}
\item The first entry of the list is short.
\item The second entry of the list is longer.
\end{itemize}
\begin{table}
\caption{Words in a caption are no running text.}
\begin{tabular}{|l|c|r|}
\hline Name & \multicolumn{2}{c|}{Size in $\mu$m} \\ \hline
Ant & $-1.5$ & 20 \\
Bee & 3 & \textbf{40} \\ \hline
\end{tabular}
\end{table}
\begin{thm} Every made up paper has a theorem in it. \end{thm}
\end{document}
Nothing after the end counts.`;

const key = readTex("made-up", papersIn(new Map([["main.tex", SOURCE]]))[0]!);
const said = key.units.map((u) => u.words.map((w) => (typeof w === "number" ? "·" : w)).join("").trim());

test("a LaTeX source gives headings, running text and tables", () => {
  assert.deepEqual(key.headings.map((h) => [h.level, h.title.join("").trim()]), [[1, "The first section"], [2, "Lists, déviations"]]);
  assert.deepEqual(said, [
    "We show that a paper nobody wrote can be read.",
    "This paragraph speaks of the wide field of sheep and cites ·. It goes on here until it ends.",
    "The second paragraph leads to a formula,",
    "which is then explained in the same paragraph.",
    "The first entry of the list is short.",
    "The second entry of the list is longer.",
    "· Every made up paper has a theorem in it.",
  ]);
  assert.deepEqual(key.units.map((u) => u.after), ["cut", "hard", "soft", "hard", "hard", "hard", "cut"]);
  assert.deepEqual(key.tables, [{ rows: [
    [{ column: 0, text: "Name" }, { column: 1, text: "Size in μm", columns: 2 }],
    [{ column: 0, text: "Ant" }, { column: 1, text: "-1.5" }, { column: 2, text: "20" }],
    [{ column: 0, text: "Bee" }, { column: 1, text: "3" }, { column: 2, text: "40" }],
  ] }]);
});

test("an empty line ends a paragraph, also below a comment or a backslash at the end of a line", () => {
  const source = ["One thought is here. % a comment", "", "Another one goes on % a comment", "in the next line. \\", "", "A third one.\\", "goes on as well."].join("\n");
  const { units } = readTex("made-up", papersIn(new Map([["main.tex", `\\documentclass{article}\\begin{document}\\section{Thoughts}\n${source}\\end{document}`]]))[0]!);
  assert.deepEqual(units.map((u) => u.words.join("").trim()), ["One thought is here.", "Another one goes on in the next line.", "A third one. goes on as well."]);
});

const flow = (...blocks: string[]) => {
  const breaks: number[] = [];
  let letters = "";
  for (const block of blocks) { breaks.push(letters.length); letters += lettersOf(block); }
  return { letters, breaks };
};
const order = (...blocks: string[]) => {
  const book = flow(...blocks);
  return valueOf(scoreOrder(key.units, book, locateAll(key.units, book.letters)));
};

test("text in the right order is right, whatever stands for the formulas", () => {
  const printed = said.map((t) => t.replace("·", "[1, 2]").replace("· E", "Theorem 1. E"));
  assert.equal(order(...printed), 1);
  assert.ok(order(printed[0]!, printed[1]!, printed[3]!, printed[2]!, ...printed.slice(4)) < 0.8, "two swapped");
  assert.ok(order(...printed.slice(0, 2), "A note that stands in the middle of the running text", ...printed.slice(2)) < 1, "something foreign");
  assert.ok(order(...printed.slice(0, 4), `${printed[4]} ${printed[5]}`, printed[6]!) < 1, "two entries in one");
  assert.ok(order(printed[0]!, printed[1]!.slice(0, 40), printed[1]!.slice(40), ...printed.slice(2)) < 1, "one cut in two");
  assert.ok(order(...printed.slice(0, 6)) < 1, "one left out");
  assert.ok(order(...printed, ...printed) < 0.7, "everything twice");
  assert.ok(order(printed.join(" ")) < 0.5, "everything in one");
});

test("headings need the right text and level, and made up ones cost", () => {
  const score = (...titles: [number, string][]) => valueOf(scoreHeadings(key.headings, key.neutral, titles.map(([level, text]) => ({ level, text, at: 0 })), []));
  assert.equal(score([1, "On made up papers"], [1, "Abstract"], [1, "1 The First Section"], [2, "1.1. Lists, déviations"], [1, "References"]), 1);
  assert.equal(score([1, "1 The first section"], [1, "1.1 Lists, déviations"]), 0.5);
  assert.equal(score([1, "1 The first section"], [1, "Nobody Inparticular"], [2, "1.1 Lists, déviations"]), 2 / 3);
  assert.equal(score([1, "1 The first section of two"], [2, "1.1 Lists, déviations"]), 1 / 3);
  const one = (title: string, printed: string) => valueOf(scoreHeadings([{ level: 1, title: [title], before: 0 }], [], [{ level: 1, text: printed, at: 0 }], []));
  assert.deepEqual([one("A method", "III. A METHOD"), one("A method", "III. METHOD"), one("Details", "A2 Details"), one("Details", "A.2. Details"), one("Details", "A.b Details"), one("Details", "IV. A. Details")], [1, 0, 1, 1, 1, 1]);
  const book = flow(...said);
  const standing = (...at: number[]) => valueOf(scoreHeadings(key.headings, [], key.headings.map((h, i) => ({ level: h.level, text: h.title.join(""), at: book.breaks[at[i]!]! })), locateAll(key.units, book.letters)));
  assert.equal(standing(1, 4), 1);
  assert.equal(standing(1, 1), 0.5, "before the text it should follow");
});

test("a table is worth the share of its cells that stand in their place", () => {
  const score = (...tables: string[][][]) => valueOf(scoreTables(key.tables, tables));
  const right = [["Name", "Size in µm", ""], ["Ant", "−1.5", "20"], ["Bee", "3", "40"]];
  assert.equal(score(right), 1);
  assert.equal(score([["Name", "", "Size in µm"], ...right.slice(1)]), 1);
  assert.equal(score(right.slice(1)), 6 / 8);
  assert.equal(score(right, [["x", "y"]]), 1 / 2);
  assert.ok(score([right[0]!, ["Ant −1.5", "20"], right[2]!]) < 0.8);
  assert.ok(score([right[0]!, ["Ant", "1.5", "20"], right[2]!]) < 1, "a sign is lost");
  assert.ok(score([...right, ["Cat", "4", "50"]]) < 0.8, "padded");
});

test("columns that are printed as one are one, and a cell the key can't read must still be there", () => {
  const [table] = readTex("t", papersIn(new Map([["t.tex", String.raw`\begin{document}\begin{tabular}{lr@{.}l} A & -0&67 \\ B & \multicolumn{2}{c}{\mystery{x}} \\ C & 12&5 \end{tabular}\end{document}`]]))[0]!).tables;
  assert.deepEqual(table!.rows[0], [{ column: 0, text: "A" }, { column: 1, text: "-0.67" }]);
  assert.equal(valueOf(scoreTables([table!], [[["A", "-0.67"], ["B", "?"], ["C", "12.5"]]])), 1);
  assert.equal(valueOf(scoreTables([table!], [[["A", "-0.67"], ["B", ""], ["C", "12.5"]]])), 5 / 6);
});

test("the names of columns can stand in braces or be a single sign", () => {
  const table = (names: string) => String.raw`\documentclass{article}\begin{document}\begin{deluxetable}{lc}\tablehead{${names}}\startdata Alpha & 100 \\ Beta & 200 \enddata\end{deluxetable}\end{document}`;
  for (const names of [String.raw`\colhead{X} & \colhead{Y}`, String.raw`\colhead X & \colhead Y`]) {
    const { tables } = readTex("names", papersIn(new Map([["main.tex", table(names)]]))[0]!);
    assert.deepEqual(tables[0]?.rows.map((row) => row.map((cell) => cell.text)), [["X", "Y"], ["Alpha", "100"], ["Beta", "200"]]);
  }
});
