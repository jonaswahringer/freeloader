import type { Outline, Part } from "./expected.ts";

export interface Mismatch {
  /** Page in the PDF, or undefined for the book as a whole. */
  page: number | undefined;
  what: string;
}

export interface Score {
  /** Expected chapters, sections and blocks, and how many came out exactly right. */
  total: number;
  exact: number;
  mismatches: Mismatch[];
}

/** Compares a book with the expected one, part by part, and names every difference. */
export function compare(expected: Outline, actual: Outline): Score {
  const mismatches: Mismatch[] = [];
  const add = (page: number | undefined, what: string) => mismatches.push({ page, what });
  if (expected.title !== actual.title) add(undefined, `title: ${diff(expected.title, actual.title)}`);
  if (expected.author !== actual.author) add(undefined, `author: ${diff(expected.author ?? "", actual.author ?? "")}`);

  let exact = 0;
  for (const [e, a] of align(expected.parts, actual.parts)) {
    if (!e) add(a!.page, `extra ${name(a!)}: ${short(textOf(a!))}`);
    else if (!a) add(e.page, `missing ${name(e)}: ${short(textOf(e))}`);
    else {
      const found = differences(e, a);
      if (found.length === 0) exact++;
      for (const what of found) add(e.page, `${name(e)} "${short(textOf(e), 40)}": ${what}`);
    }
  }
  return { total: expected.parts.length, exact, mismatches };
}

function differences(e: Part, a: Part): string[] {
  const out: string[] = [];
  if (e.type !== a.type) return [`read as ${name(a)}`];
  if (e.kind !== a.kind) out.push(`kind ${e.kind} read as ${a.kind}`);
  if (e.level !== a.level) out.push(`level ${e.level} read as ${a.level}`);
  if (e.label !== a.label) out.push(`label ${diff(e.label ?? "", a.label ?? "")}`);
  if (e.language !== a.language) out.push(`language ${e.language ?? "none"} read as ${a.language ?? "none"}`);
  if (e.type === "block" && a.page !== undefined && e.page !== a.page) out.push(`page ${e.page} read as ${a.page}`);
  if (e.items.length !== a.items.length) out.push(`${e.items.length} items read as ${a.items.length}`);
  for (let i = 0; i < Math.min(e.items.length, a.items.length); i++) {
    const [x, y] = [e.items[i]!, a.items[i]!];
    if (x.text !== y.text) {
      out.push(`${e.items.length > 1 ? `item ${i + 1}: ` : ""}${diff(x.text, y.text)}`);
      if (e.items.length !== a.items.length) break;
    }
    if (x.marker !== undefined && x.marker !== y.marker) out.push(`marker ${x.marker} read as ${y.marker ?? "none"}`);
  }
  return out;
}

/** Pairs up parts in order so that the pairs are as alike as possible. */
function align(expected: readonly Part[], actual: readonly Part[]): [Part | undefined, Part | undefined][] {
  const words = (p: Part) => new Set(textOf(p).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const [ew, aw] = [expected.map(words), actual.map(words)];
  const alike = (i: number, j: number): number => {
    const [x, y] = [ew[i]!, aw[j]!];
    let shared = 0;
    for (const w of x) if (y.has(w)) shared++;
    const text = textOf(expected[i]!) === textOf(actual[j]!) ? 1 : shared / Math.max(1, x.size, y.size);
    return text < 0.25 ? -1 : text + (expected[i]!.type === actual[j]!.type ? 0.2 : 0) + (expected[i]!.kind === actual[j]!.kind ? 0.1 : 0);
  };
  const width = actual.length + 1;
  const best = new Float64Array((expected.length + 1) * width);
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = actual.length - 1; j >= 0; j--) {
      const pair = alike(i, j);
      best[i * width + j] = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!, pair > 0 ? pair + best[(i + 1) * width + j + 1]! : 0);
    }
  }
  const out: [Part | undefined, Part | undefined][] = [];
  let [i, j] = [0, 0];
  while (i < expected.length || j < actual.length) {
    const here = best[i * width + j]!;
    if (i < expected.length && j < actual.length) {
      const pair = alike(i, j);
      if (pair > 0 && Math.abs(here - pair - best[(i + 1) * width + j + 1]!) < 1e-9) { out.push([expected[i++], actual[j++]]); continue; }
    }
    if (i < expected.length && (j >= actual.length || here === best[(i + 1) * width + j]!)) out.push([expected[i++], undefined]);
    else out.push([undefined, actual[j++]]);
  }
  return out;
}

const name = (p: Part) => (p.type === "block" ? p.kind : p.type);
const textOf = (p: Part) => p.items.map((i) => i.text).join("\n");

function short(text: string, length = 70): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? `${flat.slice(0, length)}…` : flat;
}

/** The first place two texts differ, with some text around it. */
function diff(expected: string, actual: string): string {
  let i = 0;
  while (i < expected.length && expected[i] === actual[i]) i++;
  let end = 0;
  while (end < Math.min(expected.length, actual.length) - i && expected[expected.length - 1 - end] === actual[actual.length - 1 - end]) end++;
  const from = Math.max(0, i - 15);
  const part = (t: string) => `${JSON.stringify(t.slice(from, t.length - end + 10).slice(0, 70))}`;
  return `${part(expected)} read as ${part(actual)}`;
}
