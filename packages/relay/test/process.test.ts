import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startRelay } from "../src/index.ts";

/** The relay as the command that people start, with a made-up `claude` in front of any real one. */
const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));
let directory: string;
let relay: ChildProcess | undefined;
let started: number[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "relay-process-"));
  symlinkSync(local("fake-claude.mjs"), join(directory, "claude"));
});
afterEach(() => {
  // By number, and only what this test started.
  for (const pid of [relay?.pid, ...started]) if (pid && isAlive(pid)) process.kill(pid, "SIGKILL");
  relay = undefined;
  started = [];
  rmSync(directory, { recursive: true, force: true });
});

const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until<T>(find: () => T | undefined | false, what: string): Promise<T> {
  for (let i = 0; i < 250; i++) {
    const found = find();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 20));
  }
  return assert.fail(`never happened: ${what}`);
}
async function run(): Promise<{ child: ChildProcess; port: number }> {
  const child = (relay = spawn(process.execPath, [local("../src/main.ts")], {
    env: { ...process.env, PATH: `${directory}:${process.env["PATH"]}`, FREELOADER_RELAY_PORT: "0", FREELOADER_RELAY_DIR: directory }, stdio: ["ignore", "pipe", "ignore"],
  }));
  let said = "";
  child.stdout!.on("data", (d: Buffer) => { said += d.toString(); });
  return { child, port: Number(await until(() => /listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(said)?.[1], "the relay listens")) };
}
/** Asks a question that never ends, and gives the number of the process that works on it. */
async function hang(port: number, prompt: string): Promise<number> {
  void fetch(`http://127.0.0.1:${port}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, model: "haiku", priority: "interactive" }) }).then((r) => r.text()).catch(() => {});
  const log = join(directory, "calls.log");
  const pid = await until(() => existsSync(log) && readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { what: string; prompt: string; pid: number }).find((c) => c.what === "start" && c.prompt === prompt)?.pid, "claude runs");
  started.push(pid);
  return pid;
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  test(`a relay ended by ${signal} takes its claude processes with it`, async () => {
    const { child, port } = await run();
    const pid = await hang(port, "hang");
    child.kill(signal);
    await until(() => child.exitCode !== null || child.signalCode !== null, "the relay ends");
    assert.equal(isAlive(pid), false, "claude still runs");
  });
}

test("pressing Ctrl-C twice leaves no claude process that ignores the first signal", async () => {
  const { child, port } = await run();
  const pid = await hang(port, "stubborn");
  child.kill("SIGINT");
  await new Promise((r) => setTimeout(r, 200));
  child.kill("SIGINT");
  await until(() => child.exitCode !== null || child.signalCode !== null, "the relay ends");
  assert.equal(isAlive(pid), false, "claude still runs");
});

test("the relay closes while someone is still sending a question", async () => {
  const own = await startRelay({ port: 0, directory, binary: local("fake-claude.mjs") });
  const socket = connect({ host: "127.0.0.1", port: own.port });
  socket.on("error", () => {});
  socket.write(`POST /ask HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-type: application/json\r\ncontent-length: 1000\r\n\r\n{"prompt":`);
  await new Promise((r) => setTimeout(r, 100));
  const late = Symbol();
  assert.notEqual(await Promise.race([own.close(), new Promise((r) => setTimeout(() => r(late), 2000))]), late, "it waits for the sender");
  socket.destroy();
});
