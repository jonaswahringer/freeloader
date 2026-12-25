#!/usr/bin/env node
// Stands in for `claude -p`. The prompt says how to behave, and every call
// leaves a line in calls.log next to where it runs.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
const note = (what) => appendFileSync("calls.log", `${JSON.stringify({ what, prompt, pid: process.pid, args, key: process.env.ANTHROPIC_API_KEY ?? null })}\n`);
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const text = (t) => out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
const result = (more) => out({ type: "result", subtype: "success", is_error: false, session_id: "11111111-1111-4111-8111-111111111111", ...more });

note("start");
if (prompt.startsWith("stubborn")) process.on("SIGTERM", () => {});
if (prompt.startsWith("family")) {
  const child = spawn("sleep", ["60"]);
  note(`child ${child.pid}`);
}
out({ type: "system", subtype: "init" });
if (/^(hang|stubborn|family)/.test(prompt)) {
  text("thinking");
  setInterval(() => {}, 1000);
} else if (prompt.startsWith("signed out")) {
  result({ is_error: true, result: "Not logged in · Please run /login" });
  process.exitCode = 1;
} else if (prompt.startsWith("limit")) {
  result({ is_error: true, result: "You've hit your limit" });
  process.exitCode = 1;
} else if (prompt.startsWith("crash")) {
  process.stderr.write("secret detail");
  process.exitCode = 3;
} else {
  process.stdout.write("not json\n");
  for (const word of ["Grüße ", "from ", "claude"]) {
    text(word);
    await new Promise((r) => setTimeout(r, 30));
  }
  note("end");
  result({ result: "Grüße from claude", ...(args.includes("--json-schema") ? { structured_output: { ok: true } } : {}) });
}
