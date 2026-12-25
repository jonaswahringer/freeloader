import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { connect } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { EventDecoder, relayHealthSchema, type AskEvent, type AskRequest } from "@freeloader/core";
import { startRelay, type Relay } from "../src/index.ts";

const directory = mkdtempSync(join(tmpdir(), "relay-test-"));
const log: string[] = [];
let relay: Relay;

before(async () => {
  process.env["ANTHROPIC_API_KEY"] = "must-not-be-used";
  relay = await startRelay({ port: 0, directory, binary: fileURLToPath(new URL("fake-claude.mjs", import.meta.url)), graceMs: 200, log: (l) => log.push(l) });
});
after(async () => {
  await relay.close();
  delete process.env["ANTHROPIC_API_KEY"];
  rmSync(directory, { recursive: true, force: true });
});

const url = (path: string) => `http://127.0.0.1:${relay.port}${path}`;
const post = (body: unknown, signal?: AbortSignal, type = "application/json") =>
  fetch(url("/ask"), { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });

async function* events(ask: Partial<AskRequest>, signal?: AbortSignal): AsyncGenerator<AskEvent> {
  const response = await post({ model: "haiku", priority: "interactive", prompt: "hello", ...ask }, signal);
  const decoder = new EventDecoder();
  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) yield* decoder.push(chunk);
}
async function all(ask: Partial<AskRequest>): Promise<AskEvent[]> {
  const out: AskEvent[] = [];
  for await (const e of events(ask)) out.push(e);
  return out;
}

