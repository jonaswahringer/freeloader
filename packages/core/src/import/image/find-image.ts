import { utf8ToBytes } from "@noble/hashes/utils.js";
import type { Picture } from "../../format/schema.ts";
import { isExternal, resolveReference } from "../text/source.ts";
import { fromBase64 } from "./base64.ts";
import { isImageSize, readImage, TEXT_PIXELS } from "./read-image.ts";

/** Gives a file that lies beside the text, or undefined. `path` is relative to the book folder, with `/`. */
export type ReadFile = (path: string) => Uint8Array | undefined;

/**
 * The image that the file at `base` refers to. `width` is the one the page asks for, in
 * pixels. Undefined when the image is on the web, missing, or of an unknown type.
 */
export type FindImage = (base: string, reference: string, width?: number) => Picture | undefined;

export function imageFinder(readFile: ReadFile = () => undefined): FindImage {
  // Read once, also when it is shown on every page.
  const read = new Map<string, Picture | undefined>();
  const beside = (path: string): Picture | undefined => {
    if (!read.has(path)) {
      const bytes = readFile(path);
      read.set(path, bytes && readImage(bytes));
    }
    return read.get(path);
  };
  return (base, reference, width) => {
    const path = /^data:/i.test(reference) ? undefined : pathBeside(base, reference);
    const picture = path === undefined ? fromDataAddress(reference) : beside(path);
    if (!picture || width === undefined || !isImageSize(width)) return picture;
    const wanted = width / TEXT_PIXELS;
    return { ...picture, width: wanted, height: (picture.height * wanted) / picture.width };
  };
}

/** An image this low stands in a line of text, like an icon or a badge. */
export function isIcon(picture: Picture): boolean {
  return picture.height <= 2;
}

/** Undefined for an address on the web, and for one that leads out of the book's folder. */
function pathBeside(base: string, reference: string): string | undefined {
  const address = resolveReference(base, reference);
  if (isExternal(address)) return undefined;
  const path = unescapePath(address.replace(/[?#].*$/s, ""));
  return path === "" || path.startsWith("/") || path.split("/").includes("..") ? undefined : path;
}

function unescapePath(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

function fromDataAddress(address: string): Picture | undefined {
  const [, parameters = "", data = ""] = /^data:([^,]*),(.*)$/is.exec(address) ?? [];
  const bytes = /;\s*base64\s*$/i.test(parameters) ? fromBase64(unescapePath(data)) : utf8ToBytes(unescapePath(data));
  return bytes && readImage(bytes);
}
