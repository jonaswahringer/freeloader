import { isContinuation } from "../caption.ts";
import type { Element, Entry } from "./elements.ts";
import type { Metrics } from "./layout.ts";
import { endsParagraph, isDivided, opensWithTerm, runsOn, startsSmall } from "./paragraphs.ts";
import { pieceText } from "./text.ts";

/** Printed where there was room or at the foot of a page, so text can run on past them. */
const FLOATS = new Set<Element["kind"]>(["caption", "table", "code", "footnote"]);

/** What holds sentences. */
const TEXTS = new Set<Element["kind"]>(["paragraph", "bulletList", "numberedList", "quote"]);

/** Joins what a page or column break, or a figure in between, has cut in two. */
export function stitch(elements: readonly Element[], metrics: Metrics): Element[] {
  const indents = marksParagraphs(elements, metrics);
  const out: Element[] = [];
  for (const source of elements) {
    const whole = beforeContinuation(out, source);
    if (whole) {
      out.pop();
      merge(whole, source);
      continue;
    }
    let at = out.length - 1;
    // Figures, tables and listings float: look for the text before them.
    if (source.kind === "paragraph" || isOneNumber(source)) while (at >= 0 && FLOATS.has(out[at]!.kind)) at--;
    const before = out[at];
    const element = before && isOneNumber(source) && endsOpen(before) && (at < out.length - 1 || isNewColumn(before, source) || source.indent < source.first.size * 0.4) ? asText(source) : source;
    const partner = before && joins(before, element, at < out.length - 1, metrics, indents) ? before : beyondAsides(out, element);
    if (partner) merge(partner, element);
    else out.push(element);
  }
  return out;
}

/** New paragraphs of the running text are set in. One below a title need not be, nor an entry of the references. */
function marksParagraphs(elements: readonly Element[], { bodySize }: Metrics): boolean {
  const next = elements.filter((e, i) => e.kind === "paragraph" && elements[i - 1]?.kind === "paragraph" && Math.abs(e.first.size - bodySize) < 0.4 && e.textIndent - e.indent < bodySize * 0.5 && !isNewColumn(elements[i - 1]!, e));
  return next.filter((e) => e.opens).length > next.length * 0.2;
}

/** A list of one entry with the number one can be the end of a sentence, as in "between 0 and / 1. Only then". */
const isOneNumber = (e: Element) => e.kind === "numberedList" && e.entries.length === 1 && /^1\D?$/.test(e.entries[0]!.marker ?? "");

/** Stops at the edge within a sentence, or within a formula after a sign such as "=". */
const endsOpen = (a: Element) => a.kind === "paragraph" && /[\p{L}\p{N}=<>≤≥+−×·/]$/u.test(textOf(a).trimEnd()) && a.right - a.last.x1 < a.last.size * 1.5;

function asText(list: Element): Element {
  const { marker, lines: [first = [], ...more] } = list.entries[0]!;
  return { ...list, kind: "paragraph", continues: true, entries: [{ lines: [[{ ...first[0]!, text: `${marker} ` }, ...first], ...more] }] };
}

/** The sentence that goes on in `b`, past the notes at the foot of a column and the words in a figure at the top of the next one. */
function beyondAsides(out: readonly Element[], b: Element): Element | undefined {
  if (b.kind !== "paragraph" || !startsSmall(b.first)) return undefined;
  let isFigure = false;
  for (let at = out.length - 1; at >= 0; at--) {
    const a = out[at]!;
    if (TEXTS.has(a.kind) && !isFinished(a) && goesOnInSmall(a, b)) return at < out.length - 1 && isNewColumn(a, b) ? a : undefined;
    if (a.kind === "caption") isFigure = true;
    const isRunning = Math.abs(a.first.size - b.first.size) < 0.4 && !(isFigure && a.first === a.last);
    if (a.kind === "heading" || (isRunning && !FLOATS.has(a.kind))) return undefined;
  }
  return undefined;
}

const isNewColumn = (a: Element, b: Element) => a.last.page !== b.first.page || a.last.column !== b.first.column;

