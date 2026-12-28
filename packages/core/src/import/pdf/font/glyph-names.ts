import { STANDARD_NAMES } from "./standard-names.ts";

/**
 * What a font program calls its letters, by their number in the font, or undefined when it doesn't
 * say. The signs of mathematics have no character code a reader could rely on, but in the
 * fonts TeX uses they have names: "summationdisplay", "parenleftbigg".
 */
export function glyphNames(program: Uint8Array): readonly string[] | undefined {
  try {
    if (isCff(program)) return cffNames(program);
    const table = openTypeTable(program, "CFF ");
    return table ? cffNames(table) : type1Names(program);
  } catch (error) {
    // A damaged font ends early. Its letters are drawn all the same, only without names.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

// MARK: Type 1

/** The outlines are encrypted, each with its name in front of it: "/alpha 121 RD ...". */
function type1Names(program: Uint8Array): readonly string[] | undefined {
  const start = indexOf(program, "eexec", 0);
  if (start < 0) return undefined;
  // One line end follows the word. The first four letters of the encrypted part are noise.
  let from = start + 5;
  while (isSpace(program[from])) from++;
  const text = decrypt(program.subarray(from));
  const names: string[] = [];
  let at = indexOf(text, "/CharStrings", 0);
  if (at < 0) return undefined;
  for (at += 12; at < text.length; ) {
    while (at < text.length && text[at] !== SLASH && !startsWith(text, "end", at)) at++;
    if (text[at] !== SLASH) break;
    const [name, afterName] = word(text, at + 1);
    const [length, afterLength] = word(text, afterName + 1);
    const [, afterCommand] = word(text, afterLength + 1);
    if (!/^\d+$/.test(length)) return undefined;
    names.push(name);
    at = afterCommand + 1 + Number(length);
  }
  return names.length > 0 ? withMissingFirst(names) : undefined;
}

/** Letter 0 is the box for missing letters. A font that has it elsewhere, or nowhere, is put right like this when it is loaded. */
function withMissingFirst(names: string[]): string[] {
  const first = names[0]!;
  const missing = names.indexOf(".notdef");
  if (missing < 0) return [".notdef", ...names.slice(1), first];
  names[missing] = first;
  names[0] = ".notdef";
  return names;
}

function decrypt(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let key = 55665;
  bytes.forEach((byte, i) => {
    out[i] = byte ^ (key >> 8);
    key = ((byte + key) * 52845 + 22719) & 0xffff;
  });
  return out.subarray(4);
}

const SLASH = 0x2f;

function isSpace(byte: number | undefined): boolean {
  return byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09;
}

function word(bytes: Uint8Array, from: number): [text: string, end: number] {
  let end = from;
  while (end < bytes.length && !isSpace(bytes[end])) end++;
  return [latin(bytes.subarray(from, end)), end];
}

function startsWith(bytes: Uint8Array, text: string, at: number): boolean {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

function indexOf(bytes: Uint8Array, text: string, from: number): number {
  for (let at = from; at <= bytes.length - text.length; at++) if (startsWith(bytes, text, at)) return at;
  return -1;
}

function latin(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

// MARK: CFF

function isCff(program: Uint8Array): boolean {
  return program[0] === 1 && program[1]! <= 1 && program[3]! >= 1 && program[3]! <= 4;
}

function openTypeTable(program: Uint8Array, tag: string): Uint8Array | undefined {
  if (!startsWith(program, "OTTO", 0)) return undefined;
  const view = viewOf(program);
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16;
    if (startsWith(program, tag, at)) return program.subarray(view.getUint32(at + 8), view.getUint32(at + 8) + view.getUint32(at + 12));
  }
  return undefined;
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

const CHARSET = 15, CHAR_STRINGS = 17, NUMBERED = 1230;

function cffNames(program: Uint8Array): readonly string[] | undefined {
  const view = viewOf(program);
  const fonts = readIndex(view, program[2]!);
  const settings = readIndex(view, fonts.end);
  const strings = readIndex(view, settings.end);
  if (!settings.items[0]) return undefined;
  const top = readSettings(program, settings.items[0]);
  const outlines = top.get(CHAR_STRINGS);
  // The letters of fonts for Chinese, Japanese and Korean have numbers and no names.
  if (outlines === undefined || top.has(NUMBERED)) return undefined;
  const nameOf = (id: number): string => {
    const own = strings.items[id - STANDARD_NAMES.length];
    return STANDARD_NAMES[id] ?? (own ? latin(program.subarray(...own)) : "");
  };
  const count = view.getUint16(outlines);
  const charset = top.get(CHARSET) ?? 0;
  // 0 is the usual Latin letters in their usual order. 1 and 2 are old-style figures and small capitals.
  if (charset === 0) return STANDARD_NAMES.slice(0, count);
  return charset < 3 ? undefined : readCharset(view, charset, count).map(nameOf);
}

type Span = [start: number, end: number];

/** A list of byte strings: how many, where each one starts, then all of them in a row. */
function readIndex(view: DataView, at: number): { items: Span[]; end: number } {
  const count = view.getUint16(at);
  if (count === 0) return { items: [], end: at + 2 };
  const width = view.getUint8(at + 2);
  const first = at + 3;
  const base = first + (count + 1) * width - 1;
  const offset = (i: number): number => {
    let value = 0;
    for (let b = 0; b < width; b++) value = value * 256 + view.getUint8(first + i * width + b);
    return base + value;
  };
  return { items: Array.from({ length: count }, (_, i): Span => [offset(i), offset(i + 1)]), end: offset(count) };
}

/** The last number in front of each command. A command of two bytes, 12 and n, counts as 1200 + n. */
function readSettings(bytes: Uint8Array, [start, end]: Span): Map<number, number> {
  const settings = new Map<number, number>();
  let last = 0;
  for (let at = start; at < end; ) {
    const b = bytes[at++]!;
    if (b === 12) settings.set(1200 + bytes[at++]!, last);
    else if (b < 22) settings.set(b, last);
    else if (b === 28) last = ((bytes[at++]! << 24) >> 16) | bytes[at++]!;
    else if (b === 29) last = (bytes[at++]! << 24) | (bytes[at++]! << 16) | (bytes[at++]! << 8) | bytes[at++]!;
    else if (b === 30) while ((bytes[at++]! & 15) !== 15 && at < end);
    else if (b < 247) last = b - 139;
    else if (b < 251) last = (b - 247) * 256 + bytes[at++]! + 108;
    else last = -(b - 251) * 256 - bytes[at++]! - 108;
  }
  return settings;
}

/** Which name each letter has, as numbers. Letter 0 is left out of the list in the font. */
function readCharset(view: DataView, at: number, count: number): number[] {
  const ids = [0];
  const format = view.getUint8(at++);
  while (ids.length < count) {
    let id = view.getUint16(at);
    at += 2;
    let more = 0;
    if (format === 1) more = view.getUint8(at++);
    if (format === 2) { more = view.getUint16(at); at += 2; }
    for (; more >= 0 && ids.length < count; more--) ids.push(id++);
  }
  return ids;
}
