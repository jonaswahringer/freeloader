import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { askRequestSchema, encodeEvent, type AskEvent, type RelayHealth } from "@freeloader/core";
import { askClaude, AskFailure, findClaude, type ClaudeOptions } from "./claude.ts";
import { QueueFull, Slots } from "./slots.ts";

/** The relay has no login of its own, so it must never listen on the network. */
export const HOST = "127.0.0.1";
const MAX_BODY = 2 * 1024 * 1024;
const HEARTBEAT_MS = 15_000;

export interface RelayOptions extends ClaudeOptions {
  /** 0 picks a free port. */
  port: number;
  slots?: number;
  /** Host names a proxy in front may pass on, besides the loopback ones. */
  allowedHosts?: readonly string[];
  /** One line per finished question. It never contains what was asked. */
  log?: (line: string) => void;
}

export interface Relay {
  port: number;
  /** Stops listening and kills the questions that are still running. */
  close(): Promise<void>;
}

export async function startRelay(options: RelayOptions): Promise<Relay> {
  const slots = new Slots(options.slots);
  const open = new Set<{ controller: AbortController; finished: Promise<void> }>();
  const hosts = new Set(["127.0.0.1", "localhost", "[::1]", ...(options.allowedHosts ?? [])]);

  const server = createServer((request, response) => {
    // A browser names the page that asks. The apps are no browsers and send no origin.
    if (!isOwnOrigin(request.headers.origin, hosts)) return reply(response, 403, { error: "unknown origin" });
    // A web page can reach loopback through a name it controls; the Host
    // header then gives it away.
    if (!hosts.has((request.headers.host ?? "").replace(/:\d+$/, "").toLowerCase())) return reply(response, 403, { error: "unknown host" });
    if (request.method === "GET" && request.url === "/health") {
      const health: RelayHealth = { claude: options.binary ?? findClaude() ? "available" : "missing", running: slots.running, waiting: slots.waiting };
      return reply(response, 200, health);
    }
    if (request.method !== "POST" || request.url !== "/ask") return reply(response, 404, { error: "not found" });
    // Browsers only send JSON to another origin after asking, and nobody answers.
    if (!/^application\/json\b/i.test(request.headers["content-type"] ?? "")) return reply(response, 415, { error: "send application/json" });
    const controller = new AbortController();
    response.once("close", () => { if (!response.writableFinished) controller.abort(new Error("disconnected")); });
    const entry = { controller, finished: Promise.resolve() };
    entry.finished = answer(request, response, controller.signal, slots, options).finally(() => open.delete(entry));
    open.add(entry);
  });

  await listen(server, options.port);
  return {
    port: (server.address() as AddressInfo).port,
    async close() {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      const running = [...open];
      for (const { controller } of running) controller.abort(new Error("shutting down"));
      await Promise.all(running.map((r) => r.finished));
      server.closeAllConnections();
      await closed;
    },
  };
}

function isOwnOrigin(origin: string | undefined, hosts: ReadonlySet<string>): boolean {
  if (origin === undefined) return true;
  try { return hosts.has(new URL(origin).hostname); } catch { return false; } // "null" is a page without an origin
}

async function answer(request: IncomingMessage, response: ServerResponse, signal: AbortSignal, slots: Slots, options: RelayOptions): Promise<void> {
  const body = await Promise.race([readBody(request).catch(() => undefined), aborted(signal)]);
  if (signal.aborted) {
    // Bun keeps a connection open that still waits for a body, also when the server closes.
    request.destroy();
    response.destroy();
    return;
  }
  if (body === undefined) return reply(response, 413, { type: "error", code: "invalid", message: "The question is too long." } satisfies AskEvent);
  const parsed = askRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return reply(response, 400, { type: "error", code: "invalid", message: `${issue?.path.join(".") || "request"}: ${issue?.message ?? "not valid"}` } satisfies AskEvent);
  }
  const ask = parsed.data;
  response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
  const send = (event: AskEvent) => { if (!signal.aborted) response.write(encodeEvent(event)); };
  // Proxies close connections on which nothing happens, and a queue can be long.
  const heartbeat = setInterval(() => { if (!signal.aborted) response.write(": waiting\n\n"); }, HEARTBEAT_MS);

  const began = Date.now();
  let release: (() => void) | undefined;
  let outcome = "done";
  try {
    release = await slots.take(ask.priority, signal, (ahead) => send({ type: "queued", ahead }));
    send({ type: "started" });
    send(await askClaude(ask, options, signal, (text) => send({ type: "text", text })));
  } catch (error) {
    const failure = error instanceof AskFailure ? error
      : error instanceof QueueFull ? new AskFailure("busy", "Too many questions are waiting. Try again in a moment.")
      : new AskFailure("failed", "The relay could not answer.");
    outcome = signal.aborted ? "cancelled" : failure.code;
    send({ type: "error", code: failure.code, message: failure.message });
  } finally {
    clearInterval(heartbeat);
    release?.();
    response.end();
    options.log?.(`${ask.priority} ${ask.model} ${outcome} ${Date.now() - began} ms`);
  }
}

function reply(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

/** So that nobody waits for the rest of a question whose sender is slow or gone. */
function aborted(signal: AbortSignal): Promise<undefined> {
  return new Promise((resolve) => signal.addEventListener("abort", () => resolve(undefined), { once: true }));
}

/** Undefined when it is not JSON; throws when it is too long. */
async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw new Error("too long");
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; } catch { return null; }
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: HOST, port, exclusive: true }, () => resolve());
  });
}
