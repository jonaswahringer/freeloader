import assert from "node:assert/strict";
import { test } from "node:test";
import { ImportError, InvalidBookError, type PdfEngine } from "@freeloader/core";
import { openBookFile, openFile, tapAction, UnsupportedFileError } from "../src/index.ts";
import { markdownBook } from "./helpers.ts";

const file = (path: string, text: string) => ({ path, bytes: new TextEncoder().encode(text) });

test("files open by their extension", () => {
  assert.equal(openBookFile(file("a.MD", "# Hello\n\ntext")).title, "Hello");
  assert.equal(openBookFile(file("a.html", "<h1>Hi</h1><p>text</p>")).title, "Hi");
  const book = markdownBook("# Saved\n\ntext");
  assert.deepEqual(openBookFile(file("a.json", JSON.stringify(book))), book);
});

test("a file that can't be opened says why", () => {
  assert.throws(() => openBookFile(file("a.pdf", "%PDF")), UnsupportedFileError);
  assert.throws(() => openBookFile(file("noext", "x")), UnsupportedFileError);
  assert.throws(() => openBookFile(file("a.json", "{oops")), ImportError);
  assert.throws(() => openBookFile(file("a.json", "{}")), InvalidBookError);
});

test("the page has three tap zones", () => {
  assert.deepEqual([0, 199, 200, 399, 400, 599].map((x) => tapAction(x, 600)), ["back", "back", "menu", "menu", "forward", "forward"]);
});

test("with a PDF engine, PDFs open too", async () => {
  const engine: PdfEngine = {
    open: async () => {
      throw new ImportError("password", "locked");
    },
  };
  await assert.rejects(openFile(file("a.PDF", ""), engine), { code: "password" });
  assert.equal((await openFile(file("a.md", "# Hello\n\ntext"), engine)).title, "Hello");
});
