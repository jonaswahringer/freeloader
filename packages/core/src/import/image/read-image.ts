import type { Picture } from "../../format/schema.ts";
import { decodeText } from "../text/source.ts";
import { toBase64 } from "./base64.ts";

/** On the web, text is 16 pixels high unless a page says otherwise. */
export const TEXT_PIXELS = 16;

/** False for a size in pixels that is no number, or that nobody can have meant. */
export function isImageSize(pixels: number): boolean {
  return pixels > 0.01 && pixels < 1e6;
}

type Size = [width: number, height: number];

/** An image file as a picture in its own size. Undefined for other files and damaged ones. */
export function readImage(bytes: Uint8Array): Picture | undefined {
  const bitmap = bitmapSize(bytes);
  if (bitmap) {
    const [type, [width, height]] = bitmap;
    return width > 0 && height > 0 ? { type, data: toBase64(bytes), width: width / TEXT_PIXELS, height: height / TEXT_PIXELS } : undefined;
  }
  return readSvg(bytes);
}

function bitmapSize(bytes: Uint8Array): [Exclude<Picture["type"], "image/svg+xml">, Size] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const starts = (name: string, at = 0) => name.length + at <= bytes.length && [...name].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  if (starts("\x89PNG\r\n\x1a\n") && bytes.length >= 24) return ["image/png", [view.getUint32(16), view.getUint32(20)]];
  if (starts("GIF8") && bytes.length >= 10) return ["image/gif", [view.getUint16(6, true), view.getUint16(8, true)]];
  if (starts("\xff\xd8")) {
    const size = jpegSize(view);
    return size && ["image/jpeg", size];
  }
  if (starts("RIFF") && starts("WEBP", 8) && bytes.length >= 30) {
    const size = webpSize(view, String.fromCharCode(...bytes.subarray(12, 16)));
    return size && ["image/webp", size];
  }
  return undefined;
}

/** A JPEG is a row of segments; the one that starts the frame holds the size. */
function jpegSize(view: DataView): Size | undefined {
  let at = 2;
  while (at + 9 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return undefined;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) { at++; continue; } // padding
    const startsFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (startsFrame) return [view.getUint16(at + 7), view.getUint16(at + 5)];
    at += 2 + view.getUint16(at + 2);
  }
  return undefined;
}

function webpSize(view: DataView, kind: string): Size | undefined {
  const uint24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
  if (kind === "VP8X") return [uint24(24) + 1, uint24(27) + 1];
  if (kind === "VP8 ") return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
  if (kind === "VP8L") {
    const bits = view.getUint32(21, true);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return undefined;
}

function readSvg(bytes: Uint8Array): Picture | undefined {
  // Everything before the root element of an SVG is short.
  if (!/<svg[\s>]/.test(String.fromCharCode(...bytes.subarray(0, 4096)))) return undefined;
  let source: string;
  try {
    source = decodeText({ path: "", bytes });
  } catch {
    return undefined;
  }
  const root = /<svg(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?>/.exec(source);
  if (!root) return undefined;
  const attribute = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(root[0])?.[1]?.trim();
  const pixels = (value: string | undefined): number | undefined => Number(/^(\d*\.?\d+)(?:px)?$/.exec(value ?? "")?.[1]) || undefined;
  const box = attribute("viewBox")?.split(/[\s,]+/).map(Number);
  const [, , boxWidth = 0, boxHeight = 0] = box ?? [];
  const width = pixels(attribute("width"));
  const height = pixels(attribute("height"));
  // A size that is missing follows from the other one and the shape of the view box.
  const size: Size = boxWidth > 0 && boxHeight > 0
    ? [width ?? ((height ?? boxHeight) * boxWidth) / boxHeight, height ?? ((width ?? boxWidth) * boxHeight) / boxWidth]
    : [width ?? 0, height ?? 0];
  if (!size.every(isImageSize)) return undefined;
  // Without a view box an SVG is cut off instead of scaled.
  const data = box ? source : source.replace("<svg", `<svg viewBox="0 0 ${size[0]} ${size[1]}"`);
  return { type: "image/svg+xml", data, width: size[0] / TEXT_PIXELS, height: size[1] / TEXT_PIXELS };
}