interface Call { what: string; prompt: string; pid: number; args: string[]; key: string | null }
const calls = (): Call[] => (existsSync(join(directory, "calls.log")) ? readFileSync(join(directory, "calls.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Call) : []);
const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const health = async () => relayHealthSchema.parse(await (await fetch(url("/health"))).json());
async function until(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`never happened: ${what}`);
}
/** Starts a question that hangs, and returns once its first words are there. */
async function hang(prompt: string, priority: AskRequest["priority"] = "interactive"): Promise<() => void> {
  const controller = new AbortController();
  const stream = events({ prompt, priority }, controller.signal);
  for (;;) {
    const { value } = await stream.next();
    if (value?.type === "text") break;
  }
  return () => controller.abort();
}

test("the answer arrives piece by piece, then as a whole", async () => {
  const seen = await all({});
  assert.deepEqual(seen.map((e) => e.type), ["started", "text", "text", "text", "done"]);
  const last = seen.at(-1)!;
  assert.ok(last.type === "done" && last.text === "Grüße from claude" && last.sessionId === undefined);
});

test("options reach the command, tools and API keys do not", async () => {
  const done = (await all({ prompt: "options", model: "sonnet", effort: "high", system: "Be brief.", keepSession: true, schema: { type: "object" } })).at(-1)!;
  assert.ok(done.type === "done");
  assert.deepEqual(done.output, { ok: true });
  assert.equal(done.sessionId, "11111111-1111-4111-8111-111111111111");
  const call = calls().find((c) => c.prompt === "options")!;
  const value = (flag: string) => call.args[call.args.indexOf(flag) + 1];
  assert.deepEqual([value("--model"), value("--effort"), value("--system-prompt"), value("--tools")], ["sonnet", "high", "Be brief.", ""]);
  assert.ok(!call.args.includes("--no-session-persistence") && !call.args.includes("--bare"));
  assert.equal(call.key, null);
  await all({ prompt: "resumed", resume: done.sessionId! });
  assert.ok(calls().find((c) => c.prompt === "resumed")!.args.includes(done.sessionId!));
});

for (const [prompt, what] of [["hang", "a process"], ["stubborn", "a process that ignores SIGTERM"]] as const) {
  test(`a disconnect kills ${what} and frees its place`, async () => {
    const disconnect = await hang(prompt);
    const { pid } = calls().find((c) => c.prompt === prompt)!;
    assert.ok(isAlive(pid));
    disconnect();
    await until(() => !isAlive(pid), "the process is gone");
    await until(async () => (await health()).running === 0, "the place is free");
    assert.match(log.at(-1)!, /cancelled/);
  });
}

test("what the process started dies with it", async () => {
  const disconnect = await hang("family");
  const child = Number(calls().find((c) => c.what.startsWith("child"))!.what.split(" ")[1]);
  assert.ok(isAlive(child));
  disconnect();
  await until(() => !isAlive(child), "the child is gone");
});

test("a reader's question overtakes background work that waits", async () => {
  const freeBackground = await hang("hang background", "background");
  const freeReader = await hang("hang reader");
  const background = all({ prompt: "later: wiki", priority: "background" });
  await until(async () => (await health()).waiting === 1, "background waits");
  const reader = all({ prompt: "sooner: define" });
  await until(async () => (await health()).waiting === 2, "both wait");
  // One place at a time, so the order in which processes start is the queue's.
  freeReader();
  assert.equal((await reader)[0]!.type, "queued");
  freeBackground();
  await background;
  const order = calls().filter((c) => c.what === "start" && /^(later|sooner)/.test(c.prompt)).map((c) => c.prompt);
  assert.deepEqual(order, ["sooner: define", "later: wiki"]);
});

test("someone who leaves the queue never starts a process", async () => {
  const free = [await hang("hang 1"), await hang("hang 2")];
  const controller = new AbortController();
  const waiting = events({ prompt: "left early" }, controller.signal);
  assert.deepEqual((await waiting.next()).value, { type: "queued", ahead: 0 });
  controller.abort();
  await until(async () => (await health()).waiting === 0, "the queue is empty");
  for (const disconnect of free) disconnect();
  await until(async () => (await health()).running === 0, "all is quiet");
  assert.ok(!calls().some((c) => c.prompt === "left early"));
});

test("failures say what to do and leak nothing", async () => {
  const error = async (ask: Partial<AskRequest>) => {
    const last = (await all(ask)).at(-1)!;
    assert.ok(last.type === "error");
    assert.doesNotMatch(last.message, /secret/);
    return last.code;
  };
  assert.equal(await error({ prompt: "signed out" }), "signed-out");
  assert.equal(await error({ prompt: "limit" }), "limit");
  assert.equal(await error({ prompt: "crash" }), "failed");
  assert.equal(await error({ prompt: "hang", timeoutSeconds: 1 }), "timeout");
  assert.ok(log.every((l) => !l.includes("crash") && !l.includes("hello")), "questions are not logged");
});

test("requests that do not follow the protocol are refused", async () => {
  const status = async (body: unknown, type?: string) => (await post(body, undefined, type)).status;
  assert.equal(await status({ prompt: "x" }), 400);
  assert.equal(await status({ prompt: "x", model: "haiku", priority: "interactive", resume: "--dangerous" }), 400);
  assert.equal(await status({ prompt: "x", model: "haiku", priority: "interactive", tools: "Bash" }), 400);
  assert.equal(await status({ prompt: "x".repeat(3_000_000), model: "haiku", priority: "interactive" }), 413);
  assert.equal(await status({}, "text/plain"), 415);
  assert.equal((await fetch(url("/other"))).status, 404);
});

test("a web page that points its own name at loopback is refused", async () => {
  const status = await new Promise((resolve) => httpRequest({ host: "127.0.0.1", port: relay.port, path: "/health", headers: { host: "evil.example" } }, (r) => { r.resume(); resolve(r.statusCode); }).end());
  assert.equal(status, 403);
});

test("a page from elsewhere is refused by its origin, and never starts a process", async () => {
  const ask = async (origin?: string, path = "/ask") => (await fetch(url(path), {
    method: path === "/ask" ? "POST" : "GET", headers: { "content-type": "application/json", ...(origin === undefined ? {} : { origin }) },
    ...(path === "/ask" ? { body: JSON.stringify({ prompt: `from ${origin}`, model: "haiku", priority: "interactive" }) } : {}),
  })).status;
  for (const origin of ["https://evil.example", "http://127.0.0.1.evil.example", "http://localhost.evil.example:4817", "null", "", "file://", "chrome-extension://abc"]) {
    assert.equal(await ask(origin), 403, origin);
    assert.equal(await ask(origin, "/health"), 403, origin);
    assert.ok(!calls().some((c) => c.prompt === `from ${origin}`), origin);
  }
  assert.equal(await ask(url("")), 200);
});

test("only the names it was given count as the relay's own", async () => {
  const own = await startRelay({ port: 0, directory, binary: "/nonexistent", allowedHosts: ["mini.example"] });
  const status = (host: string) => new Promise((resolve) => httpRequest({ host: "127.0.0.1", port: own.port, path: "/health", headers: { host } }, (r) => { r.resume(); resolve(r.statusCode); }).end());
  for (const host of ["mini.example", "MINI.example:443", "localhost:1", "[::1]:4817"]) assert.equal(await status(host), 200, host);
  for (const host of ["mini.example.evil.example", "evil.example", "xmini.example", "127.0.0.1.evil.example", "mini.example:80:80", "0.0.0.0"]) assert.equal(await status(host), 403, host);
  await own.close();
});

test("a page can't ask the browser for leave to send a question", async () => {
  const response = await fetch(url("/ask"), { method: "OPTIONS", headers: { "access-control-request-method": "POST", "access-control-request-headers": "content-type" } });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("the relay answers on loopback only", async () => {
  const outside = Object.values(networkInterfaces()).flat().filter((a) => a && !a.internal && a.family === "IPv4").map((a) => a!.address);
  for (const host of outside) {
    const reached = await new Promise((resolve) => {
      const socket = connect({ host, port: relay.port, timeout: 1000 });
      socket.once("connect", () => { socket.destroy(); resolve(true); }).once("error", () => resolve(false)).once("timeout", () => { socket.destroy(); resolve(false); });
    });
    assert.equal(reached, false, "reachable from the network");
  }
});

test("closing the relay kills what still runs", async () => {
  const own = await startRelay({ port: 0, directory, binary: fileURLToPath(new URL("fake-claude.mjs", import.meta.url)), graceMs: 200 });
  const response = await fetch(`http://127.0.0.1:${own.port}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "hang until closed", model: "haiku", priority: "background" }) });
  const reader = response.body!.getReader();
  await until(() => calls().some((c) => c.prompt === "hang until closed"), "it runs");
  const { pid } = calls().find((c) => c.prompt === "hang until closed")!;
  await own.close();
  assert.ok(!isAlive(pid));
  await reader.cancel().catch(() => {});
});
