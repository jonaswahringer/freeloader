import { spawn } from "node:child_process";
import { accessSync, constants, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import type { AskErrorCode, AskEvent, AskRequest } from "@freeloader/core";

export class AskFailure extends Error {
  readonly code: AskErrorCode;
  constructor(code: AskErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface ClaudeOptions {
  /** Path of the `claude` command. Looked up when missing. */
  binary?: string | undefined;
  /** An empty folder of its own. Sessions belong to the folder they started in. */
  directory: string;
  /** How long a process may take to stop when asked, before it is killed. */
  graceMs?: number;
}

const DEFAULT_TIMEOUT = { interactive: 90, background: 600 } as const;

/** Services don't get the shell's PATH, so the usual places are tried too. */
export function findClaude(): string | undefined {
  const folders = [...(process.env["PATH"] ?? "").split(delimiter), join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  return folders.filter(Boolean).map((f) => join(f, "claude")).find((path) => {
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
  });
}

/**
 * Asks once through `claude -p`, on the login of whoever runs the relay.
 * Aborting kills the process and everything it started; the promise settles
 * only when it is gone, so its place in the queue is really free.
 */
export async function askClaude(request: AskRequest, options: ClaudeOptions, signal: AbortSignal, onText: (text: string) => void): Promise<Extract<AskEvent, { type: "done" }>> {
  const binary = options.binary ?? findClaude();
  if (!binary) throw new AskFailure("unavailable", "Claude Code is not installed on the relay's machine.");
  signal.throwIfAborted();
  mkdirSync(options.directory, { recursive: true });
  const began = Date.now();
  // Its own process group, so that children die with it.
  const child = spawn(binary, argumentsFor(request), { cwd: options.directory, env: environment(), stdio: ["pipe", "pipe", "pipe"], detached: true });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once("error", () => reject(new AskFailure("unavailable", "Claude Code could not be started on the relay's machine.")));
    child.once("close", resolve);
  });
  exited.catch(() => {});

  const kill = (name: NodeJS.Signals) => {
    try { if (child.pid) process.kill(-child.pid, name); } catch { /* already gone */ }
  };
  let force: NodeJS.Timeout | undefined;
  const stop = () => {
    kill("SIGTERM");
    force ??= setTimeout(() => kill("SIGKILL"), options.graceMs ?? 2000);
  };
  let timedOut = false;
  const limit = setTimeout(() => { timedOut = true; stop(); }, (request.timeoutSeconds ?? DEFAULT_TIMEOUT[request.priority]) * 1000);
  signal.addEventListener("abort", stop, { once: true });

  let errors = "";
  child.stderr.setEncoding("utf8").on("data", (d: string) => { errors = (errors + d).slice(-2000); });
  child.stdin.on("error", () => {}); // it may exit before it has read everything
  child.stdin.end(request.prompt);

  try {
    let result: ResultLine | undefined;
    for await (const line of createInterface({ input: child.stdout })) {
      const message = parseLine(line);
      if (message?.type === "stream_event") {
        const delta = message.event?.delta;
        if (delta?.type === "text_delta" && delta.text && !signal.aborted) onText(delta.text);
      } else if (message?.type === "result") result = message;
    }
    const code = await exited;
    signal.throwIfAborted();
    if (timedOut) throw new AskFailure("timeout", "Claude took too long and was stopped.");
    if (!result || result.is_error || result.subtype !== "success") throw failure(`${result?.result ?? ""} ${errors}`, code);
    return {
      type: "done", text: result.result ?? "", durationMs: Date.now() - began,
      ...(request.keepSession || request.resume ? { sessionId: result.session_id } : {}),
      ...(result.structured_output !== undefined ? { output: result.structured_output } : {}),
    };
  } finally {
    clearTimeout(limit);
    if (force) clearTimeout(force);
    signal.removeEventListener("abort", stop);
    kill("SIGKILL"); // whatever the process left behind
  }
}

function argumentsFor(r: AskRequest): string[] {
  return [
    "-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose",
    // Only the owner's login matters here, not their coding setup: no tools,
    // no plugins or hooks from settings, no MCP servers.
    "--tools", "", "--strict-mcp-config", "--setting-sources", "",
    "--model", r.model,
    ...(r.effort ? ["--effort", r.effort] : []),
    ...(r.system ? ["--system-prompt", r.system] : []),
    ...(r.schema ? ["--json-schema", JSON.stringify(r.schema)] : []),
    ...(r.resume ? ["--resume", r.resume] : []),
    ...(r.keepSession || r.resume ? [] : ["--no-session-persistence"]),
  ];
}

/** With an API key in the environment `claude` would bill the API instead of the subscription. */
function environment(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|CLAUDECODE$|CLAUDE_CODE_)/.test(name)));
}

interface ResultLine {
  type: "result";
  subtype?: string;
  is_error?: boolean;
  result?: string;
  session_id: string;
  structured_output?: unknown;
}
type Line = ResultLine | { type: "stream_event"; event?: { delta?: { type?: string; text?: string } } };

function parseLine(line: string): Line | undefined {
  try { return JSON.parse(line) as Line; } catch { return undefined; }
}

function failure(said: string, code: number | null): AskFailure {
  if (/\/login|not logged in|log in|authenticat|oauth/i.test(said)) return new AskFailure("signed-out", "Claude Code is not signed in on the relay's machine. Run `claude` there once and sign in.");
  if (/(usage|session|weekly|rate|5-hour) limit|hit your limit|429/i.test(said)) return new AskFailure("limit", "The Claude subscription's allowance is used up for now.");
  return new AskFailure("failed", `Claude stopped before it could answer (exit code ${code ?? "none"}).`);
}
