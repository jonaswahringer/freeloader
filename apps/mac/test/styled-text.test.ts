import assert from "node:assert/strict";
import { test } from "node:test";
import { importMarkdownFile } from "@freeloader/core";
import { chapterPieces } from "@freeloader/reader";
import { styledParagraphs } from "../src/reading/styled-text.ts";

const pieces = (markdown: string) => chapterPieces(importMarkdownFile({ path: "a.md", bytes: new TextEncoder().encode(markdown) }).chapters[0]!);

test("every piece becomes one paragraph with the same text, so offsets mean the same in both", () => {
  const all = pieces("# Title\n\nA **bold** and *italic* `code` line[^1].\n\n- one\n- two\n\n```\na\n\nb\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n[^1]: A note.\n");
  const paragraphs = styledParagraphs(all, 17);
  assert.deepEqual(paragraphs.map((p) => p.runs.map((r) => r.text).join("")), all.map((p) => p.text));
  assert.ok(paragraphs.every((p) => p.runs.length > 0), "an empty line still needs a font to have a height");
});

test("styles add up", () => {
  const [, paragraph] = styledParagraphs(pieces("# T\n\nplain ***both*** `code`"), 20);
  assert.deepEqual(paragraph!.runs.map(({ text, bold, italic, font }) => [text, bold, italic, font]), [
    ["plain ", undefined, undefined, "serif"], ["both", true, true, "serif"], [" ", undefined, undefined, "serif"], ["code", undefined, undefined, "mono"],
  ]);
});

test("links keep their address, also when only part of them is bold", () => {
  const [, paragraph] = styledParagraphs(pieces("# T\n\nsee [a **bold** link](https://example.com/) here"), 17);
  assert.deepEqual(paragraph!.runs.map(({ text, link }) => [text, link !== undefined]), [["see ", false], ["a ", true], ["bold", true], [" link", true], [" here", false]]);
});

test("a table row gets a column stop for every cell after the first", () => {
  const rows = styledParagraphs(pieces("# T\n\n| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 |"), 17).slice(1);
  assert.deepEqual(rows.map((r) => r.columns), [[227, 453], [227, 453]]);
});

test("a picture grows with the text, and a formula keeps its number beside it", () => {
  const picture = { type: "image/svg+xml", data: "<svg/>", width: 10, height: 2, ink: true } as const;
  const piece = { role: "equation", text: "", spans: [], depth: 0, startsBlock: true, keepWithNext: false, picture: { id: "p", description: "E = mc2" }, number: "(1.1)" } as const;
  const sizes = [17, 34].map((size) => styledParagraphs([piece], size, { p: picture })[0]!);
  assert.deepEqual(sizes[0]!.picture, { id: "p", description: "E = mc2", width: 170, height: 34, ink: true });
  assert.deepEqual([sizes[1]!.picture!.width, sizes[1]!.picture!.height], [340, 68]);
  assert.equal(sizes[0]!.number, "(1.1)");
});

test("a link that would open a file or an app is only text", () => {
  const links = (address: string) => styledParagraphs(pieces(`# T\n\nsee [this](${address})`), 17)[1]!.runs.flatMap(({ link }) => link ?? []);
  for (const address of ["file:///Applications/Calculator.app", "javascript:alert(1)", "smb://host/share", "x-apple.systempreferences:a", "FILE:///a"]) assert.deepEqual(links(address), [], address);
  for (const address of ["https://example.com/", "HTTP://example.com/", "mailto:a@example.com"]) assert.deepEqual(links(address), [address]);
});
