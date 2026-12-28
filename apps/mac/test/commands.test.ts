import assert from "node:assert/strict";
import { test } from "node:test";
import { commandsFor, type WindowState } from "../src/shell/commands.ts";

const STATE: WindowState = {
  book: { chapter: 1, chapterCount: 3 },
  textSize: { value: 17, smallest: 11, largest: 32, standard: 17 },
  sidebar: true,
  reactText: false,
};
const enabled = (state: WindowState) => commandsFor(state).filter((c) => c.enabled && c.id !== "-").map((c) => c.id);

test("without a book every command is there but greyed out", () => {
  assert.deepEqual(enabled({ ...STATE, book: null }), []);
  assert.deepEqual(commandsFor({ ...STATE, book: null }).map((c) => c.id), commandsFor(STATE).map((c) => c.id));
});

test("chapters can't be left at either end of the book", () => {
  const at = (chapter: number) => enabled({ ...STATE, book: { chapter, chapterCount: 3 } });
  assert.ok(!at(0).includes("previousChapter") && at(0).includes("nextChapter"));
  assert.ok(at(1).includes("previousChapter") && at(1).includes("nextChapter"));
  assert.ok(at(2).includes("previousChapter") && !at(2).includes("nextChapter"));
});

test("text sizes stop at both ends, and Actual Size is only offered when it changes something", () => {
  const size = (value: number) => enabled({ ...STATE, textSize: { ...STATE.textSize, value } });
  assert.ok(!size(17).includes("actualSize"));
  assert.ok(!size(32).includes("biggerText") && size(32).includes("actualSize"));
  assert.ok(!size(11).includes("smallerText"));
});

test("no two commands share a shortcut", () => {
  const keys = commandsFor(STATE).filter((c) => c.key).map((c) => `${[...c.modifiers].sort().join("+")} ${c.key}`);
  assert.equal(new Set(keys).size, keys.length);
});
