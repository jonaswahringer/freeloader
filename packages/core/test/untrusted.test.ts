import assert from "node:assert/strict";
import { test } from "node:test";
import { blockText, importHtml, importMarkdownFile, parseBook, validateBook, type Book } from "../src/index.ts";
import { blocksOf, file, valid } from "./helpers.ts";
import { random, type Random } from "./random.ts";

/** Files from anywhere: made up at random, broken, or written to do harm. */
const SEEDS = Number(process.env["SEEDS"] ?? 500);

/** Letters and digits only, so that no format gives it a meaning, and different every time. */
const words = () => { let n = 0; return () => `w${++n}z`; };
const isInOrderOnce = (book: Book, expected: string[], source: string) => {
  const text = blocksOf(book).map(blockText).join("\n");
  // Terms with one meaning are joined by commas. Any other sign beside a word is another word stuck to it.
  assert.deepEqual(text.split(/[\s,]+/).filter(Boolean), expected, source);
};

function html(r: Random, word: () => string): string {
  const inline = (depth: number): string => r.times(1 + r.int(4), () => {
    const text = word();
    if (depth === 0 || r.int(3) > 0) return text;
    const tag = r.pick(["b", "i", "span", "code", "sup", "font", "u", "em", "a href='x.html#y'"]);
    return `${text} <${tag}>${inline(depth - 1)}</${tag.split(" ")[0]}>`;
  }).join(r.pick([" ", "\n", "&nbsp;", "<br>", "<!-- comment -->  "]));
  const list = (depth: number): string => {
    const tag = r.pick(["ul", "ol"]);
    const entry = () => r.pick([
      () => `<li>${flow(depth - 1)}</li>`, () => `<li>${inline(1)}`, () => inline(1), () => `<p>${inline(1)}</p>`,
      () => `<div><li>${inline(1)}</li></div>`, () => (depth > 0 ? list(depth - 1) : word()),
    ])();
    return `<${tag}>${r.times(1 + r.int(4), entry).join(" ")}</${tag}>`;
  };
  const table = (depth: number): string => {
    const cell = () => (depth > 0 && r.int(4) === 0 ? table(depth - 1) : r.pick([inline(1), `<p>${inline(0)}</p><p>${inline(0)}</p>`, `<ul><li>${word()}</li><li>${word()}</li></ul>`]));
    return `<table>${r.times(1 + r.int(3), () => `<tr>${r.times(1 + r.int(3), () => `<td>${cell()}</td>`).join("")}</tr>`).join("")}</table>`;
  };
  const definitions = () => `<dl>${r.times(1 + r.int(4), () => r.pick([
    () => `<dt>${inline(1)}</dt>`, () => `<dd>${inline(1)}</dd>`, () => `<dd><pre>${word()}\n${word()}</pre></dd>`, () => inline(1), () => `<p>${word()}</p>`, () => `<div><dt>${word()}</dt><dd>${word()}</dd></div>`,
  ])()).join("\n")}</dl>`;
  const flow = (depth: number): string => r.times(1 + r.int(3), () => r.pick([
    () => `<p>${inline(2)}</p>`, () => inline(2), () => `<pre>${word()}\n  ${word()}</pre>`,
    () => (depth > 0 ? list(depth - 1) : word()), () => (depth > 0 ? table(depth - 1) : word()), definitions,
    () => (depth > 0 ? `<${r.pick(["div", "blockquote", "aside", "section", "center"])}>${flow(depth - 1)}` : word()),
    () => `<figure><p>${word()}</p><figcaption>${word()}</figcaption></figure>`,
  ])()).join(" ");
  return `<body>${flow(3)}</body>`;
}

test("no word of an HTML page is lost, doubled, moved or joined to the next, however badly it is written", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const source = html(random(seed), words());
    // Tables inside paragraphs and the like are put in order by the HTML rules, not by the importer.
    const expected = source.match(/w\d+z/g)!;
    const book = valid(importHtml([file("page.html", source)]));
    isInOrderOnce(book, expected, `seed ${seed}: ${source}`);
  }
});

