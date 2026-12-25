import { homedir } from "node:os";
import { join } from "node:path";
import { HOST, startRelay } from "./server.ts";

/**
 * `bun run relay`. Settings:
 *   FREELOADER_RELAY_PORT   port on 127.0.0.1 (default 4817)
 *   FREELOADER_RELAY_DIR    folder the questions run in, which also scopes sessions
 *   FREELOADER_RELAY_HOSTS  host names a proxy passes on, separated by commas
 */
const env = process.env;
const relay = await startRelay({
  port: Number(env["FREELOADER_RELAY_PORT"] ?? 4817),
  directory: env["FREELOADER_RELAY_DIR"] ?? join(homedir(), ".local/state/freeloader-relay"),
  allowedHosts: (env["FREELOADER_RELAY_HOSTS"] ?? "").toLowerCase().split(",").map((h) => h.trim()).filter(Boolean),
  log: (line) => console.log(`${new Date().toISOString()} ${line}`),
});
console.log(`Relay listening on http://${HOST}:${relay.port}`);

// Claude runs in process groups of its own, so it would outlive a relay that just ends: also
// when the terminal is closed (SIGHUP), or when the signal comes again while the relay is closing.
let closing: Promise<void> | undefined;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => { closing ??= relay.close().then(() => process.exit(0)); });
}