const isFinished = (a: Element) => /[.!?:…]["”’)]?\d*$/.test(textOf(a).trim());

function joins(a: Element, b: Element, overFloat: boolean, metrics: Metrics, indents: boolean): boolean {
  const newColumn = isNewColumn(a, b);
  if (b.kind === "paragraph") {
    if (!newColumn && !overFloat) return TEXTS.has(a.kind) && runsOn(a.last, b.first, a, metrics.leading);
    const finished = isFinished(a);
    if (TEXTS.has(a.kind) && ((!finished && goesOnInSmall(a, b)) || (isDivided(a.last.text) && Math.abs(a.last.size - b.first.size) < 0.4))) return true;
    // A paragraph whose further lines go back to the edge is no rest of an entry.
    const isNew = finished && b.opens && b.entries[0]!.lines.length > 1;
    if (a.kind === "bulletList" || a.kind === "numberedList") return (!overFloat || !finished) && !isNew && b.indent > metrics.bodySize * 0.5 && Math.abs(b.indent - a.textIndent) < 4;
    if (a.kind !== "paragraph") return false;
    if (b.continues) return true;
    if (b.opens || Math.abs(a.last.size - b.first.size) > 0.3) return false;
    if (Math.abs(b.indent - Math.max(0, a.entries[0]!.lines.length > 1 ? a.textIndent : 0)) > metrics.bodySize * 0.4 && !b.first.besideDropCap) return false;
    if (endsParagraph(a.last, b.first, a.right, !metrics.justified || opensWithTerm(a.first)) || (finished && opensWithTerm(b.first))) return false;
    // Without indents only a line that is stretched to the very edge is not the last one of its paragraph.
    return !finished || (newColumn && (indents || (metrics.justified && Math.abs(a.right - a.last.x1) < 1)));
  }
  // The rest of an entry is set in like a quotation.
  if (b.kind === "quote" && newColumn && !overFloat && b.entries.length === 1 && !b.label && (a.kind === "bulletList" || a.kind === "numberedList")) return !isFinished(a) && goesOnInSmall(a, b);
  if (!(newColumn || a.resumed) || overFloat || a.kind !== b.kind) return false;
  switch (b.kind) {
    case "bulletList": return true;
    case "numberedList": return Number.parseInt(b.entries[0]!.marker ?? "", 10) === Number.parseInt(a.entries[a.entries.length - 1]!.marker ?? "", 10) + 1;
    case "code": return b.language === undefined;
    case "table": return sameRow(a.entries[0], b.entries[0]) || (b.headerRows === 0 && a.entries[0]!.cells!.length === b.entries[0]!.cells!.length);
    case "box": case "quote": return b.label === undefined || a.label === undefined;
    case "verse": case "contents": return true;
    default: return false;
  }
}

/** The table before, when nothing but "Table 3. Continued." stands over `b`. */
function beforeContinuation(out: readonly Element[], b: Element): Element | undefined {
  const caption = out[out.length - 1];
  if (b.kind !== "table" || caption?.kind !== "caption" || !isContinuation(pieceText(caption.entries.flatMap((e) => e.lines.flat())))) return undefined;
  const a = out.filter((e) => e.kind === "table").at(-1);
  return a && isNewColumn(a, b) && sameRow(a.entries[0], b.entries[0]) ? a : undefined;
}

/** A full line, and small letters at the top of the next column, whatever the indents say. */
function goesOnInSmall(a: Element, b: Element): boolean {
  return a.right - a.last.x1 < a.last.size * 1.5 && Math.abs(a.last.size - b.first.size) < 0.4 && startsSmall(b.first) && !opensWithTerm(b.first);
}

function merge(a: Element, b: Element): void {
  const entries = b.entries.map((e) => ({ ...e, lines: [...e.lines] }));
  const last = a.entries[a.entries.length - 1]!;
  if (b.kind === "table") {
    if (/^\W*continued on (?:the )?next page\W*$/i.test(cellTexts(last).join(" "))) a.entries.pop();
    // The header is printed again at the top of the next page.
    if (sameRow(a.entries[0], entries[0])) entries.splice(0, b.headerRows || 1);
  } else if (b.kind === "paragraph" || ((b.kind === "quote" || b.kind === "box") && !/[.!?]["”’)]?$/.test(textOf(a)))) {
    last.lines.push(...(entries.shift()?.lines ?? []));
  }
  if (a.kind !== b.kind) a.resumed = true;
  a.entries.push(...entries);
  a.label ??= b.label;
  a.last = b.last;
  a.left = b.left;
  a.right = b.right;
  a.textIndent = b.textIndent;
}

function textOf(e: Element): string {
  const line = e.entries[e.entries.length - 1]?.lines.at(-1);
  return line ? pieceText(line).trimEnd() : "";
}

const cellTexts = (e: Entry) => e.cells!.map((c) => c.map(pieceText).join(" ").trim());

function sameRow(a: Entry | undefined, b: Entry | undefined): boolean {
  return a?.cells !== undefined && b?.cells !== undefined && cellTexts(a).join("\t") === cellTexts(b).join("\t");
}