test("no word of a Markdown file is lost, doubled or moved", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = random(seed);
    const word = words();
    const text = () => r.times(1 + r.int(5), () => r.pick([word(), word(), `**${word()}**`, `*${word()} ${word()}*`, `\`${word()}\``, `[${word()}](x.md)`, `<b>${word()}</b>`])).join(" ");
    const block = (depth: number): string => r.pick([
      text, text, () => `\`\`\`\n${word()}\n\n  ${word()}\n\`\`\``, () => "---", () => `${text()}\n${text()}`,
      () => r.times(1 + r.int(4), () => `- ${depth > 0 ? block(depth - 1).replaceAll("\n", "\n  ") : text()}`).join("\n"),
      () => r.times(1 + r.int(3), (i) => `${i + 1}. ${text()}`).join("\n"),
      () => `> ${(depth > 0 ? block(depth - 1) : text()).replaceAll("\n", "\n> ")}`,
      () => `| ${word()} | ${word()} |\n| - | - |\n| ${word()} |\n| ${word()} | ${word()} |`,
      () => `<div>${word()} <b>${word()}</b></div>`,
    ])();
    const source = [text(), ...r.times(1 + r.int(8), () => block(2))];
    if (r.int(2)) source.unshift("---");
    const joined = source.join("\n\n");
    isInOrderOnce(valid(importMarkdownFile(file("book.md", joined))), joined.match(/w\d+z/g)!, `seed ${seed}: ${joined}`);
  }
});

test("arbitrary characters give a valid book or an ImportError", () => {
  const signs = ["<", ">", "</", "/>", "&", "&#0;", "&#x110000;", "\"", "'", "=", "[", "]", "(", ")", "!", "`", "```", "*", "_", "|", "-", "---\n", "\n", "\n\n", "\t", " ", "#", "# ", "> ", "- ", "1. ", ":", "[^1]", "[^1]: ", "p", "li", "table", "td", "img src=x", "a href=", "😀", "\ud83d", "\0", "\u202e", "~~", "\\", "<!--", "]]>", "<svg", "<math"];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = random(seed);
    const source = r.times(1 + r.int(60), () => r.pick(signs)).join("");
    for (const read of [() => importHtml([file("a.html", source)]), () => importMarkdownFile(file("a.md", source))]) {
      try {
        assert.deepEqual(validateBook(read()), [], `seed ${seed}: ${JSON.stringify(source)}`);
      } catch (error) {
        assert.equal((error as Error).name, "ImportError", `seed ${seed}: ${JSON.stringify(source)}: ${(error as Error).message}`);
      }
    }
  }
});

test("a very long paragraph with much bold and italic text opens at once", () => {
  const began = performance.now();
  const book = valid(importHtml([file("a.html", `<p>${"<b>one</b> two <i>three</i>\n".repeat(5000)}</p> ${"<b>one</b> two ".repeat(5000)}`)]));
  const [first] = blocksOf(book);
  assert.equal(first!.items[0]!.spans!.length, 10_000);
  const spent = performance.now() - began;
  assert.ok(spent < 5000, `took ${Math.round(spent)} ms`);
});

test("a book with an id that could be a path is refused, as apps name files by it", () => {
  const book = JSON.parse(JSON.stringify(importMarkdownFile(file("a.md", "text")))) as Book;
  const picture = { type: "image/png", data: "AA==", width: 1, height: 1 };
  const withPicture = (id: string) => {
    const copy = structuredClone(book) as unknown as { pictures: unknown; chapters: { sections: { blocks: unknown[] }[] }[] };
    copy.chapters[0]!.sections[0]!.blocks.push({ id: "b_1", kind: "caption", items: [{ text: "" }], picture: id });
    copy.pictures = Object.fromEntries([[id, picture]]);
    return copy;
  };
  parseBook(withPicture("p_1"));
  for (const id of [".", "..", "../library", "a/b", "a\\b", "/etc", "a.json", "%2e%2e", "a b", ""]) {
    assert.throws(() => parseBook({ ...book, id }), { name: "InvalidBookError" }, `book ${id}`);
    assert.throws(() => parseBook(withPicture(id)), { name: "InvalidBookError" }, `picture ${id}`);
  }
});
