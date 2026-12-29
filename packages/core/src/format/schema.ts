import { z } from "zod";

/**
 * The book format: the contract between the importers, the apps and the relay.
 * This file is the single source for the TypeScript types, the runtime checks
 * and `schema/book.schema.json`. The prose version is docs/book-format.md.
 */
export const FORMAT_VERSION = 2;

/** Offsets are UTF-16 code units: what `String.length` counts in JavaScript and Kotlin. */
const offset = z.number().int().min(0);
const range = { start: offset, end: offset };
/** Apps name files and folders by these, so they can't be a path. */
const fileSafeId = z.string().regex(/^[A-Za-z0-9_-]+$/);

const styleSpan = z.strictObject({
  type: z.enum(["strong", "emphasis", "code", "superscript", "subscript"]),
  ...range,
});
/** The printed marker of a footnote; `label` equals the `marker` of the note it points to. */
const noteRefSpan = z.strictObject({ type: z.literal("noteRef"), ...range, label: z.string().min(1) });
/** Exactly one of `href` (outside the book) and `target` (an id inside the book). */
const linkSpan = z.strictObject({
  type: z.literal("link"),
  ...range,
  href: z.string().min(1).optional(),
  target: z.string().min(1).optional(),
});
export const spanSchema = z.discriminatedUnion("type", [styleSpan, noteRefSpan, linkSpan]);

export const itemSchema = z.strictObject({
  text: z.string(),
  marker: z.string().min(1).optional(),
  /** Lists only: how deep the item is nested. Missing at the outer level. */
  depth: z.number().int().min(1).optional(),
  spans: z.array(spanSchema).optional(),
  /** Table rows only: the cells, as ranges into `text`. */
  cells: z.array(z.strictObject(range)).optional(),
});

export const BLOCK_KINDS = [
  "paragraph", "bulletList", "numberedList", "quote", "box", "code",
  "verse", "equation", "caption", "table", "footnote",
] as const;

export const blockSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.enum(BLOCK_KINDS),
  items: z.array(itemSchema).min(1),
  label: z.string().min(1).optional(),
  /** Code only. */
  language: z.string().min(1).optional(),
  /** Table only: how many leading rows are headers. */
  headerRows: z.number().int().min(0).optional(),
  /** 1-based page the block starts on, for paged sources. */
  page: z.number().int().min(1).optional(),
  /**
   * Captions and equations only: a key in the book's `pictures`. It stands above
   * its caption. An equation is drawn as its picture; the text is only what can
   * be read out of the source.
   */
  picture: z.string().min(1).optional(),
});

export const PICTURE_TYPES = ["image/svg+xml", "image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export const pictureSchema = z.strictObject({
  type: z.enum(PICTURE_TYPES),
  /** The source of an SVG, or the bytes of any other picture in base64. */
  data: z.string().min(1),
  /** In multiples of the text size, so a picture grows with the text around it. */
  width: z.number().positive(),
  height: z.number().positive(),
  /** Nothing but black on no background, so a reader can draw it in the colour of its text. */
  ink: z.literal(true).optional(),
});

export const sectionSchema = z.strictObject({
  id: z.string().min(1),
  /** Missing for the text between a chapter title and its first heading. */
  title: z.string().min(1).optional(),
  /** 1 is the largest tier below the chapter; 0 for an untitled section. */
  level: z.number().int().min(0).max(6),
  blocks: z.array(blockSchema),
});

export const chapterSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  /** "front" marks title page and contents, which a reader normally skips. */
  role: z.enum(["front", "body"]),
  sections: z.array(sectionSchema).min(1),
});

export const diagnosticSchema = z.strictObject({
  code: z.string().min(1),
  severity: z.enum(["info", "warning"]),
  message: z.string().min(1),
  page: z.number().int().min(1).optional(),
  count: z.number().int().min(0).optional(),
});

export const sourceSchema = z.strictObject({
  format: z.enum(["pdf", "markdown", "html"]),
  /** SHA-256 of the source bytes. The same source always gives the same hash. */
  contentHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  name: z.string().min(1).optional(),
});

export const bookSchema = z.strictObject({
  formatVersion: z.literal(FORMAT_VERSION),
  id: fileSafeId,
  title: z.string().min(1),
  author: z.string().min(1).optional(),
  source: sourceSchema,
  importer: z.strictObject({ name: z.string().min(1), version: z.string().min(1) }),
  chapters: z.array(chapterSchema).min(1),
  /** By id. Missing in a book without pictures. */
  pictures: z.record(fileSafeId, pictureSchema).optional(),
  diagnostics: z.array(diagnosticSchema),
});

export type Span = z.infer<typeof spanSchema>;
export type Item = z.infer<typeof itemSchema>;
export type BlockKind = (typeof BLOCK_KINDS)[number];
export type Block = z.infer<typeof blockSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type Chapter = z.infer<typeof chapterSchema>;
export type Picture = z.infer<typeof pictureSchema>;
export type Diagnostic = z.infer<typeof diagnosticSchema>;
export type BookSource = z.infer<typeof sourceSchema>;
export type Book = z.infer<typeof bookSchema>;

/** The published JSON Schema, for readers that are not TypeScript. */
export function bookJsonSchema(): unknown {
  return z.toJSONSchema(bookSchema, { target: "draft-2020-12" });
}
