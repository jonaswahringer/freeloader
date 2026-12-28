import assert from "node:assert/strict";
import { test } from "node:test";
import { QueueFull, Slots, type Priority } from "../src/slots.ts";

const never = new AbortController().signal;
const settle = () => new Promise((r) => setImmediate(r));

function queue(total?: number, max?: number) {
  const slots = new Slots(total, max);
  const started: string[] = [];
  const release = new Map<string, () => void>();
  const ask = (name: string, priority: Priority, signal = never, onMove = (_: number) => {}) =>
    slots.take(priority, signal, onMove).then((r) => { started.push(name); release.set(name, r); });
  return { slots, started, ask, free: async (name: string) => { release.get(name)!(); await settle(); } };
}

test("interactive goes ahead of background that was there first", async () => {
  const q = queue();
  for (const [name, priority] of [["b1", "background"], ["i1", "interactive"], ["b2", "background"], ["i2", "interactive"], ["i3", "interactive"]] as const) void q.ask(name, priority);
  await settle();
  assert.deepEqual(q.started, ["b1", "i1"]);
  await q.free("i1");
  await q.free("b1");
  await q.free("i2");
  await q.free("i3");
  assert.deepEqual(q.started, ["b1", "i1", "i2", "i3", "b2"]);
});

test("background work leaves one place free for a reader", async () => {
  const q = queue();
  void q.ask("b1", "background");
  void q.ask("b2", "background");
  await settle();
  assert.deepEqual(q.started, ["b1"]);
  void q.ask("i1", "interactive");
  await settle();
  assert.deepEqual(q.started, ["b1", "i1"]);
});

test("those who wait hear how many are ahead, and leaving moves the rest up", async () => {
  const q = queue(1);
  const seen: number[] = [];
  const leaving = new AbortController();
  void q.ask("a", "interactive");
  const gone = q.ask("b", "interactive", leaving.signal);
  void q.ask("c", "interactive", never, (n) => seen.push(n));
  leaving.abort(new Error("gone"));
  await assert.rejects(gone, /gone/);
  assert.deepEqual(seen, [1, 0]);
  await q.free("a");
  assert.deepEqual(q.started, ["a", "c"]);
});

test("a full queue refuses, and a place is given back only once", async () => {
  const q = queue(1, 1);
  void q.ask("a", "interactive");
  void q.ask("b", "interactive");
  await assert.rejects(q.ask("c", "interactive"), QueueFull);
  await q.free("a");
  await q.free("a");
  assert.equal(q.slots.running, 1);
});
