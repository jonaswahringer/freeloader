import { finishBook, type DraftChapter } from "../../format/draft.ts";
import { contentHash } from "../../format/hash.ts";
import type { Book, Diagnostic } from "../../format/schema.ts";
import { ImportError } from "../errors.ts";
import { imageFinder, type ReadFile } from "../image/find-image.ts";
import { firstTitle, headingCount, outlineBook, outlineChapter } from "../text/outline.ts";
import { anchorKey, decodeText, fileName, stem, type SourceFile } from "../text/source.ts";
import { IMPORTER_VERSION } from "../version.ts";
import { attribute, find, parseDocument, rawText, readTokens } from "./blocks.ts";

/** One page. `path` is its URL or its path in the book folder; links are resolved against it. */
export interface HtmlPage extends SourceFile {
  /** Overrides the page's own title, for example with the one from the site index. */
  title?: string;
}

export interface HtmlOptions {
  title?: string;
  author?: string;
  /** File name or address, kept in the book as its source. */
  name?: string;
  /** Gives the images beside the pages. */
  readFile?: ReadFile | undefined;
}

/** Turns one or more static pages, in reading order, into a book: a page is a chapter. */
export function importHtml(pages: readonly HtmlPage[], options: HtmlOptions = {}): Book {
  const chapters: DraftChapter[] = [];
  const diagnostics: Diagnostic[] = [];
  const findImage = imageFinder(options.readFile);
  let title = options.title;
  let author = options.author;
  for (const page of pages) {
    const document = parseDocument(decodeText(page));
    const main = find(document, (e) => e.tagName === "main") ?? soleArticle(document) ?? document;
    const byline = find(main, (e) => e.tagName === "p" && /\bauthor\b/i.test(attribute(e, "class") ?? ""));
    const meta = find(document, (e) => e.tagName === "meta" && attribute(e, "name")?.toLowerCase() === "author");
    author ??= squash(byline ? rawText(byline) : meta ? attribute(meta, "content") : undefined);
    if (byline) byline.parentNode?.childNodes.splice(byline.parentNode.childNodes.indexOf(byline), 1);

    const tokens = readTokens(main, page.path, findImage);
    const head = find(document, (e) => e.tagName === "title");
    const ownTitle = firstTitle(tokens) ?? squash(head ? rawText(head) : undefined) ?? stem(page.path);
    title ??= ownTitle;
    const address = anchorKey(page.path);
    if (pages.length === 1 && headingCount(tokens, 1) > 1) {
      title = options.title ?? squash(head ? rawText(head) : undefined) ?? ownTitle;
      chapters.push(...outlineBook(tokens, title));
      continue;
    }
    const chapter = outlineChapter(tokens, ownTitle, [address]);
    if (!chapter) {
      diagnostics.push({ code: "page.empty", severity: "warning", message: `"${fileName(page.path)}" has no readable text and was left out` });
      continue;
    }
    if (page.title) chapter.title = page.title;
    chapters.push(chapter);
  }
  if (!chapters.some((c) => c.sections.some((s) => s.blocks.length > 0))) {
    throw new ImportError("empty", "These pages have no readable text. Pages built by scripts in the browser can't be imported.");
  }
  return finishBook({
    title: title ?? "Untitled",
    author,
    source: { format: "html", name: options.name, contentHash: contentHash(pages.length === 1 ? pages[0]!.bytes : pages) },
    importer: { name: "html", version: IMPORTER_VERSION },
    chapters,
    diagnostics,
  });
}

function soleArticle(document: Parameters<typeof find>[0]) {
  const first = find(document, (e) => e.tagName === "article");
  let count = 0;
  find(document, (e) => { if (e.tagName === "article") count++; return false; });
  return count === 1 ? first : undefined;
}

function squash(text: string | undefined): string | undefined {
  return text?.replace(/\s+/g, " ").trim() || undefined;
}
