import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export function sha256Hex(data: string | Uint8Array): string {
  return bytesToHex(sha256(typeof data === "string" ? utf8ToBytes(data) : data));
}

/** Hash of one file, or of several named files. File order does not matter; names do. */
export function contentHash(source: Uint8Array | readonly { path: string; bytes: Uint8Array }[]): string {
  if (source instanceof Uint8Array) return `sha256:${sha256Hex(source)}`;
  const lines = source.map((f) => `${sha256Hex(f.bytes)}  ${f.path}\n`).sort();
  return `sha256:${sha256Hex(lines.join(""))}`;
}
