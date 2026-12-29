import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FAKE_CLAUDE = fileURLToPath(new URL("fake-claude.mjs", import.meta.url));

interface Call { what: string; prompt: string; pid: number; args: string[]; key: string | null }
/** What the made-up `claude` was asked, by the log it writes in the folder it runs in. */
export function callsIn(directory: string): Call[] {
  const log = join(directory, "calls.log");
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Call) : [];
}

export const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

export async function until<T>(find: () => T | Promise<T>, what: string): Promise<Exclude<T, undefined | false>> {
  for (let i = 0; i < 250; i++) {
    const found = await find();
    if (found !== undefined && found !== false) return found as Exclude<T, undefined | false>;
    await new Promise((r) => setTimeout(r, 20));
  }
  return assert.fail(`never happened: ${what}`);
}
