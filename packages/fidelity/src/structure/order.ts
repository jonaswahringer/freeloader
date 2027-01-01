import type { BookFlow } from "./book-flow.ts";
import type { KeyUnit } from "./key.ts";
import { chunksOf, roomAtEnd, type Chunk } from "./letters.ts";
import type { Share } from "./share.ts";

export interface Place {
  from: number;
  to: number;
  /** Where the unit may already begin or still go on, as its first or last words are not known. */
  roomBefore: number;
  roomAfter: number;
}

/** Letters that may differ at each end of a unit, such as a number read as a word. */
const SLACK = 8;

/**
 * Neighbours in the source that are neighbours in the book. Both must be there in
 * one piece, with nothing foreign between them, and parted by a new paragraph
 * where the source has one. A paragraph cut in two counts as one made up, and one cut
 * more often as two: as much as if it were missing, so that hiding it never pays.
 */
export function scoreOrder(units: readonly KeyUnit[], flow: Pick<BookFlow, "letters" | "breaks">, places: readonly (Place | undefined)[]): Share {
  const share: Share = { expected: 0, right: 0, madeUp: 0, faults: [] };
  const starts = Int32Array.from(flow.breaks);
  const breaksIn = (from: number, to: number) => starts.filter((b) => b >= from && b <= to).length;
  units.forEach((unit, i) => {
    const place = places[i];
    if (place) {
      const cuts = breaksIn(place.from + 1, place.to - 1);
      share.madeUp += Math.min(cuts, 2);
      if (cuts > 0) share.faults.push(`cut in ${cuts + 1}: ${short(unit)}`);
    }
    const next = units[i + 1];
    if (!next || unit.after === "cut") return;
    share.expected++;
    const after = places[i + 1];
    const fault = !place ? "not found" : !after ? "next not found" : faultBetween(unit, place, after);
    if (fault === undefined) share.right++;
    else share.faults.push(`${fault}: ${short(unit)} >> ${short(next)}`);
  });
  share.madeUp += repeated(flow, places);
  return share;

  function faultBetween(unit: KeyUnit, a: Place, b: Place): string | undefined {
    const apart = b.from - a.to;
    if (apart < 0) return "wrong order";
    const room = unit.between + a.roomAfter + b.roomBefore + SLACK * 2;
    if (apart > room) return `${apart - room} foreign letters between`;
    return unit.after === "hard" && breaksIn(a.to, b.from) === 0 ? "not parted" : undefined;
  }
}

const short = (unit: KeyUnit) => {
  const text = unit.words.map((w) => (typeof w === "number" ? "·" : w)).join("").trim();
  return text.length > 70 ? `${text.slice(0, 32)} … ${text.slice(-32)}` : text;
};

/** The same words can stand in several places. What was found just before says which one is meant. */
export function locateAll(units: readonly KeyUnit[], letters: string): (Place | undefined)[] {
  let before = 0;
  return units.map((unit) => {
    const places = locate(unit, letters);
    if (places.length === 0) return undefined;
    const nearest = places.reduce((a, b) => (Math.abs(b.from - before) < Math.abs(a.from - before) ? b : a));
    before = nearest.to;
    return nearest;
  });
}

/**
 * Finds the chains of a unit's pieces that cover most of its letters. Pieces may not
 * lie further apart than the source says.
 */
function locate(unit: KeyUnit, letters: string): Place[] {
  const chunks = chunksOf(unit.words);
  const total = chunks.reduce((n, c) => n + c.letters.length, 0);
  const isLong = (chunk: Chunk) => chunk.letters.length >= 8;
  const firstLong = chunks.findIndex(isLong);
  const chains: Link[] = [];
  let open: Link[] = [];
  chunks.forEach((chunk, index) => {
    const size = chunk.letters.length;
    const ends = new Map<number, Link>();
    const offer = (link: Link) => { if ((ends.get(link.to)?.covered ?? 0) < link.covered) ends.set(link.to, link); };
    // Short pieces stand in many places, so they only open a chain, or go on from others.
    if (isLong(chunk) || firstLong < 0 || index < firstLong) for (const at of occurrences(letters, chunk.letters)) offer({ from: at, to: at + size, first: index, last: index, covered: size });
    for (const before of open) {
      const room = roomBetween(chunks, before.last, index) + SLACK;
      const at = letters.slice(before.to, before.to + room + size).indexOf(chunk.letters);
      if (at >= 0) offer({ from: before.from, to: before.to + at + size, first: before.first, last: index, covered: before.covered + size });
    }
    const found = [...ends.values()];
    chains.push(...found);
    open = [...open.filter((l) => index - l.last < 4), ...found];
  });
  const most = chains.reduce((n, l) => Math.max(n, l.covered), 0);
  const lettersOfChunks = (from: number, to: number) => chunks.slice(from, to).reduce((n, c) => n + c.letters.length + c.room, 0);
  return chains.filter((l) => l.covered === most && most >= total * 0.8).map((l) => ({
    from: l.from, to: l.to,
    roomBefore: lettersOfChunks(0, l.first) + chunks[l.first]!.room,
    roomAfter: lettersOfChunks(l.last + 1, chunks.length) + roomAtEnd(unit.words),
  }));
}

interface Link { from: number; to: number; first: number; last: number; covered: number }

function roomBetween(chunks: readonly Chunk[], from: number, to: number): number {
  let room = chunks[to]!.room;
  for (let i = from + 1; i < to; i++) room += chunks[i]!.letters.length + chunks[i]!.room;
  return room;
}

function occurrences(letters: string, wanted: string): number[] {
  const MOST = 200;
  const out: number[] = [];
  for (let at = letters.indexOf(wanted); at >= 0 && out.length < MOST; at = letters.indexOf(wanted, at + 1)) out.push(at);
  return out;
}

/** Blocks that say once more what was found elsewhere. A title in the references shares a few words at most. */
function repeated(flow: Pick<BookFlow, "letters" | "breaks">, places: readonly (Place | undefined)[]): number {
  const SHORTEST_BLOCK = 20, PIECE = 10;
  const found = places.filter((p) => p !== undefined);
  const said = found.map((p) => flow.letters.slice(p.from, p.to)).join("|");
  return flow.breaks.filter((from, i) => {
    const to = flow.breaks[i + 1] ?? flow.letters.length;
    if (to - from < SHORTEST_BLOCK || found.some((p) => p.from < to && p.to > from)) return false;
    const pieces = flow.letters.slice(from, to).match(new RegExp(`.{${PIECE}}`, "g")) ?? [];
    return pieces.filter((p) => said.includes(p)).length >= pieces.length * 0.8;
  }).length;
}
