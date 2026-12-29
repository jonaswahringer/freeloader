import { finishBook, type DraftChapter } from "../../format/draft.ts";
import { contentHash } from "../../format/hash.ts";
import type { Book, Diagnostic } from "../../format/schema.ts";
import { ImportError } from "../errors.ts";
import { imageFinder, type FindImage, type ReadFile } from "../image/find-image.ts";
import { firstTitle, outlineBook, outlineChapter, type Token } from "../text/outline.ts";
import { anchorKey, decodeText, fileName, stem, type SourceFile } from "../text/source.ts";
import { IMPORTER_VERSION } from "../version.ts";
import { markdownTokens } from "./blocks.ts";
import { chapterFiles, isMarkdownFile } from "./order.ts";

export interface MarkdownOptions {
  /** File or folder name: the title of last resort, and kept in the book as its source. */
  name?: string;
}

interface Document {
  path: string;
  title: string | undefined;
  author: string | undefined;
  tokens: Token[];
}

/** One Markdown file that is a whole book. `readFile` gives the images beside it. */
export function importMarkdownFile(file: SourceFile, options: MarkdownOptions & { readFile?: ReadFile | undefined } = {}): Book {
  const document = read(file, imageFinder(options.readFile));
  const title = document.title ?? firstTitle(document.tokens) ?? stem(file.path);
  const chapters = outlineBook(document.tokens, title);
  chapters[0]?.anchors?.push(anchorKey(file.path));
  requireText(chapters, `"${fileName(file.path)}" has no readable text.`);
  return finishBook({
    title,
    author: document.author,
    source: { format: "markdown", name: options.name ?? fileName(file.path), contentHash: contentHash(file.bytes) },
    importer: { name: "markdown", version: IMPORTER_VERSION },
    chapters,
    diagnostics: [],
  });
}

/** A folder of Markdown files, one chapter each. Pass every file, also the images; what is not used is ignored. */
export function importMarkdownFolder(files: readonly SourceFile[], options: MarkdownOptions = {}): Book {
  const byPath = new Map(files.map((f) => [f.path, f.bytes]));
  const findImage = imageFinder((path) => byPath.get(path));
  const documents = chapterFiles(files).map((file) => read(file, findImage));
  const diagnostics: Diagnostic[] = [];
  const chapters: DraftChapter[] = [];
  for (const document of documents) {
    const chapter = outlineChapter(document.tokens, document.title ?? stem(document.path), [anchorKey(document.path)]);
    if (chapter) chapters.push(document.title ? { ...chapter, title: document.title } : chapter);
    else diagnostics.push({ code: "file.empty", severity: "warning", message: `"${document.path}" has no readable text and was left out` });
  }
  requireText(chapters, "This folder has no readable Markdown files.");
  const readme = documents.find((d) => stem(d.path).toLowerCase() === "readme");
  return finishBook({
    title: readme?.title ?? (readme && firstTitle(readme.tokens)) ?? options.name ?? chapters[0]!.title,
    author: readme?.author ?? documents.find((d) => d.author)?.author,
    source: { format: "markdown", name: options.name, contentHash: contentHash(files.filter((f) => isMarkdownFile(f.path) || /\.ya?ml$/i.test(f.path))) },
    importer: { name: "markdown", version: IMPORTER_VERSION },
    chapters,
    diagnostics,
  });
}

function requireText(chapters: readonly DraftChapter[], message: string): void {
  if (!chapters.some((c) => c.sections.some((s) => s.blocks.length > 0))) throw new ImportError("empty", message);
}

/**
 * YAML between two lines of dashes. It opens with a name or a comment, and every line at
 * the margin looks like YAML; anything else is text between two lines drawn across the page.
 */
const FRONT_MATTER = /^---[ \t]*\n((?:[ \t]*\n)*(?=#|["']?[\w-]+["']?[ \t]*:\s)(?:(?=[\s#\-\]}]|[^\n]*:\s)[^\n]*\n)*?)?(?:---|\.\.\.)[ \t]*(?:\n|$)/;

function read(file: SourceFile, findImage: FindImage): Document {
  const text = decodeText(file);
  const front = FRONT_MATTER.exec(text);
  const field = (name: string): string | undefined => {
    const value = new RegExp(`^${name}:[ \\t]*(.+)$`, "im").exec(front?.[1] ?? "")?.[1]?.trim();
    // After ">" or "|" the value stands on the lines below, which is more YAML than is read here.
    if (value === undefined || /^[>|][+-]?\d?[+-]?$/.test(value)) return undefined;
    return value.replace(/^(["'])(.*)\1$/, "$2") || undefined;
  };
  return {
    path: file.path,
    title: field("title"),
    author: field("author"),
    tokens: markdownTokens(front ? text.slice(front[0].length) : text, file.path, findImage),
  };
}
