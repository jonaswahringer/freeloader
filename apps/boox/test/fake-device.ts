import { Database } from "bun:sqlite";
import { mock } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

/**
 * Stands in for the parts of Expo that the library uses, on a folder of this computer
 * and a real SQLite. It follows Expo's rules that matter here: nothing is replaced
 * unless asked, and folders are only removed by name.
 */
export const device = {
  root: "",
  /** Fails at this step of writing files, counted from now: the app was killed there. */
  killAt: Infinity,
};
let database: Database | undefined;

/** A device with nothing on it. */
export function reset(): void {
  remove();
  device.root = mkdtempSync(join(tmpdir(), "boox-test-"));
  mkdirSync(join(device.root, "documents"));
}
export function remove(): void {
  database?.close();
  database = undefined;
  device.killAt = Infinity;
  if (device.root) rmSync(device.root, { recursive: true, force: true });
  device.root = "";
}
export const files = (): string[] => readdirSync(join(device.root, "documents"), { recursive: true, encoding: "utf8" }).filter((f) => !f.startsWith("SQLite")).sort();

const step = () => { if (--device.killAt < 0) throw new Error("killed"); };
const pathOf = (part: string | Entry) => (typeof part === "string" ? part : part.uri);

class Entry {
  uri: string;
  constructor(...parts: (string | Entry)[]) { this.uri = join(...parts.map(pathOf)); }
  get name() { return basename(this.uri); }
  get exists() { return existsSync(this.uri); }
  delete() { step(); rmSync(this.uri, { recursive: true }); }
}
class File extends Entry {
  create({ overwrite = false } = {}) { step(); writeFileSync(this.uri, "", { flag: overwrite ? "w" : "wx" }); }
  async write(content: string, { encoding = "utf8" }: { encoding?: "utf8" | "base64" } = {}) {
    // A kill in the middle of writing leaves half of it.
    try { step(); } catch (error) { writeFileSync(this.uri, content.slice(0, content.length / 2)); throw error; }
    writeFileSync(this.uri, content, encoding);
  }
  async move(to: File, { overwrite = false } = {}) {
    step();
    if (to.exists && !overwrite) throw new Error("exists");
    renameSync(this.uri, to.uri);
    this.uri = to.uri;
  }
  textSync() { return readFileSync(this.uri, "utf8"); }
}
class Directory extends Entry {
  create({ idempotent = false, intermediates = false } = {}) {
    if (idempotent && this.exists) return;
    mkdirSync(this.uri, { recursive: intermediates });
  }
  list(): Entry[] {
    return readdirSync(this.uri, { withFileTypes: true }).map((e) => (e.isDirectory() ? new Directory(this, e.name) : new File(this, e.name)));
  }
}

mock.module("expo-file-system", () => ({ File, Directory, Paths: { get document() { return new Directory(device.root, "documents"); } } }));
mock.module("expo-sqlite", () => ({
  openDatabaseSync(name: string) {
    mkdirSync(join(device.root, "documents", "SQLite"), { recursive: true });
    database?.close();
    const db = (database = new Database(join(device.root, "documents", "SQLite", name)));
    return {
      execSync: (sql: string) => void db.exec(sql),
      getAllSync: (sql: string) => db.query(sql).all(),
      getFirstSync: (sql: string, values: string[]) => db.query(sql).get(...values),
      runSync: (sql: string, values: (string | number | null)[]) => void db.query(sql).run(...values),
    };
  },
}));
