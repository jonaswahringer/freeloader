import { ImportError } from "../errors.ts";

/** One text file of a book. `path` is relative to the book folder, with `/`. */
export interface SourceFile {
  path: string;
  bytes: Uint8Array;
}

interface Utf8Decoder {
  decode(bytes: Uint8Array): string;
}
/** Part of every runtime the core targets, but of no plain ECMAScript type library. */
const { TextDecoder } = globalThis as unknown as {
  TextDecoder: new (label: string, options: { fatal: boolean }) => Utf8Decoder;
};

export function decodeText(file: SourceFile): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(file.bytes).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  } catch {
    throw new ImportError("encoding", `"${fileName(file.path)}" is not UTF-8 text.`);
  }
}

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function stem(path: string): string {
  return fileName(path).replace(/\.[^.]+$/, "");
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export function isExternal(reference: string): boolean {
  return SCHEME.test(reference) || reference.startsWith("//");
}

/** Resolves a relative reference against the file or URL it was found in. */
export function resolveReference(base: string, reference: string): string {
  if (SCHEME.test(reference)) return reference;
  const [, origin = "", basePath = ""] = /^([a-z][a-z0-9+.-]*:(?:\/\/[^/?#]*)?)?([^?#]*)/i.exec(base) ?? [];
  if (reference.startsWith("//")) return `${origin.replace(/\/\/.*$/, "")}${reference}`;
  if (reference === "" || reference.startsWith("#")) return origin + basePath + reference;
  const [, path = "", tail = ""] = /^([^?#]*)(.*)$/s.exec(reference) ?? [];
  if (path === "") return origin + basePath + tail;
  const joined = path.startsWith("/") ? path : basePath.slice(0, basePath.lastIndexOf("/") + 1) + path;
  const out: string[] = [];
  for (const part of joined.split("/")) {
    if (part === "..") { if (out.length > 0 && out[out.length - 1] !== "") out.pop(); }
    else if (part !== ".") out.push(part);
  }
  return origin + out.join("/") + tail;
}

/** Links are written with other capitals and escapes than file names more often than not. */
export function anchorKey(address: string): string {
  let plain = address;
  try { plain = decodeURIComponent(address); } catch { /* keep a malformed escape as written */ }
  return plain.toLowerCase();
}
