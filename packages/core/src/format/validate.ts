import { bookSchema, FORMAT_VERSION, type Block, type Book, type Item } from "./schema.ts";

export interface Problem {
  /** Where, as a path such as `chapters.0.sections.1.blocks.2`. */
  path: string;
  message: string;
}

export class InvalidBookError extends Error {
  readonly problems: readonly Problem[];
  constructor(problems: readonly Problem[]) {
    const first = problems[0];
    super(`Not a valid v${FORMAT_VERSION} book: ${first ? `${first.path || "book"}: ${first.message}` : "unknown problem"}`);
    this.name = "InvalidBookError";
    this.problems = problems;
  }
}

/** Every rule of the format: the shape first, then what a shape cannot express. */
export function validateBook(value: unknown): Problem[] {
  const parsed = bookSchema.safeParse(value);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  }
  return semanticProblems(parsed.data);
}

export function parseBook(value: unknown): Book {
  const version = (value as { formatVersion?: unknown } | null)?.formatVersion;
  if (typeof version === "number" && version !== FORMAT_VERSION && version !== 1) {
    throw new InvalidBookError([
      { path: "formatVersion", message: `version ${version} is not supported; this build reads 1 to ${FORMAT_VERSION}` },
    ]);
  }
  // Version 2 only added pictures, so every older book is a book without any.
  const book = version === 1 ? { ...(value as object), formatVersion: FORMAT_VERSION } : value;
  const problems = validateBook(book);
  if (problems.length > 0) throw new InvalidBookError(problems);
  return book as Book;
}

const SINGLE_ITEM = new Set<Block["kind"]>(["paragraph", "equation", "caption"]);
const WITH_PICTURE = new Set<Block["kind"]>(["equation", "caption"]);

function semanticProblems(book: Book): Problem[] {
  const problems: Problem[] = [];
  const add = (path: string, message: string) => problems.push({ path, message });

  const ids = new Set<string>();
  const claim = (path: string, id: string) => {
    if (ids.has(id)) add(path, `duplicate id ${id}`);
    ids.add(id);
  };
  const links: { path: string; target: string }[] = [];
  const pictures = new Set(Object.keys(book.pictures ?? {}));
  const shown = new Set<string>();

  claim("id", book.id);
  book.chapters.forEach((chapter, c) => {
    claim(`chapters.${c}`, chapter.id);
    chapter.sections.forEach((section, s) => {
      const at = `chapters.${c}.sections.${s}`;
      claim(at, section.id);
      if ((section.title === undefined) !== (section.level === 0)) {
        add(at, "level is 0 exactly when the section has no title");
      }
      section.blocks.forEach((block, b) => {
        const path = `${at}.blocks.${b}`;
        claim(path, block.id);
        checkBlock(block, path, add);
        if (block.picture !== undefined) {
          shown.add(block.picture);
          if (!pictures.has(block.picture)) add(path, `picture ${block.picture} does not exist`);
        }
        block.items.forEach((item, i) => {
          for (const span of item.spans ?? []) {
            if (span.type === "link" && span.target) links.push({ path: `${path}.items.${i}`, target: span.target });
          }
        });
      });
    });
  });
  for (const { path, target } of links) if (!ids.has(target)) add(path, `link target ${target} does not exist`);
  for (const id of pictures) if (!shown.has(id)) add(`pictures.${id}`, "no block shows this picture");
  return problems;
}

function checkBlock(block: Block, path: string, add: (path: string, message: string) => void): void {
  if (SINGLE_ITEM.has(block.kind) && block.items.length !== 1) add(path, `a ${block.kind} has exactly one item`);
  if (block.picture !== undefined && !WITH_PICTURE.has(block.kind)) add(path, "only an equation or a caption has a picture");
  if (block.language !== undefined && block.kind !== "code") add(path, "only code has a language");
  if (block.headerRows !== undefined) {
    if (block.kind !== "table") add(path, "only a table has headerRows");
    else if (block.headerRows > block.items.length) add(path, "more header rows than rows");
  }
  block.items.forEach((item, i) => checkItem(item, block, `${path}.items.${i}`, add));
}

function checkItem(item: Item, block: Block, path: string, add: (path: string, message: string) => void): void {
  if ((item.cells !== undefined) !== (block.kind === "table")) add(path, "cells belong to table rows, and every table row has them");
  const check = (name: string, r: { start: number; end: number }, allowEmpty: boolean) => {
    if (r.end > item.text.length) add(path, `${name} ends at ${r.end}, past the text (${item.text.length})`);
    else if (r.end < r.start || (!allowEmpty && r.end === r.start)) add(path, `${name} is empty or reversed`);
    else if (splitsPair(item.text, r.start) || splitsPair(item.text, r.end)) add(path, `${name} cuts a surrogate pair in half`);
  };
  if (item.depth !== undefined && block.kind !== "bulletList" && block.kind !== "numberedList") add(path, "only list items have a depth");
  let last = 0;
  for (const cell of item.cells ?? []) {
    check("cell", cell, true);
    if (cell.start < last) add(path, "cells overlap or are out of order");
    last = cell.end;
  }
  let lastStart = 0;
  for (const span of item.spans ?? []) {
    check(span.type, span, false);
    if (span.start < lastStart) add(path, "spans are not sorted by start");
    lastStart = span.start;
    if (span.type === "link" && (span.href === undefined) === (span.target === undefined)) {
      add(path, "a link has either href or target");
    }
  }
}

function splitsPair(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return false;
  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}
