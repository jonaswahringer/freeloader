import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { blockText, importHtml, readSiteIndex } from "../src/index.ts";
import { blocksOf, file, spansOf, valid } from "./helpers.ts";

const read = (html: string) => valid(importHtml([file("https://site.example/book/one.html", html)]));
const fixture = (path: string) => ({ path, bytes: readFileSync(new URL(`../../../Tools/HTMLFixtures/AOSA/${path}`, import.meta.url)) });

test("the fixture article", () => {
  const book = valid(importHtml([fixture("v2/distsys.html")]));
  assert.equal(book.title, "Scalable Web Architecture and Distributed Systems");
  assert.equal(book.author, "Kate Matsudaira");
  assert.deepEqual(book.chapters[0]!.sections.map((s) => s.title), [undefined, "1.1. Principles", "Latency"]);
  assert.deepEqual(blocksOf(book).map((b) => b.kind), ["paragraph", "paragraph", "quote", "bulletList", "numberedList", "code", "caption", "table"]);
  assert.ok(!JSON.stringify(book).includes("buy another copy"));
});

test("the fixture site index lists chapters by volume, without authors or other sites", () => {
  assert.deepEqual(readSiteIndex(fixture("index.html")).volumes, [
    { title: "AOSA Volume 1", pages: [{ title: "Pipes and Filters", url: "v1/pipe.html" }] },
    { title: "AOSA Volume 2", pages: [{ title: "Scalable Web Architecture and Distributed Systems", url: "v2/distsys.html" }] },
  ]);
  assert.deepEqual(readSiteIndex(fixture("v2/distsys.html")).volumes, []);
});

test("P-02: nested lists keep the outer items and read the inner ones once", () => {
  const [block, ...rest] = blocksOf(read("<ul><li>outer<ol><li>one</li><li>two</li></ol></li><li>last</li></ul>"));
  assert.equal(rest.length, 0);
  assert.deepEqual(block!.items.map((i) => [i.depth ?? 0, i.marker, i.text]), [[0, "•", "outer"], [1, "1.", "one"], [1, "2.", "two"], [0, "•", "last"]]);
});

test("P-07: an unclosed tag in a menu does not swallow the page", () => {
  assert.deepEqual(blocksOf(read("<nav><ul><li><a href=x>Menu<div></nav><p>The text.</p>")).map(blockText), ["The text."]);
});

test("P-08: entities are decoded once", () => {
  assert.equal(blockText(blocksOf(read("<p>&amp;lt; is how &lt; is written&nbsp;&mdash; &#8220;so&#8221;</p>"))[0]!), "&lt; is how < is written — “so”");
});

test("text without paragraph tags, inline styles and links between pages", () => {
  const book = valid(importHtml([
    file("https://site.example/a.html", `<title>A</title><div>Loose <em>text</em> and<br>a <a href="b.html#x">jump</a>, <a href="/c.html">elsewhere</a></div>`),
    file("https://site.example/b.html", `<h1>B</h1><h3 id="x">Deep</h3><p>H<sub>2</sub>O</p>`),
  ]));
  const [first, second] = blocksOf(book);
  assert.equal(blockText(first!), "Loose text and a jump, elsewhere");
  assert.deepEqual(spansOf(first!), ["emphasis:text", "link:jump", "link:elsewhere"]);
  const links = first!.items[0]!.spans!.flatMap((s) => (s.type === "link" ? [s.target ?? s.href] : []));
  assert.deepEqual(links, [book.chapters[1]!.sections[0]!.id, "https://site.example/c.html"]);
  assert.deepEqual(spansOf(second!), ["subscript:2"]);
});

test("definitions, boxes, code language and layout tables", () => {
  const blocks = blocksOf(read(`<dl><dt>Term</dt><dd>Meaning.</dd></dl><div class="note"><h4>Note</h4><p>Mind.</p></div>
    <pre><code class="language-ts">a

  b</code></pre><table><tr><td><p>Just</p><p>layout</p></td></tr></table>`));
  assert.deepEqual(blocks.map((b) => [b.kind, b.label ?? b.language, blockText(b)]), [
    ["paragraph", undefined, "Term Meaning."], ["box", "Note", "Mind."], ["code", "ts", "a\n\n  b"], ["paragraph", undefined, "Just"], ["paragraph", undefined, "layout"],
  ]);
  assert.deepEqual(spansOf(blocks[0]!), ["strong:Term"]);
});

test("a page built by scripts is refused", () => {
  assert.throws(() => read("<div id=root></div><script>render()</script>"), /no readable text/);
});

test("text that stands in a list outside its entries continues the entry before it", () => {
  const [list] = blocksOf(valid(importHtml([file("a.html", "<ol>Before <b>all</b><li>one</li>loose<p>text</p><div><li>two</li></div></ol>")])));
  assert.deepEqual(list!.items.map((i) => [i.marker, i.text]), [[undefined, "Before all"], ["1.", "one"], [undefined, "loose"], [undefined, "text"], ["2.", "two"]]);
});

test("a numbered list starts where the page says, also at 0", () => {
  const markers = (source: string) => blocksOf(valid(importHtml([file("a.html", source)])))[0]!.items.map((i) => i.marker);
  assert.deepEqual(markers(`<ol start="0"><li>a</li><li>b</li><li value="0">c</li></ol>`), ["0.", "1.", "0."]);
  assert.deepEqual(markers(`<ol start="x"><li>a</li><li value="7">b</li></ol>`), ["1.", "7."]);
});

test("a table that only gives a page its frame keeps the headings and code in it", () => {
  const book = valid(importHtml([file("a.html", "<table><tr><td><h1>Title</h1><p>One</p><pre>a\n  b</pre></td></tr></table>")]));
  assert.equal(book.title, "Title");
  assert.deepEqual(blocksOf(book).map((b) => [b.kind, blockText(b)]), [["paragraph", "One"], ["code", "a\n  b"]]);
});

test("cells of a table inside a table stay apart", () => {
  const [table] = blocksOf(valid(importHtml([file("a.html", "<table><tr><td>a</td><td><table><tr><td>b</td><td>c</td></tr><tr><td>d</td></tr></table></td></tr></table>")])));
  assert.equal(blockText(table!), "a\tb c d");
});

test("a list entry with thousands of styled words is read as fast as a paragraph", { timeout: 3000 }, () => {
  const [list] = blocksOf(read(`<ul><li>${"<b>one</b> two <i>three</i> ".repeat(5000)}</li></ul>`));
  assert.equal(list!.items[0]!.spans!.length, 10_000);
});

test("an empty list entry doesn't give its number to the text after it", () => {
  const [list] = blocksOf(read("<ol><li></li>loose<li>two</li></ol>"));
  assert.deepEqual(list!.items.map((i) => [i.marker, i.text]), [[undefined, "loose"], ["2.", "two"]]);
});
