import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeEvent, EventDecoder, type AskEvent } from "../src/index.ts";

test("events survive any way of cutting the stream", () => {
  const events: AskEvent[] = [{ type: "started" }, { type: "text", text: "line\n\nbreak 😀" }, { type: "done", text: "all", durationMs: 5 }];
  const stream = `: waiting\n\n${events.map(encodeEvent).join("")}`;
  for (const size of [1, 7, stream.length]) {
    const decoder = new EventDecoder();
    const out: AskEvent[] = [];
    for (let i = 0; i < stream.length; i += size) out.push(...decoder.push(stream.slice(i, i + size)));
    assert.deepEqual(out, events);
  }
});
