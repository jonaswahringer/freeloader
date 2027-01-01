import { gunzipSync } from "node:zlib";

/** The text files of an arXiv source: a gzipped tar archive, or one gzipped file. */
export function sourceFiles(bytes: Uint8Array): Map<string, string> {
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : Buffer.from(bytes);
  if (raw.subarray(257, 262).toString("latin1") !== "ustar") return new Map([["main.tex", decode(raw)]]);
  const files = new Map<string, string>();
  for (let at = 0, longName: string | undefined; at + 512 <= raw.length; ) {
    const field = (from: number, length: number) => raw.subarray(at + from, at + from + length).toString("latin1").replace(/\0.*$/s, "");
    const name = field(0, 100);
    if (!name) break;
    const size = Number.parseInt(field(124, 12).trim(), 8) || 0;
    const body = raw.subarray(at + 512, at + 512 + size);
    const type = field(156, 1);
    const prefix = field(345, 155);
    const path = (longName ?? (prefix ? `${prefix}/${name}` : name)).replace(/^\.\//, "");
    longName = type === "L" ? body.toString("utf8").replace(/\0.*$/s, "") : undefined;
    if ((type === "0" || type === "") && (/\.(tex|ltx|latex|sty|cls|txt|tbl)$/i.test(path) || !/\.[a-z0-9]{1,4}$/i.test(path)) && size < 5_000_000) files.set(path, decode(body));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}
